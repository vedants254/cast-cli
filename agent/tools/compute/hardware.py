"""Hardware specifications and Modal image builder.

Single source of truth for mapping HF-style hardware flavor strings to
Modal GPU/CPU/memory configurations.  Both sandbox and jobs modules import
from here — nothing is duplicated.

The image builder caches by dependency set so repeated calls with the same
pip list skip the build entirely.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from threading import Lock
from typing import Any

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class HardwareSpec:
    """Immutable description of a compute tier."""

    flavor: str
    gpu: str | None = None
    cpu: float | None = None
    memory_mb: int | None = None


HARDWARE_SPECS: dict[str, HardwareSpec] = {
    "cpu-basic": HardwareSpec("cpu-basic", cpu=2.0, memory_mb=16_384),
    "cpu-upgrade": HardwareSpec("cpu-upgrade", cpu=8.0, memory_mb=32_768),
    "a10g-small": HardwareSpec("a10g-small", gpu="A10G"),
    "a10g-large": HardwareSpec("a10g-large", gpu="A10G"),
    "a10g-largex2": HardwareSpec("a10g-largex2", gpu="A10G:2"),
    "a10g-largex4": HardwareSpec("a10g-largex4", gpu="A10G:4"),
    "a100-large": HardwareSpec("a100-large", gpu="A100-80GB"),
    "l4x1": HardwareSpec("l4x1", gpu="L4"),
    "l40sx1": HardwareSpec("l40sx1", gpu="L40S"),
}

ALL_FLAVORS: list[str] = sorted(HARDWARE_SPECS)

DEFAULT_ENV: dict[str, str] = {
    "HF_HUB_DISABLE_PROGRESS_BARS": "1",
    "TQDM_DISABLE": "1",
    "HF_HUB_ENABLE_HF_TRANSFER": "1",
    "UV_NO_PROGRESS": "1",
    "PYTHONWARNINGS": "ignore::DeprecationWarning",
}


def resolve_hardware(flavor: str) -> HardwareSpec:
    """Look up a hardware flavor, falling back to cpu-basic for unknowns."""
    spec = HARDWARE_SPECS.get(flavor)
    if spec is not None:
        return spec
    logger.warning("Unknown hardware flavor %r, defaulting to cpu-basic", flavor)
    return HARDWARE_SPECS["cpu-basic"]


# ---------------------------------------------------------------------------
# Cached Modal image builder
# ---------------------------------------------------------------------------

_IMAGE_CACHE: dict[tuple, Any] = {}
_IMAGE_LOCK = Lock()


def build_image(
    deps: list[str] | None = None,
    *,
    registry_base: str | None = None,
    extra_env: dict[str, str] | None = None,
    extra_apt: list[str] | None = None,
) -> Any:
    """Build or retrieve a cached ``modal.Image``.

    Args:
        deps: pip packages to install (ignored when *registry_base* is set).
        registry_base: Docker registry image for "docker mode" jobs.
        extra_env: Merged on top of ``DEFAULT_ENV``.
        extra_apt: Additional apt packages (sandbox installs editor/htop etc).

    Returns:
        A ``modal.Image`` ready to pass to Sandbox.create or Function.
    """
    import modal

    if registry_base:
        return modal.Image.from_registry(registry_base, add_python="3.12")

    deps = list(deps or [])
    for required in ("hf-transfer", "huggingface_hub"):
        if required not in deps:
            deps.append(required)

    env = {**DEFAULT_ENV, **(extra_env or {})}
    apt_tuple = tuple(sorted(extra_apt or []))
    cache_key = (tuple(sorted(deps)), apt_tuple, tuple(sorted(env.items())))

    with _IMAGE_LOCK:
        cached = _IMAGE_CACHE.get(cache_key)
        if cached is not None:
            return cached

        apt = ["git", "git-lfs", "curl", "wget", "build-essential", *apt_tuple]
        image = (
            modal.Image.debian_slim(python_version="3.12")
            .apt_install(*apt)
            .pip_install("uv", *deps)
            .env(env)
            .workdir("/app")
        )
        _IMAGE_CACHE[cache_key] = image
        return image
