"""LiteLLM backend — wraps acompletion with retry logic and HF/Copilot routing."""

import asyncio
import logging
import os
from dataclasses import dataclass

from litellm import acompletion
from litellm.exceptions import ContextWindowExceededError

logger = logging.getLogger(__name__)

# -- LLM retry constants --------------------------------------------------
_MAX_LLM_RETRIES = 3
_LLM_RETRY_DELAYS = [5, 15, 30]  # seconds between retries


@dataclass
class LLMResult:
    """Result from an LLM call (streaming or non-streaming)."""

    content: str | None
    tool_calls_acc: dict[int, dict]
    token_count: int
    finish_reason: str | None


def _is_transient_error(error: Exception) -> bool:
    """Return True for errors that are likely transient and worth retrying."""
    err_str = str(error).lower()
    transient_patterns = [
        "timeout",
        "timed out",
        "429",
        "rate limit",
        "rate_limit",
        "503",
        "service unavailable",
        "502",
        "bad gateway",
        "500",
        "internal server error",
        "overloaded",
        "capacity",
        "connection reset",
        "connection refused",
        "connection error",
        "eof",
        "broken pipe",
    ]
    return any(pattern in err_str for pattern in transient_patterns)


def _friendly_error_message(error: Exception) -> str | None:
    """Return a user-friendly message for known error types, or None to fall back to traceback."""
    err_str = str(error).lower()

    if (
        "authentication" in err_str
        or "unauthorized" in err_str
        or "invalid x-api-key" in err_str
    ):
        return (
            "Authentication failed — your API key is missing or invalid.\n\n"
            "To fix this, set the API key for your model provider:\n"
            "  • Anthropic:   export ANTHROPIC_API_KEY=sk-...\n"
            "  • OpenAI:      export OPENAI_API_KEY=sk-...\n"
            "  • HF Router:   export HF_TOKEN=hf_...\n"
            "  • OpenRouter:  export OPENROUTER_API_KEY=sk-or-...\n\n"
            "You can also add it to a .env file in the project root.\n"
            "To switch models, use the /model command."
        )

    if "insufficient" in err_str and "credit" in err_str:
        return (
            "Insufficient API credits. Please check your account balance "
            "at your model provider's dashboard."
        )

    return None


def _resolve_copilot_params(model_name: str) -> dict:
    """Build LiteLLM kwargs for ``copilot/<model>`` model strings."""
    from agent.providers import copilot

    actual_model = model_name.removeprefix("copilot/")
    return {
        "model": f"openai/{actual_model}",
        "api_base": copilot.COPILOT_API_BASE,
        "api_key": copilot.get_oauth_token(),
        "extra_headers": copilot.EDITOR_HEADERS,
    }


def _resolve_hf_router_params(
    model_name: str, session_hf_token: str | None = None
) -> dict:
    """Build LiteLLM kwargs for a model string.

    Handles:
      - copilot/<model>          → GitHub Copilot endpoint
      - huggingface/<provider>/  → HF Router (router.huggingface.co)
      - openrouter/<model>       → OpenRouter via LiteLLM native support
      - anything else            → passed through to LiteLLM as-is
    """
    if model_name.startswith("copilot/"):
        return _resolve_copilot_params(model_name)

    if model_name.startswith("openrouter/"):
        api_key = os.environ.get("OPENROUTER_API_KEY") or os.environ.get("OPENAI_API_KEY")
        return {
            "model": model_name,
            "api_key": api_key,
        }

    if not model_name.startswith("huggingface/"):
        return {"model": model_name}

    parts = model_name.split("/", 2)  # ['huggingface', 'novita', 'moonshotai/kimi-k2.5']
    if len(parts) < 3:
        return {"model": model_name}

    router_provider = parts[1]
    actual_model = parts[2]
    api_key = (
        os.environ.get("INFERENCE_TOKEN")
        or session_hf_token
        or os.environ.get("HF_TOKEN")
    )

    return {
        "model": f"openai/{actual_model}",
        "api_base": f"https://router.huggingface.co/{router_provider}/v3/openai",
        "api_key": api_key,
    }


async def _call_llm_streaming(session, messages, tools, llm_params) -> LLMResult:
    """Call the LLM with streaming, emitting assistant_chunk events."""
    from agent.core.session import Event

    response = None
    for _llm_attempt in range(_MAX_LLM_RETRIES):
        try:
            response = await acompletion(
                messages=messages,
                tools=tools,
                tool_choice="auto",
                stream=True,
                stream_options={"include_usage": True},
                timeout=600,
                **llm_params,
            )
            break
        except ContextWindowExceededError:
            raise
        except Exception as e:
            if _llm_attempt < _MAX_LLM_RETRIES - 1 and _is_transient_error(e):
                _delay = _LLM_RETRY_DELAYS[_llm_attempt]
                logger.warning(
                    "Transient LLM error (attempt %d/%d): %s — retrying in %ds",
                    _llm_attempt + 1,
                    _MAX_LLM_RETRIES,
                    e,
                    _delay,
                )
                await session.send_event(
                    Event(
                        event_type="tool_log",
                        data={
                            "tool": "system",
                            "log": f"LLM connection error, retrying in {_delay}s...",
                        },
                    )
                )
                await asyncio.sleep(_delay)
                continue
            raise

    full_content = ""
    tool_calls_acc: dict[int, dict] = {}
    token_count = 0
    finish_reason = None

    assert response is not None
    async for chunk in response:
        if session.is_cancelled:
            tool_calls_acc.clear()
            break

        choice = chunk.choices[0] if chunk.choices else None
        if not choice:
            if hasattr(chunk, "usage") and chunk.usage:
                token_count = chunk.usage.total_tokens
            continue

        delta = choice.delta
        if choice.finish_reason:
            finish_reason = choice.finish_reason

        if delta.content:
            full_content += delta.content
            await session.send_event(
                Event(event_type="assistant_chunk", data={"content": delta.content})
            )

        if delta.tool_calls:
            for tc_delta in delta.tool_calls:
                idx = tc_delta.index
                if idx not in tool_calls_acc:
                    tool_calls_acc[idx] = {
                        "id": "",
                        "type": "function",
                        "function": {"name": "", "arguments": ""},
                    }
                if tc_delta.id:
                    tool_calls_acc[idx]["id"] = tc_delta.id
                if tc_delta.function:
                    if tc_delta.function.name:
                        tool_calls_acc[idx]["function"]["name"] += tc_delta.function.name
                    if tc_delta.function.arguments:
                        tool_calls_acc[idx]["function"]["arguments"] += (
                            tc_delta.function.arguments
                        )

        if hasattr(chunk, "usage") and chunk.usage:
            token_count = chunk.usage.total_tokens

    return LLMResult(
        content=full_content or None,
        tool_calls_acc=tool_calls_acc,
        token_count=token_count,
        finish_reason=finish_reason,
    )


async def _call_llm_non_streaming(session, messages, tools, llm_params) -> LLMResult:
    """Call the LLM without streaming, emit assistant_message at the end."""
    from agent.core.session import Event

    response = None
    for _llm_attempt in range(_MAX_LLM_RETRIES):
        try:
            response = await acompletion(
                messages=messages,
                tools=tools,
                tool_choice="auto",
                stream=False,
                timeout=600,
                **llm_params,
            )
            break
        except ContextWindowExceededError:
            raise
        except Exception as e:
            if _llm_attempt < _MAX_LLM_RETRIES - 1 and _is_transient_error(e):
                _delay = _LLM_RETRY_DELAYS[_llm_attempt]
                logger.warning(
                    "Transient LLM error (attempt %d/%d): %s — retrying in %ds",
                    _llm_attempt + 1,
                    _MAX_LLM_RETRIES,
                    e,
                    _delay,
                )
                await session.send_event(
                    Event(
                        event_type="tool_log",
                        data={
                            "tool": "system",
                            "log": f"LLM connection error, retrying in {_delay}s...",
                        },
                    )
                )
                await asyncio.sleep(_delay)
                continue
            raise

    if response is None:
        raise RuntimeError("LLM returned no response after retries")
    choice = response.choices[0]
    message = choice.message
    content = message.content or None
    finish_reason = choice.finish_reason
    token_count = response.usage.total_tokens if response.usage else 0

    tool_calls_acc: dict[int, dict] = {}
    if message.tool_calls:
        for idx, tc in enumerate(message.tool_calls):
            tool_calls_acc[idx] = {
                "id": tc.id,
                "type": "function",
                "function": {
                    "name": tc.function.name,
                    "arguments": tc.function.arguments,
                },
            }

    if content:
        from agent.core.session import Event

        await session.send_event(
            Event(event_type="assistant_message", data={"content": content})
        )

    return LLMResult(
        content=content,
        tool_calls_acc=tool_calls_acc,
        token_count=token_count,
        finish_reason=finish_reason,
    )


async def call_llm(session, messages, tools) -> LLMResult:
    """Unified entry point: pick streaming vs non-streaming based on session.stream."""
    llm_params = _resolve_hf_router_params(session.config.model_name, session.hf_token)
    if session.stream:
        return await _call_llm_streaming(session, messages, tools, llm_params)
    return await _call_llm_non_streaming(session, messages, tools, llm_params)
