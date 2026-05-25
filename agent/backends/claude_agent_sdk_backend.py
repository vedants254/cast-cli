"""Claude Agent SDK backend.

Uses the Anthropic SDK directly with Claude Code authentication so no
separate ANTHROPIC_API_KEY is required when running alongside Claude Code.
Tools are registered as in-process functions and mapped to Anthropic's
native tool_use format, eliminating the LiteLLM translation layer for
Claude models.

Auth resolution order:
  1. ANTHROPIC_API_KEY env var
  2. ~/.claude/credentials.json  (apiKey field)
"""

import json
import logging
import os
from pathlib import Path
from typing import Any

from agent.backends.litellm_backend import LLMResult, _is_transient_error, _MAX_LLM_RETRIES, _LLM_RETRY_DELAYS

logger = logging.getLogger(__name__)

# Map Anthropic stop_reason → OpenAI finish_reason for downstream compatibility
_STOP_REASON_MAP = {
    "end_turn": "stop",
    "tool_use": "tool_calls",
    "max_tokens": "length",
    "stop_sequence": "stop",
}


def _get_api_key() -> str | None:
    """Resolve Anthropic API key from env or Claude Code credential store."""
    if key := os.environ.get("ANTHROPIC_API_KEY"):
        return key
    cred_path = Path.home() / ".claude" / "credentials.json"
    if cred_path.exists():
        try:
            data = json.loads(cred_path.read_text())
            if key := data.get("apiKey"):
                return key
        except Exception:
            pass
    return None


def _tools_to_anthropic(tools: list) -> list[dict[str, Any]]:
    """Convert OpenAI-format tool specs to Anthropic input_schema format."""
    result = []
    for t in tools:
        fn = t.get("function", t)
        result.append(
            {
                "name": fn["name"],
                "description": fn.get("description", ""),
                "input_schema": fn.get(
                    "parameters", {"type": "object", "properties": {}}
                ),
            }
        )
    return result


def _messages_to_anthropic(raw_messages: list) -> tuple[str | None, list[dict]]:
    """Convert OpenAI/LiteLLM messages to Anthropic (system, messages) pair.

    Anthropic keeps the system prompt separate; tool results are wrapped in
    user messages as tool_result content blocks.
    """
    system: str | None = None
    out: list[dict] = []

    for msg in raw_messages:
        if hasattr(msg, "model_dump"):
            msg = msg.model_dump(exclude_none=True)
        role = msg.get("role", "")
        content = msg.get("content") or ""
        tool_calls = msg.get("tool_calls")

        if role == "system":
            system = content
            continue

        if role == "user":
            out.append({"role": "user", "content": content})

        elif role == "assistant":
            if tool_calls:
                parts: list[dict] = []
                if content:
                    parts.append({"type": "text", "text": content})
                for tc in tool_calls:
                    if hasattr(tc, "model_dump"):
                        tc = tc.model_dump(exclude_none=True)
                    fn = tc.get("function", {})
                    try:
                        args = json.loads(fn.get("arguments", "{}"))
                    except (json.JSONDecodeError, TypeError):
                        args = {}
                    parts.append(
                        {
                            "type": "tool_use",
                            "id": tc.get("id", ""),
                            "name": fn.get("name", ""),
                            "input": args,
                        }
                    )
                out.append({"role": "assistant", "content": parts})
            else:
                out.append({"role": "assistant", "content": content})

        elif role == "tool":
            tool_call_id = msg.get("tool_call_id", "")
            block = {
                "type": "tool_result",
                "tool_use_id": tool_call_id,
                "content": content,
            }
            # Merge consecutive tool results into one user message
            if (
                out
                and out[-1]["role"] == "user"
                and isinstance(out[-1]["content"], list)
            ):
                out[-1]["content"].append(block)
            else:
                out.append({"role": "user", "content": [block]})

    return system, out


async def call_llm(session, messages: list, tools: list) -> LLMResult:
    """Call Claude via Anthropic SDK, emitting the same SSE events as LiteLLM backend."""
    import anthropic as _anthropic

    from agent.core.session import Event

    model = session.config.model_name
    # Strip provider prefix: "anthropic/claude-opus-4-6" → "claude-opus-4-6"
    if "/" in model:
        model = model.split("/", 1)[1]

    client = _anthropic.AsyncAnthropic(api_key=_get_api_key())

    system, anthropic_messages = _messages_to_anthropic(messages)
    anthropic_tools = _tools_to_anthropic(tools)

    kwargs: dict[str, Any] = {
        "model": model,
        "max_tokens": 8192,
        "messages": anthropic_messages,
    }
    if system:
        kwargs["system"] = system
    if anthropic_tools:
        kwargs["tools"] = anthropic_tools

    full_content = ""
    tool_calls_acc: dict[int, dict] = {}
    token_count = 0
    finish_reason = None

    last_error: Exception | None = None

    for attempt in range(_MAX_LLM_RETRIES):
        try:
            if session.stream:
                full_content, tool_calls_acc, token_count, finish_reason = (
                    await _stream_response(session, client, kwargs)
                )
            else:
                full_content, tool_calls_acc, token_count, finish_reason = (
                    await _non_stream_response(session, client, kwargs)
                )
            last_error = None
            break
        except Exception as e:
            last_error = e
            if attempt < _MAX_LLM_RETRIES - 1 and _is_transient_error(e):
                delay = _LLM_RETRY_DELAYS[attempt]
                logger.warning(
                    "Transient Anthropic error (attempt %d/%d): %s — retrying in %ds",
                    attempt + 1,
                    _MAX_LLM_RETRIES,
                    e,
                    delay,
                )
                import asyncio

                await session.send_event(
                    Event(
                        event_type="tool_log",
                        data={
                            "tool": "system",
                            "log": f"LLM connection error, retrying in {delay}s...",
                        },
                    )
                )
                await asyncio.sleep(delay)
                continue
            raise

    if last_error is not None:
        raise last_error

    return LLMResult(
        content=full_content or None,
        tool_calls_acc=tool_calls_acc,
        token_count=token_count,
        finish_reason=finish_reason,
    )


async def _stream_response(
    session, client, kwargs: dict
) -> tuple[str, dict[int, dict], int, str | None]:
    """Stream a response from the Anthropic API, emitting assistant_chunk events."""
    from agent.core.session import Event

    full_content = ""
    tool_calls_acc: dict[int, dict] = {}
    token_count = 0
    finish_reason: str | None = None

    # Track content block index → tool call index mapping
    block_to_tc: dict[int, int] = {}
    next_tc_idx = 0

    async with client.messages.stream(**kwargs) as stream:
        async for event in stream:
            if session.is_cancelled:
                tool_calls_acc.clear()
                break

            evt_name = type(event).__name__

            if evt_name == "RawContentBlockStartEvent":
                block = event.content_block
                bidx = event.index
                if block.type == "tool_use":
                    tc_idx = next_tc_idx
                    next_tc_idx += 1
                    block_to_tc[bidx] = tc_idx
                    tool_calls_acc[tc_idx] = {
                        "id": block.id,
                        "type": "function",
                        "function": {"name": block.name, "arguments": ""},
                    }

            elif evt_name == "RawContentBlockDeltaEvent":
                bidx = event.index
                delta = event.delta
                if delta.type == "text_delta":
                    full_content += delta.text
                    await session.send_event(
                        Event(
                            event_type="assistant_chunk",
                            data={"content": delta.text},
                        )
                    )
                elif delta.type == "input_json_delta":
                    if bidx in block_to_tc:
                        tc_idx = block_to_tc[bidx]
                        tool_calls_acc[tc_idx]["function"]["arguments"] += (
                            delta.partial_json
                        )

            elif evt_name == "RawMessageDeltaEvent":
                if hasattr(event, "usage") and event.usage:
                    token_count = getattr(event.usage, "output_tokens", 0)
                if hasattr(event, "delta") and event.delta:
                    raw_reason = getattr(event.delta, "stop_reason", None)
                    if raw_reason:
                        finish_reason = _STOP_REASON_MAP.get(raw_reason, raw_reason)

            elif evt_name == "RawMessageStartEvent":
                msg = getattr(event, "message", None)
                if msg and hasattr(msg, "usage") and msg.usage:
                    token_count = msg.usage.input_tokens + msg.usage.output_tokens

    return full_content, tool_calls_acc, token_count, finish_reason


async def _non_stream_response(
    session, client, kwargs: dict
) -> tuple[str, dict[int, dict], int, str | None]:
    """Non-streaming Anthropic API call, emits assistant_message event."""
    from agent.core.session import Event

    response = await client.messages.create(**kwargs)

    full_content = ""
    tool_calls_acc: dict[int, dict] = {}
    tc_idx = 0

    for block in response.content:
        if block.type == "text":
            full_content += block.text
        elif block.type == "tool_use":
            tool_calls_acc[tc_idx] = {
                "id": block.id,
                "type": "function",
                "function": {
                    "name": block.name,
                    "arguments": json.dumps(block.input),
                },
            }
            tc_idx += 1

    if full_content:
        await session.send_event(
            Event(event_type="assistant_message", data={"content": full_content})
        )

    token_count = response.usage.input_tokens + response.usage.output_tokens
    raw_reason = response.stop_reason or "end_turn"
    finish_reason = _STOP_REASON_MAP.get(raw_reason, raw_reason)

    return full_content, tool_calls_acc, token_count, finish_reason
