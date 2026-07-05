"""Claude Code Agent SDK backend.

Uses the claude-code-sdk package to run Claude Code as a subprocess agent.
This leverages the user's Claude Code subscription (Max/Pro) directly —
no ANTHROPIC_API_KEY required. Claude Code handles its own tool execution
(Read, Edit, Bash, etc.) and agentic loop.
"""

import logging
import os

from claude_code_sdk import (
    AssistantMessage,
    ClaudeCodeOptions,
    ResultMessage,
    SystemMessage,
    TextBlock,
    ThinkingBlock,
    ToolResultBlock,
    ToolUseBlock,
    query,
)

logger = logging.getLogger(__name__)


def _format_thinking_log(thinking: str) -> str:
    """Report thinking progress without exposing private reasoning text."""
    return "thinking..."


def _model_from_id(model_id: str) -> str | None:
    """Extract Claude model name from our model ID format.

    'claude_code/claude-opus-4-6' → 'claude-opus-4-6'
    'claude_code/default'         → None (let Claude Code choose)
    """
    _, _, model = model_id.partition("/")
    if not model or model == "default":
        return None
    return model


async def run_sdk_agent(session, prompt: str) -> str | None:
    """Run the full Claude Code agent via the SDK.

    Unlike call_llm(), this runs the ENTIRE agentic loop — Claude Code
    handles tool execution internally. Messages are streamed back through
    our SSE event system.

    Returns the final assistant text, or None.
    """
    from agent.core.session import Event

    model = _model_from_id(session.config.model_name)

    sdk_session_id = getattr(session, "_sdk_session_id", None)

    options = ClaudeCodeOptions(
        model=model,
        cwd=os.getcwd(),
        permission_mode="bypassPermissions",
        max_turns=session.config.max_iterations if session.config.max_iterations > 0 else None,
        resume=sdk_session_id,
        continue_conversation=sdk_session_id is not None,
    )

    final_text = ""

    try:
        async for message in query(prompt=prompt, options=options):
            if session.is_cancelled:
                break

            if isinstance(message, AssistantMessage):
                for block in message.content:
                    if isinstance(block, TextBlock) and block.text:
                        final_text = block.text
                        await session.send_event(
                            Event(
                                event_type="assistant_chunk",
                                data={"content": block.text},
                            )
                        )

                    elif isinstance(block, ToolUseBlock):
                        await session.send_event(
                            Event(
                                event_type="tool_call",
                                data={
                                    "tool": block.name,
                                    "arguments": block.input,
                                    "tool_call_id": block.id,
                                },
                            )
                        )

                    elif isinstance(block, ToolResultBlock):
                        content = block.content if isinstance(block.content, str) else str(block.content or "")
                        await session.send_event(
                            Event(
                                event_type="tool_output",
                                data={
                                    "tool": "claude_code",
                                    "tool_call_id": block.tool_use_id,
                                    "output": content[:5000],
                                    "success": not block.is_error,
                                },
                            )
                        )

                    elif isinstance(block, ThinkingBlock):
                        thinking = getattr(block, "thinking", "") or ""
                        await session.send_event(
                            Event(
                                event_type="tool_log",
                                data={
                                    "tool": "claude_code",
                                    "log": _format_thinking_log(thinking),
                                },
                            )
                        )

                if session.stream:
                    await session.send_event(
                        Event(event_type="assistant_stream_end", data={})
                    )

            elif isinstance(message, ResultMessage):
                session._sdk_session_id = message.session_id
                if message.is_error:
                    await session.send_event(
                        Event(
                            event_type="error",
                            data={"error": message.result or "Claude Code SDK error"},
                        )
                    )
                elif message.result:
                    final_text = message.result

            elif isinstance(message, SystemMessage):
                await session.send_event(
                    Event(
                        event_type="tool_log",
                        data={"tool": "claude_code", "log": f"[{message.subtype}]"},
                    )
                )

    except Exception as e:
        logger.error("Claude Code SDK error: %s", e)
        await session.send_event(
            Event(event_type="error", data={"error": f"Claude Code SDK error: {e}"})
        )
        return None

    return final_text or None
