"""Modal Sandbox — interactive remote execution environment.

Provides the same agent-facing tool surface as the HF sandbox
(``sandbox_create``, ``bash``, ``read``, ``write``, ``edit``) backed by
``modal.Sandbox``.  Modal sandboxes start in seconds, support per-call
GPU attachment, and bill per-second.

Design:
  - ``ModalSandbox`` owns one ``modal.Sandbox`` handle and exposes
    typed methods (bash, read_file, write_file, edit_file).
  - Each tool has an explicit handler function; there is no generic
    ``call_tool`` dispatch on the sandbox itself.
  - The Modal App is created per-sandbox, not as a process-global
    singleton, so multiple sessions in the same process are isolated.
  - Hardware specs come from ``hardware.py`` — single source of truth.
"""

from __future__ import annotations

import asyncio
import logging
import os
import threading
import uuid
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)

OUTPUT_LIMIT = 25_000
DEFAULT_READ_LIMIT = 2_000
LINE_LIMIT = 4_000
DEFAULT_BASH_TIMEOUT = 240
MAX_BASH_TIMEOUT = 1_200
SANDBOX_LIFETIME = 4 * 3600


# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------


def _truncate(text: str, limit: int = OUTPUT_LIMIT) -> str:
    if len(text) <= limit:
        return text
    head_budget = int(limit * 0.25)
    tail_budget = limit - head_budget
    omitted = len(text) - limit
    return (
        text[:head_budget]
        + f"\n\n... ({omitted:,} of {len(text):,} chars omitted) ...\n\n"
        + text[-tail_budget:]
    )


# ---------------------------------------------------------------------------
# ModalSandbox
# ---------------------------------------------------------------------------


@dataclass
class ModalSandbox:
    """Handle to a running ``modal.Sandbox``.

    Created via the ``create`` classmethod.  All operations are
    synchronous (Modal SDK is sync); callers wrap in
    ``asyncio.to_thread`` where needed.
    """

    id: str
    hardware: str = "cpu-basic"
    _sb: Any = field(default=None, repr=False)
    _files_read: set = field(default_factory=set, repr=False)

    class Cancelled(Exception):
        """Raised when sandbox creation is cancelled."""

    @property
    def url(self) -> str:
        ws = os.environ.get("MODAL_WORKSPACE", "")
        env = os.environ.get("MODAL_ENVIRONMENT", "main")
        if ws:
            return f"https://modal.com/apps/{ws}/{env}/sandboxes/{self.id}"
        return f"modal://sandbox/{self.id}"

    @property
    def is_alive(self) -> bool:
        if self._sb is None:
            return False
        try:
            return self._sb.poll() is None
        except Exception:
            return False

    # -- lifecycle -----------------------------------------------------------

    @classmethod
    def create(
        cls,
        *,
        hardware: str = "cpu-basic",
        timeout: int = SANDBOX_LIFETIME,
        secrets: dict[str, str] | None = None,
        log: Any = None,
        cancel_event: threading.Event | None = None,
    ) -> ModalSandbox:
        """Spin up a fresh ``modal.Sandbox``."""
        import modal

        from agent.tools.compute.hardware import build_image, resolve_hardware

        _log = log or (lambda msg: None)
        if cancel_event and cancel_event.is_set():
            raise cls.Cancelled("Cancelled before start")

        spec = resolve_hardware(hardware)
        image = build_image(
            extra_apt=["vim", "nano", "jq", "htop", "procps", "tmux"],
        )

        app = modal.App.lookup("ml-intern-sandbox", create_if_missing=True)

        sb_kwargs: dict[str, Any] = {
            "image": image,
            "app": app,
            "timeout": timeout,
            "workdir": "/app",
        }
        if spec.gpu:
            sb_kwargs["gpu"] = spec.gpu
        if spec.cpu:
            sb_kwargs["cpu"] = spec.cpu
        if spec.memory_mb:
            sb_kwargs["memory"] = spec.memory_mb
        if secrets:
            sb_kwargs["secrets"] = [modal.Secret.from_dict(dict(secrets))]  # type: ignore[arg-type]

        _log(f"Creating Modal sandbox (hardware={hardware}, gpu={spec.gpu or 'none'})...")
        modal_sb = modal.Sandbox.create(**sb_kwargs)

        if cancel_event and cancel_event.is_set():
            try:
                modal_sb.terminate()
            except Exception:
                pass
            raise cls.Cancelled("Cancelled during start")

        sb_id = getattr(modal_sb, "object_id", None) or f"sb-{uuid.uuid4().hex[:8]}"
        _log(f"Sandbox ready: {sb_id}")
        return cls(id=sb_id, hardware=hardware, _sb=modal_sb)

    def terminate(self) -> None:
        """Terminate the underlying sandbox.  Idempotent."""
        if self._sb is None:
            return
        try:
            self._sb.terminate()
        finally:
            self._sb = None

    # -- operations ----------------------------------------------------------

    def _exec(
        self, *cmd: str, timeout: int = DEFAULT_BASH_TIMEOUT, workdir: str | None = None
    ) -> tuple[str, int]:
        """Low-level exec returning (combined_output, exit_code)."""
        if self._sb is None:
            return "Sandbox is no longer running.", -1
        kwargs: dict[str, Any] = {"timeout": min(timeout, MAX_BASH_TIMEOUT)}
        if workdir:
            kwargs["workdir"] = workdir
        try:
            proc = self._sb.exec(*cmd, **kwargs)
            stdout = proc.stdout.read() if proc.stdout else ""
            stderr = proc.stderr.read() if proc.stderr else ""
            rc = proc.wait()
            return _truncate((stdout or "") + (stderr or "")), rc
        except Exception as e:
            return str(e), -1

    def bash(
        self,
        command: str,
        *,
        workdir: str | None = None,
        timeout: int = DEFAULT_BASH_TIMEOUT,
    ) -> tuple[str, bool]:
        output, rc = self._exec(
            "/bin/bash",
            "-lc",
            command,
            timeout=timeout,
            workdir=workdir or "/app",
        )
        if rc == 0:
            return output or "(no output)", True
        return f"{output}\n\nExit code {rc}" if output else f"Exit code {rc}", False

    def read_file(
        self, path: str, *, offset: int | None = None, limit: int | None = None
    ) -> tuple[str, bool]:
        if self._sb is None:
            return "Sandbox is no longer running.", False
        self._files_read.add(path)
        try:
            with self._sb.open(path, "r") as f:
                text = f.read()
        except FileNotFoundError:
            return f"File not found: {path}", False
        except IsADirectoryError:
            return f"Is a directory: {path}", False
        except Exception as e:
            return str(e), False

        lines = text.splitlines()
        start = (offset or 1) - 1
        end = start + (limit or DEFAULT_READ_LIMIT)
        selected = lines[start:end]
        numbered = "\n".join(
            f"{start + i + 1}\t"
            + (ln if len(ln) <= LINE_LIMIT else ln[:LINE_LIMIT] + " ...(truncated)")
            for i, ln in enumerate(selected)
        )
        return numbered, True

    def write_file(self, path: str, content: str) -> tuple[str, bool]:
        if self._sb is None:
            return "Sandbox is no longer running.", False

        if path not in self._files_read:
            exists_out, rc = self._exec("/bin/sh", "-c", f"test -e {path!r} && echo y", timeout=10)
            if "y" in exists_out:
                return (
                    f"File {path} exists but has not been read. "
                    f"Read it first, or use edit for targeted changes."
                ), False

        parent = os.path.dirname(path) or "/"
        self._exec("/bin/sh", "-c", f"mkdir -p {parent!r}", timeout=10)
        try:
            with self._sb.open(path, "w") as f:
                f.write(content)
        except Exception as e:
            return str(e), False
        self._files_read.add(path)
        return f"Wrote {len(content)} bytes to {path}", True

    def edit_file(
        self,
        path: str,
        old_str: str,
        new_str: str,
        *,
        replace_all: bool = False,
        mode: str = "replace",
    ) -> tuple[str, bool]:
        if old_str == new_str:
            return "old_str and new_str are identical.", False
        if path not in self._files_read:
            return f"File {path} has not been read. Read it first.", False
        if self._sb is None:
            return "Sandbox is no longer running.", False

        try:
            with self._sb.open(path, "r") as f:
                content = f.read()
        except FileNotFoundError:
            return f"File not found: {path}", False
        except Exception as e:
            return str(e), False

        if old_str not in content:
            return "old_str not found in file.", False

        count = content.count(old_str)

        if mode == "replace":
            if count > 1 and not replace_all:
                return (
                    f"old_str appears {count} times. "
                    f"Use replace_all=true or provide more context."
                ), False
            new_content = (
                content.replace(old_str, new_str)
                if replace_all
                else content.replace(old_str, new_str, 1)
            )
            replacements = count if replace_all else 1
        elif mode == "append_after":
            idx = content.index(old_str) + len(old_str)
            new_content = content[:idx] + new_str + content[idx:]
            replacements = 1
        elif mode == "prepend_before":
            idx = content.index(old_str)
            new_content = content[:idx] + new_str + content[idx:]
            replacements = 1
        else:
            return f"Unknown mode: {mode}", False

        try:
            with self._sb.open(path, "w") as f:
                f.write(new_content)
        except Exception as e:
            return str(e), False

        suffix = "s" if replacements != 1 else ""
        return f"Edited {path} ({replacements} replacement{suffix})", True


# ---------------------------------------------------------------------------
# Script resolution (works for any sandbox with read_file)
# ---------------------------------------------------------------------------


def _looks_like_path(s: str) -> bool:
    return (
        isinstance(s, str)
        and s.strip() == s
        and not any(c in s for c in "\r\n\0")
        and (s.startswith("/") or s.startswith("./") or s.startswith("../"))
    )


async def resolve_script(sandbox: Any, script: str) -> tuple[str | None, str | None]:
    """Read a sandbox file if *script* looks like a path.

    Returns (content, error).  Both None if *script* is not a path.
    Works with both ModalSandbox and HF Sandbox (both expose read_file/read).
    """
    if not sandbox or not _looks_like_path(script):
        return None, None
    try:
        if isinstance(sandbox, ModalSandbox):
            output, ok = await asyncio.to_thread(sandbox.read_file, script, limit=100_000)
        else:
            result = await asyncio.to_thread(sandbox.read, script, limit=100_000)
            output, ok = (result.output, result.success) if result else ("", False)

        if ok and output:
            lines = []
            for line in output.split("\n"):
                parts = line.split("\t", 1)
                lines.append(parts[1] if len(parts) == 2 else line)
            return "\n".join(lines), None
        return None, f"Failed to read {script} from sandbox"
    except Exception as e:
        return None, f"Failed to read {script} from sandbox: {e}"


# ---------------------------------------------------------------------------
# Tool specifications
# ---------------------------------------------------------------------------

SANDBOX_CREATE_SPEC: dict[str, Any] = {
    "name": "sandbox_create",
    "description": (
        "Create a persistent remote Linux environment for developing and testing scripts.\n\n"
        "Workflow: sandbox_create -> write script -> pip install -> test with small run -> "
        "fix errors -> hf_jobs at scale.\n"
        "The sandbox persists across tool calls within the session.\n\n"
        "Use this when: you need to develop, test, and iterate on scripts before launching "
        "at scale.  Especially for training scripts where you need to verify imports, test "
        "on a small subset, and fix errors interactively.\n\n"
        "Skip this when: the task is a simple one-shot operation or the script is copied "
        "from a verified working example.\n\n"
        "For ML code that uses CUDA/bf16/model loading: use GPU hardware (a10g-small minimum). "
        "CPU sandboxes cannot run GPU code paths.\n\n"
        "Hardware tiers: "
        + ", ".join(
            f"**{f}**"
            for f in sorted(
                __import__("agent.tools.compute.hardware", fromlist=["ALL_FLAVORS"]).ALL_FLAVORS
                if False
                else [
                    "cpu-basic",
                    "cpu-upgrade",
                    "a10g-small",
                    "a10g-large",
                    "a10g-largex2",
                    "a10g-largex4",
                    "a100-large",
                    "l4x1",
                    "l40sx1",
                ]
            )
        )
        + ".\n"
        "Common picks: a10g-small (1-3B), a10g-large (7-13B), a100-large (30B+).\n"
    ),
    "parameters": {
        "type": "object",
        "required": [],
        "additionalProperties": False,
        "properties": {
            "hardware": {
                "type": "string",
                "enum": [
                    "cpu-basic",
                    "cpu-upgrade",
                    "a10g-small",
                    "a10g-large",
                    "a10g-largex2",
                    "a10g-largex4",
                    "a100-large",
                    "l4x1",
                    "l40sx1",
                ],
                "description": "Hardware tier (default: cpu-basic).",
            },
        },
    },
}

BASH_SPEC: dict[str, Any] = {
    "name": "bash",
    "description": (
        "Run a shell command in the remote sandbox and return stdout/stderr.\n\n"
        "Do NOT use bash for file operations — use dedicated tools:\n"
        "- read (not cat/head/tail)\n"
        "- edit (not sed/awk)\n"
        "- write (not echo/cat <<EOF)\n\n"
        "Commands run in a shell at /app.  Each invocation is independent — "
        "use files in /app to persist state.  pip/uv install work out of the box.\n"
        f"Timeout default {DEFAULT_BASH_TIMEOUT}s, max {MAX_BASH_TIMEOUT}s."
    ),
    "parameters": {
        "type": "object",
        "required": ["command"],
        "additionalProperties": False,
        "properties": {
            "command": {"type": "string", "description": "Shell command to execute."},
            "description": {"type": "string", "description": "Short description (5-10 words)."},
            "work_dir": {"type": "string", "description": "Working directory (default: /app)."},
            "timeout": {
                "type": "integer",
                "description": f"Timeout in seconds (default: {DEFAULT_BASH_TIMEOUT}, max: {MAX_BASH_TIMEOUT}).",
            },
        },
    },
}

READ_SPEC: dict[str, Any] = {
    "name": "read",
    "description": (
        "Read a file from the sandbox.  Returns line-numbered content (cat -n format).\n\n"
        "By default reads up to 2000 lines.  Use offset/limit for large files.\n"
        "IMPORTANT: Always read a file before editing or overwriting it."
    ),
    "parameters": {
        "type": "object",
        "required": ["path"],
        "additionalProperties": False,
        "properties": {
            "path": {"type": "string", "description": "Absolute path to the file."},
            "offset": {"type": "integer", "description": "1-based starting line."},
            "limit": {"type": "integer", "description": "Number of lines to read."},
        },
    },
}

WRITE_SPEC: dict[str, Any] = {
    "name": "write",
    "description": (
        "Write a file to the sandbox.  Overwrites existing files.\n\n"
        "If the file exists, you MUST read it first.\n"
        "Prefer edit for targeted changes.  Creates parent directories."
    ),
    "parameters": {
        "type": "object",
        "required": ["path", "content"],
        "additionalProperties": False,
        "properties": {
            "path": {"type": "string", "description": "Absolute path."},
            "content": {"type": "string", "description": "Complete file content."},
        },
    },
}

EDIT_SPEC: dict[str, Any] = {
    "name": "edit",
    "description": (
        "String replacement in a sandbox file.\n\n"
        "You must read the file first.  Fails if old_str is not unique — "
        "provide more context or set replace_all=true.\n"
        "Modes: replace (default), append_after, prepend_before."
    ),
    "parameters": {
        "type": "object",
        "required": ["path", "old_str", "new_str"],
        "additionalProperties": False,
        "properties": {
            "path": {"type": "string", "description": "Absolute path."},
            "old_str": {"type": "string", "description": "Text to find."},
            "new_str": {"type": "string", "description": "Replacement text."},
            "replace_all": {"type": "boolean", "default": False},
            "mode": {
                "type": "string",
                "enum": ["replace", "append_after", "prepend_before"],
                "default": "replace",
            },
        },
    },
}

_TOOL_SPECS = [SANDBOX_CREATE_SPEC, BASH_SPEC, READ_SPEC, WRITE_SPEC, EDIT_SPEC]


# ---------------------------------------------------------------------------
# Tool handlers
# ---------------------------------------------------------------------------


async def _auto_create_sandbox(
    session: Any, hardware: str = "cpu-basic"
) -> tuple[ModalSandbox | None, str | None]:
    """Ensure a sandbox exists on the session; auto-create if needed."""
    from agent.core.session import Event

    if session and getattr(session, "sandbox", None):
        return session.sandbox, None
    if not session:
        return None, "No session available."

    await session.send_event(
        Event(
            event_type="tool_log",
            data={"tool": "sandbox", "log": f"Auto-creating sandbox ({hardware})..."},
        )
    )

    loop = asyncio.get_running_loop()

    def _log(msg: str) -> None:
        loop.call_soon_threadsafe(
            session.event_queue.put_nowait,
            Event(event_type="tool_log", data={"tool": "sandbox", "log": msg}),
        )

    cancel_flag = threading.Event()

    async def _watch_cancel():
        await session._cancelled.wait()
        cancel_flag.set()

    watcher = asyncio.create_task(_watch_cancel())

    secrets: dict[str, str] = {}
    if session.hf_token:
        secrets["HF_TOKEN"] = session.hf_token
        secrets["HUGGINGFACE_HUB_TOKEN"] = session.hf_token

    try:
        sb = await asyncio.to_thread(
            ModalSandbox.create,
            hardware=hardware,
            secrets=secrets or None,
            log=_log,
            cancel_event=cancel_flag,
        )
    except ModalSandbox.Cancelled:
        return None, "Sandbox creation cancelled."
    except Exception as e:
        return None, f"Failed to create sandbox: {e}"
    finally:
        watcher.cancel()

    session.sandbox = sb
    await session.send_event(
        Event(
            event_type="tool_log",
            data={"tool": "sandbox", "log": f"Sandbox ready: {sb.id}"},
        )
    )
    return sb, None


async def _handle_sandbox_create(args: dict[str, Any], session: Any = None) -> tuple[str, bool]:
    if session and getattr(session, "sandbox", None):
        sb = session.sandbox
        return (
            f"Sandbox already active: {sb.id}\n"
            f"Hardware: {sb.hardware}\n"
            f"Use bash/read/write/edit to interact."
        ), True

    hardware = args.get("hardware", "cpu-basic")
    sb, err = await _auto_create_sandbox(session, hardware)
    if err or sb is None:
        return err or "Failed to create sandbox.", False
    return (
        f"Sandbox created: {sb.id}\n"
        f"Hardware: {hardware}\n"
        f"URL: {sb.url}\n"
        f"Use bash/read/write/edit to interact."
    ), True


async def _handle_bash(args: dict[str, Any], session: Any = None) -> tuple[str, bool]:
    sb, err = await _auto_create_sandbox(session)
    if err or sb is None:
        return err or "No sandbox available.", False
    return await asyncio.to_thread(
        sb.bash,
        args["command"],
        workdir=args.get("work_dir"),
        timeout=args.get("timeout", DEFAULT_BASH_TIMEOUT),
    )


async def _handle_read(args: dict[str, Any], session: Any = None) -> tuple[str, bool]:
    sb, err = await _auto_create_sandbox(session)
    if err or sb is None:
        return err or "No sandbox available.", False
    return await asyncio.to_thread(
        sb.read_file,
        args["path"],
        offset=args.get("offset"),
        limit=args.get("limit"),
    )


async def _handle_write(args: dict[str, Any], session: Any = None) -> tuple[str, bool]:
    sb, err = await _auto_create_sandbox(session)
    if err or sb is None:
        return err or "No sandbox available.", False
    return await asyncio.to_thread(sb.write_file, args["path"], args["content"])


async def _handle_edit(args: dict[str, Any], session: Any = None) -> tuple[str, bool]:
    sb, err = await _auto_create_sandbox(session)
    if err or sb is None:
        return err or "No sandbox available.", False
    return await asyncio.to_thread(
        sb.edit_file,
        args["path"],
        args["old_str"],
        args["new_str"],
        replace_all=args.get("replace_all", False),
        mode=args.get("mode", "replace"),
    )


_HANDLERS = {
    "sandbox_create": _handle_sandbox_create,
    "bash": _handle_bash,
    "read": _handle_read,
    "write": _handle_write,
    "edit": _handle_edit,
}


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def get_sandbox_tools() -> list:
    """Return 5 ToolSpecs for the Modal sandbox."""
    from agent.core.tools import ToolSpec

    return [
        ToolSpec(
            name=spec["name"],
            description=spec["description"],
            parameters=spec["parameters"],
            handler=_HANDLERS[spec["name"]],
        )
        for spec in _TOOL_SPECS
    ]
