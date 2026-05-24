"""Modal-serializable worker functions.

CRITICAL: This module MUST NOT import anything from ``agent.*`` at the
top level.  Modal serializes these functions by module+name reference.
When the worker container re-imports this file to deserialize them, only
the user's pip deps are available — ``fastmcp``, ``litellm``, and the
rest of the agent stack are absent.  Any agent-level import here would
cause ``ModuleNotFoundError`` on the worker side.

Each function receives an optional ``log_queue`` (a hydrated
``modal.Queue`` handle) used as a real-time side-channel: every output
line is pushed to the queue so the controlling process can stream it
back to the user.  A ``None`` sentinel signals EOF.  Queue writes are
best-effort — a broken queue must never kill the running job.
"""

from __future__ import annotations

from typing import Any


def run_python_script(
    script_b64: str,
    script_args: list[str] | None = None,
    log_queue: Any | None = None,
) -> int:
    """Decode a base64-encoded Python script, write it to a temp file, run it.

    Returns the subprocess exit code.
    """
    import base64 as _b64
    import os as _os
    import subprocess as _sp
    import sys as _sys
    import tempfile as _tf

    src = _b64.b64decode(script_b64).decode("utf-8")
    with _tf.NamedTemporaryFile(mode="w", suffix=".py", delete=False) as f:
        f.write(src)
        path = f.name

    try:
        proc = _sp.Popen(
            [_sys.executable, path, *(script_args or [])],
            stdout=_sp.PIPE,
            stderr=_sp.STDOUT,
            text=True,
            bufsize=1,
        )
        assert proc.stdout is not None
        for line in proc.stdout:
            print(line, end="", flush=True)
            if log_queue is not None:
                try:
                    log_queue.put(line, partition="logs")
                except Exception:
                    pass
        rc = proc.wait()
    finally:
        try:
            _os.unlink(path)
        except OSError:
            pass

    if log_queue is not None:
        try:
            log_queue.put(None, partition="logs")
        except Exception:
            pass
    return rc


def run_command(
    command: list[str],
    log_queue: Any | None = None,
) -> int:
    """Execute an arbitrary command (Docker-mode jobs).

    Returns the subprocess exit code.
    """
    import subprocess as _sp

    proc = _sp.Popen(
        command,
        stdout=_sp.PIPE,
        stderr=_sp.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        print(line, end="", flush=True)
        if log_queue is not None:
            try:
                log_queue.put(line, partition="logs")
            except Exception:
                pass
    rc = proc.wait()

    if log_queue is not None:
        try:
            log_queue.put(None, partition="logs")
        except Exception:
            pass
    return rc
