"""LLM backend router.

Selects the appropriate backend based on model name:

  claude_code/*  → Claude Code Agent SDK (full agentic loop, no API key)
  everything else → litellm_backend (LiteLLM for any provider)
"""

from collections.abc import Callable


def is_sdk_model(model: str) -> bool:
    """Return True for models that use the Claude Code Agent SDK (full agent loop)."""
    return model.startswith("claude_code/")


def get_backend(model: str) -> Callable:
    """Return a ``call_llm(session, messages, tools) → LLMResult`` coroutine.

    Note: SDK models (claude_code/*) are handled separately by the agent loop
    and never reach this function. This only routes non-SDK models.
    """
    from agent.backends.litellm_backend import call_llm

    return call_llm
