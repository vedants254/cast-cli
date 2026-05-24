"""Compute backend registry.

Selects which sandbox + jobs implementation to register based on the
``compute_backend`` config value ("hf" or "modal").

Public API::

    from agent.tools.compute import get_compute_tools
    tools = get_compute_tools("modal")
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from agent.tools.compute.hardware import ALL_FLAVORS, HARDWARE_SPECS, resolve_hardware

if TYPE_CHECKING:
    from agent.core.tools import ToolSpec

logger = logging.getLogger(__name__)

VALID_BACKENDS = ("hf", "modal")

__all__ = [
    "get_compute_tools",
    "ALL_FLAVORS",
    "HARDWARE_SPECS",
    "resolve_hardware",
    "VALID_BACKENDS",
]


def get_compute_tools(backend: str, local_mode: bool = False) -> "list[ToolSpec]":
    """Return sandbox + jobs ToolSpecs for the requested backend.

    ``local_mode`` takes precedence — the user's local machine never uses
    a remote sandbox or jobs runner.
    """
    if local_mode:
        from agent.tools.local_tools import get_local_tools

        return get_local_tools()

    if backend not in VALID_BACKENDS:
        logger.warning(
            "Unknown compute_backend %r, falling back to 'hf'. Valid: %s",
            backend,
            VALID_BACKENDS,
        )
        backend = "hf"

    if backend == "modal":
        from agent.tools.compute.jobs import get_jobs_tool
        from agent.tools.compute.sandbox import get_sandbox_tools

        tools = get_sandbox_tools()
        tools.append(get_jobs_tool())
        logger.info("Using Modal compute backend")
        return tools

    from agent.core.tools import ToolSpec
    from agent.tools.jobs_tool import HF_JOBS_TOOL_SPEC, hf_jobs_handler
    from agent.tools.sandbox_tool import get_sandbox_tools

    tools = get_sandbox_tools()
    tools.append(
        ToolSpec(
            name=str(HF_JOBS_TOOL_SPEC["name"]),
            description=str(HF_JOBS_TOOL_SPEC["description"]),
            parameters=dict(HF_JOBS_TOOL_SPEC["parameters"]),  # type: ignore[arg-type]
            handler=hf_jobs_handler,
        )
    )
    logger.info("Using HF compute backend")
    return tools
