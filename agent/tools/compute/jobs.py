"""Modal Jobs — run Python scripts or Docker containers on Modal GPUs.

Provides the ``hf_jobs`` tool (name kept for prompt compatibility) backed
by ``modal.Function`` instead of HF Jobs.

Key differences from the original:
  - ``JobTracker`` lives on the session, not as a module-level singleton.
    Multiple sessions in the same process are isolated.
  - Scheduled-job operations removed — they were placeholders that never
    actually scheduled anything.  Use ``modal deploy`` with
    ``@app.function(schedule=...)`` for real cron.
  - Image building delegates to ``hardware.build_image`` — single cache.
  - Worker functions live in ``workers.py`` (Modal serialization boundary).
"""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from agent.tools.compute.hardware import ALL_FLAVORS

logger = logging.getLogger(__name__)

_ANSI_RE = re.compile(r"\x1b\[[0-9;]*[a-zA-Z]|\x1b\].*?\x07")


def _strip_ansi(text: str) -> str:
    return _ANSI_RE.sub("", text)


def _parse_timeout(value: str | int | None, default: int = 1800) -> int:
    """Convert human-readable timeout strings ('8h', '30m') to seconds."""
    if value is None:
        return default
    if isinstance(value, int):
        return value
    s = str(value).strip().lower()
    m = re.match(r"^(\d+(?:\.\d+)?)\s*([smhd]?)$", s)
    if not m:
        return default
    n = float(m.group(1))
    unit = m.group(2) or "s"
    return int(n * {"s": 1, "m": 60, "h": 3600, "d": 86400}[unit])


# ---------------------------------------------------------------------------
# Session-scoped job tracking
# ---------------------------------------------------------------------------


@dataclass
class JobRecord:
    id: str
    job_type: str
    flavor: str
    gpu: str | None
    status: str
    created_at: str
    url: str
    description: str = ""
    function_call: Any = field(default=None, repr=False)
    log_queue: Any = field(default=None, repr=False)
    logs: list[str] = field(default_factory=list)
    _done: bool = field(default=False, repr=False)


class JobTracker:
    """Per-session tracker for spawned Modal jobs.

    Attach to a session via ``_get_tracker(session)`` — never instantiate
    at module level.
    """

    def __init__(self) -> None:
        self._jobs: dict[str, JobRecord] = {}

    def add(self, record: JobRecord) -> None:
        self._jobs[record.id] = record

    def get(self, job_id: str) -> JobRecord | None:
        return self._jobs.get(job_id)

    def list_all(self, *, status: str | None = None) -> list[JobRecord]:
        jobs = list(self._jobs.values())
        if status:
            jobs = [j for j in jobs if j.status.upper() == status.upper()]
        return jobs


def _get_tracker(session: Any) -> JobTracker:
    """Return (or create) the JobTracker on this session."""
    tracker = getattr(session, "_job_tracker", None)
    if tracker is None:
        tracker = JobTracker()
        session._job_tracker = tracker
    return tracker


# ---------------------------------------------------------------------------
# Job runner
# ---------------------------------------------------------------------------


class ModalJobRunner:
    """Executes and manages jobs on Modal infrastructure."""

    def __init__(
        self,
        session: Any,
        tool_call_id: str | None = None,
    ) -> None:
        self.session = session
        self.tool_call_id = tool_call_id
        self.hf_token: str | None = getattr(session, "hf_token", None) if session else None

    async def _log(self, msg: str) -> None:
        if self.session:
            from agent.core.session import Event

            await self.session.send_event(
                Event(event_type="tool_log", data={"tool": "hf_jobs", "log": msg})
            )

    async def _emit_state(self, state: str, job_url: str) -> None:
        if self.session and self.tool_call_id:
            from agent.core.session import Event

            await self.session.send_event(
                Event(
                    event_type="tool_state_change",
                    data={
                        "tool_call_id": self.tool_call_id,
                        "tool": "hf_jobs",
                        "state": state,
                        "jobUrl": job_url,
                    },
                )
            )

    # -- run ----------------------------------------------------------------

    async def run(self, args: dict[str, Any]) -> tuple[str, bool]:
        import modal

        from agent.tools.compute.hardware import build_image, resolve_hardware
        from agent.tools.compute.workers import run_command, run_python_script

        script = args.get("script")
        command = args.get("command")
        if script and command:
            return "'script' and 'command' are mutually exclusive.", False
        if not script and not command:
            return "Provide 'script' (Python) or 'command' (Docker).", False

        flavor = args.get("hardware_flavor", "cpu-basic")
        spec = resolve_hardware(flavor)
        timeout_s = _parse_timeout(args.get("timeout", "30m"))

        env = dict(args.get("env") or {})
        secret_dict: dict[str, str] = {}
        for k, v in (args.get("secrets") or {}).items():
            if isinstance(v, str) and not v.strip().startswith("$"):
                secret_dict[k] = v
        if self.hf_token:
            secret_dict.setdefault("HF_TOKEN", self.hf_token)
            secret_dict.setdefault("HUGGINGFACE_HUB_TOKEN", self.hf_token)

        if script:
            deps = args.get("dependencies") or []
            image = build_image(deps, extra_env=env)
            job_type = "Python"
        else:
            image = build_image(registry_base=args.get("image", "python:3.12"), extra_env=env)
            job_type = "Docker"

        app = modal.App(f"ml-intern-job-{uuid.uuid4().hex[:8]}")
        secrets = [modal.Secret.from_dict(secret_dict)] if secret_dict else []  # type: ignore[arg-type]

        fn_kwargs: dict[str, Any] = {
            "image": image,
            "timeout": min(timeout_s, 24 * 3600),
            "secrets": secrets,
        }
        if spec.gpu:
            fn_kwargs["gpu"] = spec.gpu

        queue_ctx = modal.Queue.ephemeral()
        log_queue = await queue_ctx.__aenter__()

        if script:
            script_b64 = base64.b64encode(script.encode("utf-8")).decode("utf-8")
            script_args = args.get("script_args") or []
            worker = app.function(**fn_kwargs)(run_python_script)  # type: ignore[assignment]
            launch_args: tuple = (script_b64, script_args, log_queue)
        else:
            worker = app.function(**fn_kwargs)(run_command)  # type: ignore[assignment,arg-type]
            launch_args = (list(command or []), log_queue)

        loop = asyncio.get_running_loop()

        def _spawn() -> Any:
            with app.run(detach=True):
                return worker.spawn(*launch_args)

        function_call = await loop.run_in_executor(None, _spawn)

        call_id = getattr(function_call, "object_id", None) or f"fc-{uuid.uuid4().hex[:8]}"
        ws = os.environ.get("MODAL_WORKSPACE", "")
        env_name = os.environ.get("MODAL_ENVIRONMENT", "main")
        job_url = f"https://modal.com/apps/{ws}/{env_name}/calls/{call_id}"

        tracker = _get_tracker(self.session)
        record = JobRecord(
            id=call_id,
            job_type=job_type,
            flavor=flavor,
            gpu=spec.gpu,
            status="RUNNING",
            created_at=datetime.now(timezone.utc).isoformat(),
            url=job_url,
            description=f"{job_type} job on {flavor}",
            function_call=function_call,
            log_queue=log_queue,
        )
        tracker.add(record)

        if self.session:
            self.session._running_job_ids.add(call_id)

        await self._emit_state("running", job_url)

        try:
            final_status, all_logs = await self._stream_logs(record, timeout_s)
        finally:
            try:
                await queue_ctx.__aexit__(None, None, None)
            except Exception:
                logger.debug("Failed to close log queue", exc_info=True)

        if self.session:
            self.session._running_job_ids.discard(call_id)
        await self._emit_state(final_status.lower(), job_url)

        log_text = _strip_ansi("\n".join(all_logs)) if all_logs else "(no logs)"
        return (
            f"{job_type} job completed!\n\n"
            f"**Job ID:** {call_id}\n"
            f"**Status:** {final_status}\n"
            f"**URL:** {job_url}\n\n"
            f"**Logs:**\n```\n{log_text}\n```"
        ), final_status == "COMPLETED"

    async def _stream_logs(self, record: JobRecord, timeout_s: int) -> tuple[str, list[str]]:
        """Drain the Modal Queue for real-time log lines."""
        loop = asyncio.get_running_loop()
        line_queue: asyncio.Queue = asyncio.Queue()
        SENTINEL = object()

        def _drain() -> None:
            if record.log_queue is None:
                return
            while True:
                try:
                    line = record.log_queue.get(timeout=2.0, partition="logs")
                except Exception:
                    if record._done:
                        break
                    continue
                if line is None:
                    break
                loop.call_soon_threadsafe(line_queue.put_nowait, line)
            loop.call_soon_threadsafe(line_queue.put_nowait, SENTINEL)

        def _await_result() -> str:
            try:
                record.function_call.get(timeout=min(timeout_s, 24 * 3600))
                return "COMPLETED"
            except Exception as e:
                msg = str(e).lower()
                if "cancel" in msg:
                    return "CANCELED"
                if "timeout" in msg:
                    return "TIMEOUT"
                return "FAILED"
            finally:
                record._done = True

        drain_task = loop.run_in_executor(None, _drain)
        result_task = loop.run_in_executor(None, _await_result)

        drain_done = False
        while not (drain_done and result_task.done()):
            try:
                item = await asyncio.wait_for(line_queue.get(), timeout=1.0)
            except asyncio.TimeoutError:
                continue
            if item is SENTINEL:
                drain_done = True
                continue
            record.logs.append(item)
            try:
                await self._log(item)
            except Exception:
                pass

        final_status = await result_task
        try:
            await drain_task
        except Exception:
            pass

        record.status = final_status
        return final_status, record.logs

    # -- list / inspect / logs / cancel -------------------------------------

    async def list_jobs(self, args: dict[str, Any]) -> tuple[str, bool]:
        tracker = _get_tracker(self.session)
        status = args.get("status")
        show_all = args.get("all", False)

        jobs = tracker.list_all(status=status)
        if not show_all and not status:
            jobs = [j for j in jobs if j.status == "RUNNING"]

        if not jobs:
            return "No matching jobs.", True

        rows = ["| ID | Status | Flavor | Type | Created |", "|---|---|---|---|---|"]
        for j in jobs:
            rows.append(f"| {j.id} | {j.status} | {j.flavor} | {j.job_type} | {j.created_at} |")
        return f"**Jobs ({len(jobs)}):**\n\n" + "\n".join(rows), True

    async def get_logs(self, args: dict[str, Any]) -> tuple[str, bool]:
        job_id = args.get("job_id")
        if not job_id:
            return "job_id is required.", False

        tracker = _get_tracker(self.session)
        record = tracker.get(job_id)
        if not record:
            return f"Job {job_id} not found in this session.", False

        log_text = _strip_ansi("\n".join(record.logs)) or "(no logs yet)"
        return f"**Logs for {job_id}:**\n\n```\n{log_text}\n```", True

    async def inspect_job(self, args: dict[str, Any]) -> tuple[str, bool]:
        job_id = args.get("job_id")
        if not job_id:
            return "job_id is required.", False

        tracker = _get_tracker(self.session)
        record = tracker.get(job_id)
        if not record:
            return f"Job {job_id} not found.", False

        return (
            f"**Job Details:**\n\n"
            f"- ID: {record.id}\n"
            f"- Status: {record.status}\n"
            f"- Type: {record.job_type}\n"
            f"- Flavor: {record.flavor} (gpu={record.gpu or 'none'})\n"
            f"- Created: {record.created_at}\n"
            f"- URL: {record.url}\n"
        ), True

    async def cancel_job(self, args: dict[str, Any]) -> tuple[str, bool]:
        job_id = args.get("job_id")
        if not job_id:
            return "job_id is required.", False

        tracker = _get_tracker(self.session)
        record = tracker.get(job_id)
        if not record:
            return f"Job {job_id} not found.", False

        try:
            await asyncio.to_thread(record.function_call.cancel)
            record.status = "CANCELED"
        except Exception as e:
            return f"Failed to cancel: {e}", False
        return f"Job {job_id} cancelled.", True


# ---------------------------------------------------------------------------
# Tool spec
# ---------------------------------------------------------------------------

JOBS_TOOL_SPEC: dict[str, Any] = {
    "name": "hf_jobs",
    "description": (
        "Execute Python scripts or Docker containers on Modal cloud GPUs.\n\n"
        "Two modes (mutually exclusive): Python (script + dependencies) or "
        "Docker (command + image).\n\n"
        "BEFORE submitting training jobs:\n"
        "- Find a working reference via github_find_examples + github_read_file.\n"
        "- Validate dataset format via hf_inspect_dataset.\n"
        "- Include push_to_hub=True and hub_model_id — Modal storage is ephemeral.\n\n"
        "BATCH JOBS: Submit ONE first, confirm it trains via logs, then submit the rest.\n\n"
        "Operations: run, ps, logs, inspect, cancel.\n\n"
        f"Hardware: {ALL_FLAVORS}.\n"
        "Picks: a10g-small (1-3B), a10g-large (7-13B), a100-large (30B+).\n\n"
        "OOM: reduce batch_size + raise gradient_accumulation_steps, "
        "enable gradient_checkpointing=True, or upgrade GPU.\n"
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "operation": {
                "type": "string",
                "enum": ["run", "ps", "logs", "inspect", "cancel"],
            },
            "script": {
                "type": "string",
                "description": "Python code, sandbox path, or URL. Mutually exclusive with 'command'.",
            },
            "dependencies": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Pip packages. Only with 'script'.",
            },
            "image": {
                "type": "string",
                "description": "Docker registry image. Use with 'command'.",
            },
            "command": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Command argv. Mutually exclusive with 'script'.",
            },
            "hardware_flavor": {
                "type": "string",
                "description": f"Hardware tier: {ALL_FLAVORS}.",
            },
            "timeout": {
                "type": "string",
                "description": "Max runtime ('30m', '8h'). Default: '30m'. Use >2h for training.",
            },
            "env": {"type": "object", "description": "Environment variables."},
            "secrets": {"type": "object", "description": "Sensitive env vars (injected securely)."},
            "script_args": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Extra argv for the script.",
            },
            "job_id": {"type": "string", "description": "Job ID (for logs/inspect/cancel)."},
            "all": {"type": "boolean"},
            "status": {"type": "string"},
        },
        "required": ["operation"],
    },
}


# ---------------------------------------------------------------------------
# Handler + public API
# ---------------------------------------------------------------------------


async def handle_jobs(
    arguments: dict[str, Any],
    session: Any = None,
    tool_call_id: str | None = None,
) -> tuple[str, bool]:
    """Entry point called by ToolRouter for the ``hf_jobs`` tool."""
    try:
        operation = (arguments.get("operation") or "").lower()
        if not operation:
            return "'operation' is required.", False

        # Resolve sandbox file paths before running
        script = arguments.get("script", "")
        sandbox = getattr(session, "sandbox", None) if session else None
        if sandbox and script and operation == "run":
            from agent.tools.compute.sandbox import resolve_script

            content, error = await resolve_script(sandbox, script)
            if error:
                return error, False
            if content:
                arguments = {**arguments, "script": content}

        runner = ModalJobRunner(session=session, tool_call_id=tool_call_id)

        dispatch = {
            "run": runner.run,
            "ps": runner.list_jobs,
            "logs": runner.get_logs,
            "inspect": runner.inspect_job,
            "cancel": runner.cancel_job,
        }

        handler = dispatch.get(operation)
        if handler is None:
            return (
                f'Unknown operation: "{operation}". ' f"Available: run, ps, logs, inspect, cancel."
            ), False

        return await handler(arguments)

    except Exception as e:
        logger.exception("Jobs handler error")
        return f"Error executing {arguments.get('operation', '?')}: {e}", False


def get_jobs_tool():
    """Return a single ToolSpec for the Modal jobs runner."""
    from agent.core.tools import ToolSpec

    return ToolSpec(
        name=JOBS_TOOL_SPEC["name"],
        description=JOBS_TOOL_SPEC["description"],
        parameters=JOBS_TOOL_SPEC["parameters"],
        handler=handle_jobs,
    )
