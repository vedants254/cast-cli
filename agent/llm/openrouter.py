"""OpenRouter backend using the official OpenAI Python SDK."""

from __future__ import annotations

import asyncio
import logging
import os
from dataclasses import dataclass
from typing import Any

from openai import AsyncOpenAI

from agent.llm.types import messages_to_openai

logger = logging.getLogger(__name__)

OPENROUTER_BASE_URL = os.environ.get(
    "OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"
)

_MAX_LLM_RETRIES = 3
_LLM_RETRY_DELAYS = [5, 15, 30]


class ContextLengthError(Exception):
    """Raised when a provider rejects a request for exceeding context length."""


@dataclass
class LLMResult:
    """Result from an LLM call (streaming or non-streaming)."""

    content: str | None
    tool_calls_acc: dict[int, dict]
    token_count: int
    finish_reason: str | None


def _friendly_error_message(error: Exception) -> str | None:
    """Return a user-friendly message for known error types, or None."""
    err_str = str(error).lower()

    if (
        "authentication" in err_str
        or "unauthorized" in err_str
        or "invalid api key" in err_str
        or "incorrect api key" in err_str
    ):
        return (
            "Authentication failed — your OpenRouter API key is missing or invalid.\n\n"
            "Set OPENROUTER_API_KEY in your environment or .env file, then retry."
        )

    if "insufficient" in err_str and ("credit" in err_str or "quota" in err_str):
        return "Insufficient API credits. Please check your OpenRouter account balance."

    return None


def _is_transient_error(error: Exception) -> bool:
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


def is_context_length_error(error: Exception) -> bool:
    err_str = str(error).lower()
    return any(
        pattern in err_str
        for pattern in (
            "context length",
            "context_length",
            "maximum context",
            "token limit",
            "too many tokens",
        )
    )


def _openrouter_model(model_name: str) -> str:
    if model_name.startswith("openrouter/"):
        return model_name.removeprefix("openrouter/")
    return model_name


def get_openrouter_client(api_key: str | None = None) -> AsyncOpenAI:
    key = api_key or os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise RuntimeError("OPENROUTER_API_KEY is not set")
    return AsyncOpenAI(base_url=OPENROUTER_BASE_URL, api_key=key)


def _session_api_key(session) -> str | None:
    return getattr(session, "env_overrides", {}).get("OPENROUTER_API_KEY")


def _extra_headers() -> dict[str, str] | None:
    headers: dict[str, str] = {}
    referer = os.environ.get("OPENROUTER_HTTP_REFERER")
    title = os.environ.get("OPENROUTER_APP_TITLE") or "cast"
    if referer:
        headers["HTTP-Referer"] = referer
    if title:
        headers["X-OpenRouter-Title"] = title
    return headers or None


async def _retry_llm_call(session, fn):
    from agent.core.session import Event

    for attempt in range(_MAX_LLM_RETRIES):
        try:
            return await fn()
        except Exception as e:
            if is_context_length_error(e):
                raise ContextLengthError(str(e)) from e
            if attempt < _MAX_LLM_RETRIES - 1 and _is_transient_error(e):
                delay = _LLM_RETRY_DELAYS[attempt]
                logger.warning(
                    "Transient OpenRouter error (attempt %d/%d): %s — retrying in %ds",
                    attempt + 1,
                    _MAX_LLM_RETRIES,
                    e,
                    delay,
                )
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
    raise RuntimeError("LLM returned no response after retries")


async def _call_llm_streaming(session, messages, tools) -> LLMResult:
    from agent.core.session import Event

    client = get_openrouter_client(_session_api_key(session))
    stream = await _retry_llm_call(
        session,
        lambda: client.chat.completions.create(
            model=_openrouter_model(session.config.model_name),
            messages=messages_to_openai(messages),
            tools=tools or None,
            tool_choice="auto" if tools else None,
            stream=True,
            stream_options={"include_usage": True},
            timeout=600,
            extra_headers=_extra_headers(),
        ),
    )

    full_content = ""
    tool_calls_acc: dict[int, dict] = {}
    token_count = 0
    finish_reason = None

    async for chunk in stream:
        if session.is_cancelled:
            tool_calls_acc.clear()
            break

        choice = chunk.choices[0] if chunk.choices else None
        if not choice:
            if getattr(chunk, "usage", None):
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

        if getattr(chunk, "usage", None):
            token_count = chunk.usage.total_tokens

    return LLMResult(
        content=full_content or None,
        tool_calls_acc=tool_calls_acc,
        token_count=token_count,
        finish_reason=finish_reason,
    )


async def _call_llm_non_streaming(session, messages, tools) -> LLMResult:
    from agent.core.session import Event

    client = get_openrouter_client(_session_api_key(session))
    response = await _retry_llm_call(
        session,
        lambda: client.chat.completions.create(
            model=_openrouter_model(session.config.model_name),
            messages=messages_to_openai(messages),
            tools=tools or None,
            tool_choice="auto" if tools else None,
            stream=False,
            timeout=600,
            extra_headers=_extra_headers(),
        ),
    )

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
    if session.stream:
        return await _call_llm_streaming(session, messages, tools)
    return await _call_llm_non_streaming(session, messages, tools)


async def simple_completion(
    model_name: str,
    messages: list[dict[str, Any]],
    max_tokens: int,
    temperature: float | None = None,
    timeout: float = 30,
) -> str:
    client = get_openrouter_client()
    response = await client.chat.completions.create(
        model=_openrouter_model(model_name),
        messages=messages,
        max_tokens=max_tokens,
        temperature=temperature,
        timeout=timeout,
        extra_headers=_extra_headers(),
    )
    return response.choices[0].message.content or ""
