"""
Compute backend registry.

Returns the set of Modal compute tools (sandbox + jobs).

The agent-facing tool *names* are kept stable across backends (sandbox_create,
bash, read, write, edit, hf_jobs) so no agent-side prompt or schema changes
are needed when switching backends.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

logger = logging.getLogger(__name__)

if TYPE_CHECKING:
    from agent.core.tools import ToolSpec

VALID_BACKENDS = ("modal",)


def get_compute_tools(backend: str, local_mode: bool = False) -> "list[ToolSpec]":
    """Return the sandbox + jobs ToolSpecs for the requested backend.

    Args:
        backend: "modal".
        local_mode: If True, override and return local subprocess-based tools
            (sandbox + jobs are skipped — used by the CLI when --local).

    Notes:
        local_mode takes precedence over backend selection — running on the
        user's own machine never uses a remote sandbox or jobs runner.
    """
    if local_mode:
        from agent.tools.local_tools import get_local_tools

        return get_local_tools()

    if backend not in VALID_BACKENDS:
        logger.warning(
            "Unknown compute_backend %r, falling back to 'modal'. Valid: %s",
            backend,
            VALID_BACKENDS,
        )
        backend = "modal"

    from agent.tools.modal_jobs_tool import get_modal_jobs_tool
    from agent.tools.modal_sandbox_tool import get_modal_sandbox_tools

    tools = get_modal_sandbox_tools()
    tools.append(get_modal_jobs_tool())
    logger.info("Using Modal compute backend (modal.Sandbox + modal.Function)")
    return tools
