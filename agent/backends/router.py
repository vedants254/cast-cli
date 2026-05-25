"""LLM backend router.

Selects the appropriate backend based on model name and environment:

  claude-* model + USE_CLAUDE_AGENT_SDK=true  → claude_agent_sdk_backend
  everything else                              → litellm_backend
"""

import os
from collections.abc import Callable
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from agent.backends.litellm_backend import LLMResult
    from agent.core.session import Session


def _is_claude_model(model: str) -> bool:
    """Return True for models that route through the Anthropic API."""
    return (
        model.startswith("claude-")
        or model.startswith("anthropic/")
        or model.startswith("anthropic.claude")
    )


def _use_sdk() -> bool:
    """Return True when the Claude Agent SDK backend is enabled."""
    return os.environ.get("USE_CLAUDE_AGENT_SDK", "").lower() in ("1", "true", "yes")


def get_backend(model: str) -> Callable:
    """Return a ``call_llm(session, messages, tools) → LLMResult`` coroutine.

    Routing logic:
      claude model + USE_CLAUDE_AGENT_SDK=true → Anthropic SDK (Claude Code auth)
      anything else                             → LiteLLM
    """
    if _is_claude_model(model) and _use_sdk():
        from agent.backends.claude_agent_sdk_backend import call_llm

        return call_llm

    from agent.backends.litellm_backend import call_llm

    return call_llm


def sdk_active() -> bool:
    """Return True when the Claude Agent SDK backend is the active choice for Claude models."""
    return _use_sdk()
