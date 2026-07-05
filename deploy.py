"""Modal deployment — wraps the FastAPI backend as a Modal ASGI app.

Usage::

    modal deploy deploy.py

The container defaults to one instance because session state still lives mostly
in process memory. Override CAST_MODAL_MIN_CONTAINERS / CAST_MODAL_MAX_CONTAINERS
only when running with shared session state.

Secrets come from a single ``modal.Secret`` named ``cast-secrets``::

    modal secret create cast-secrets \
        ANTHROPIC_API_KEY=... HF_TOKEN=... \
        OAUTH_CLIENT_ID=... OAUTH_CLIENT_SECRET=... \
        OPENID_PROVIDER_URL=https://huggingface.co \
        HF_OAUTH_ORG_ID=... HF_OAUTH_ORG_NAME=... HF_OAUTH_ORG_JOIN_URL=...
"""

from __future__ import annotations

import os
from pathlib import Path

import modal

PROJECT_ROOT = Path(__file__).parent
STATIC_DIR = PROJECT_ROOT / "app" / "static"
MIN_CONTAINERS = int(os.environ.get("CAST_MODAL_MIN_CONTAINERS", "1"))
MAX_CONTAINERS = int(os.environ.get("CAST_MODAL_MAX_CONTAINERS", "1"))
SCALEDOWN_WINDOW = int(os.environ.get("CAST_MODAL_SCALEDOWN_WINDOW", str(60 * 20)))

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "curl")
    .pip_install("uv")
    .add_local_file(PROJECT_ROOT / "pyproject.toml", "/tmp/pyproject.toml", copy=True)
    .run_commands(
        "cd /tmp && uv pip install --system --no-cache -r pyproject.toml",
        "uv pip install --system --no-cache modal>=0.66",
    )
    .add_local_python_source("agent")
    .add_local_dir(PROJECT_ROOT / "agent" / "prompts", "/root/agent/prompts")
    .add_local_dir(PROJECT_ROOT / "app", "/root/app")
    .add_local_dir(PROJECT_ROOT / "configs", "/root/configs")
)

if STATIC_DIR.exists():
    image = image.add_local_dir(STATIC_DIR, "/root/app/static")

app = modal.App("cast")
secrets = [modal.Secret.from_name("cast-secrets")]


@app.function(
    image=image,
    secrets=secrets,
    min_containers=MIN_CONTAINERS,
    max_containers=MAX_CONTAINERS,
    timeout=60 * 60,
    scaledown_window=SCALEDOWN_WINDOW,
)
@modal.concurrent(max_inputs=100)
@modal.asgi_app()
def fastapi_app():
    import sys

    sys.path.insert(0, "/root/app")
    sys.path.insert(0, "/root")

    from app.main import app as web_app

    return web_app
