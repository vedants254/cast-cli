"""Session manager for handling multiple concurrent agent sessions."""

import asyncio
import os
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import structlog

from agent.config import load_config
from agent.core.agent_loop import process_submission
from agent.core.session import Event, OpType, Session
from agent.core.tools import ToolRouter

try:
    from app.db import get_db
    from app.models_db import SessionRecord
    from app.secret_store import get_user_secret_values
    _DB_AVAILABLE = True
except ImportError:
    _DB_AVAILABLE = False

# Get project root (parent of backend directory)
PROJECT_ROOT = Path(__file__).parent.parent
DEFAULT_CONFIG_PATH = str(PROJECT_ROOT / "configs" / "main_agent_config.json")


# These dataclasses match agent/main.py structure
@dataclass
class Operation:
    """Operation to be executed by the agent."""

    op_type: OpType
    data: Optional[dict[str, Any]] = None


@dataclass
class Submission:
    """Submission to the agent loop."""

    id: str
    operation: Operation


logger = structlog.get_logger(__name__)


async def _persist_session(session_id: str, user_id: str, model: str) -> None:
    if not _DB_AVAILABLE:
        return
    try:
        async with get_db() as db:
            record = SessionRecord(id=session_id, user_id=user_id, model=model, title="")
            db.add(record)
            await db.commit()
    except Exception as e:
        logger.warning("Failed to persist session %s to DB: %s", session_id, e)


async def _deactivate_session(session_id: str) -> None:
    if not _DB_AVAILABLE:
        return
    try:
        async with get_db() as db:
            record = await db.get(SessionRecord, session_id)
            if record:
                record.is_active = False
                db.add(record)
                await db.commit()
    except Exception as e:
        logger.warning("Failed to deactivate session %s in DB: %s", session_id, e)


class EventBroadcaster:
    """Reads from the agent's event queue and fans out to SSE subscribers.

    Events that arrive when no subscribers are listening are discarded.
    With SSE each turn is a separate request, so there is no reconnect
    scenario that would need buffered replay.

    If REDIS_URL env var is set, publishes events to Redis pub/sub on
    channel ``cast:events:{session_id}`` in addition to in-process queues.
    Falls back to asyncio-only if Redis is unavailable.
    """

    def __init__(self, event_queue: asyncio.Queue, session_id: str = ""):
        self._source = event_queue
        self._session_id = session_id
        self._subscribers: dict[int, asyncio.Queue] = {}
        self._counter = 0
        self._redis_client: Any = None
        redis_url = os.environ.get("REDIS_URL")
        if redis_url:
            try:
                import redis.asyncio as aioredis
                self._redis_client = aioredis.from_url(redis_url, decode_responses=True)
            except Exception as e:
                logger.warning("Redis unavailable, falling back to in-memory broadcast: %s", e)

    def subscribe(self) -> tuple[int, asyncio.Queue]:
        """Create a new subscriber. Returns (id, queue)."""
        self._counter += 1
        sub_id = self._counter
        q: asyncio.Queue = asyncio.Queue()
        self._subscribers[sub_id] = q
        return sub_id, q

    def unsubscribe(self, sub_id: int) -> None:
        self._subscribers.pop(sub_id, None)

    async def run(self) -> None:
        """Main loop — reads from source queue and broadcasts."""
        channel = f"cast:events:{self._session_id}" if self._session_id else None
        while True:
            try:
                event: Event = await self._source.get()
                msg = {"event_type": event.event_type, "data": event.data}
                for q in self._subscribers.values():
                    await q.put(msg)
                if self._redis_client and channel:
                    try:
                        import json as _json
                        await self._redis_client.publish(channel, _json.dumps(msg))
                    except Exception as e:
                        logger.warning("Redis publish failed: %s", e)
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"EventBroadcaster error: {e}")


@dataclass
class AgentSession:
    """Wrapper for an agent session with its associated resources."""

    session_id: str
    session: Session
    tool_router: ToolRouter
    submission_queue: asyncio.Queue
    user_id: str = "dev"  # Owner of this session
    hf_token: str | None = None  # User's HF OAuth token for tool execution
    task: asyncio.Task | None = None
    created_at: datetime = field(default_factory=datetime.utcnow)
    is_active: bool = True
    is_processing: bool = False  # True while a submission is being executed
    broadcaster: Any = None


class SessionCapacityError(Exception):
    """Raised when no more sessions can be created."""

    def __init__(self, message: str, error_type: str = "global") -> None:
        super().__init__(message)
        self.error_type = error_type  # "global" or "per_user"


# ── Capacity limits ─────────────────────────────────────────────────
# Conservative default for a small single-container deployment.
# Each session uses ~10-20 MB (context, tools, queues, task); 200 × 20 MB
# = 4 GB worst case, leaving plenty of headroom for the Python runtime
# and per-request overhead.
MAX_SESSIONS: int = 200
MAX_SESSIONS_PER_USER: int = 10


class SessionManager:
    """Manages multiple concurrent agent sessions."""

    def __init__(self, config_path: str | None = None) -> None:
        self.config = load_config(config_path or DEFAULT_CONFIG_PATH)
        self.sessions: dict[str, AgentSession] = {}
        self._lock = asyncio.Lock()

    def _count_user_sessions(self, user_id: str) -> int:
        """Count active sessions owned by a specific user."""
        return sum(
            1 for s in self.sessions.values() if s.user_id == user_id and s.is_active
        )

    async def create_session(
        self, user_id: str = "dev", hf_token: str | None = None
    ) -> str:
        """Create a new agent session and return its ID.

        Session() and ToolRouter() constructors may perform blocking I/O
        (for example HF user lookup), so they are executed in a thread pool
        to avoid freezing the async event loop.

        Args:
            user_id: The ID of the user who owns this session.

        Raises:
            SessionCapacityError: If the server or user has reached the
                maximum number of concurrent sessions.
        """
        # ── Capacity checks ──────────────────────────────────────────
        async with self._lock:
            active_count = self.active_session_count
            if active_count >= MAX_SESSIONS:
                raise SessionCapacityError(
                    f"Server is at capacity ({active_count}/{MAX_SESSIONS} sessions). "
                    "Please try again later.",
                    error_type="global",
                )
            if user_id != "dev":
                user_count = self._count_user_sessions(user_id)
                if user_count >= MAX_SESSIONS_PER_USER:
                    raise SessionCapacityError(
                        f"You have reached the maximum of {MAX_SESSIONS_PER_USER} "
                        "concurrent sessions. Please close an existing session first.",
                        error_type="per_user",
                    )

        session_id = str(uuid.uuid4())

        # Create queues for this session
        submission_queue: asyncio.Queue = asyncio.Queue()
        event_queue: asyncio.Queue = asyncio.Queue()
        env_overrides: dict[str, str] = {}
        if _DB_AVAILABLE:
            try:
                env_overrides = await get_user_secret_values(user_id)
            except Exception as e:
                logger.warning("Failed to load user secrets for session: %s", e)

        # Run blocking constructors in a thread to keep the event loop responsive.
        # Without this, session/tool initialization can block HTTP/SSE handling.
        import time as _time

        def _create_session_sync():
            t0 = _time.monotonic()
            tool_router = ToolRouter(
                self.config.mcpServers,
                hf_token=hf_token,
                compute_backend=getattr(self.config, "compute_backend", "modal"),
            )
            session = Session(
                event_queue,
                config=self.config,
                tool_router=tool_router,
                hf_token=hf_token,
                user_id=user_id,
                env_overrides=env_overrides,
            )
            elapsed = _time.monotonic() - t0
            logger.info(
                "session.initialized",
                session_id=session_id,
                elapsed_s=round(elapsed, 2),
                model=self.config.model_name,
                tool_count=len(tool_router.get_tool_specs_for_llm()),
            )
            return tool_router, session

        tool_router, session = await asyncio.to_thread(_create_session_sync)

        agent_session = AgentSession(
            session_id=session_id,
            session=session,
            tool_router=tool_router,
            submission_queue=submission_queue,
            user_id=user_id,
            hf_token=hf_token,
        )

        async with self._lock:
            self.sessions[session_id] = agent_session

        task = asyncio.create_task(
            self._run_session(session_id, submission_queue, event_queue, tool_router)
        )
        agent_session.task = task

        asyncio.create_task(_persist_session(session_id, user_id, self.config.model_name))
        logger.info("session.created", session_id=session_id, user=user_id, active_sessions=self.active_session_count)
        return session_id

    @staticmethod
    async def _cleanup_sandbox(session: Session) -> None:
        """Delete the sandbox Space if one was created for this session."""
        sandbox = getattr(session, "sandbox", None)
        if sandbox and getattr(sandbox, "_owns_space", False):
            try:
                logger.info(f"Deleting sandbox {sandbox.space_id}...")
                await asyncio.to_thread(sandbox.delete)
            except Exception as e:
                logger.warning(f"Failed to delete sandbox {sandbox.space_id}: {e}")

    async def _run_session(
        self,
        session_id: str,
        submission_queue: asyncio.Queue,
        event_queue: asyncio.Queue,
        tool_router: ToolRouter,
    ) -> None:
        """Run the agent loop for a session and broadcast events via EventBroadcaster."""
        agent_session = self.sessions.get(session_id)
        if not agent_session:
            logger.error(f"Session {session_id} not found")
            return

        session = agent_session.session

        # Start event broadcaster task
        broadcaster = EventBroadcaster(event_queue, session_id=session_id)
        agent_session.broadcaster = broadcaster
        broadcast_task = asyncio.create_task(broadcaster.run())

        try:
            async with tool_router:
                # Send ready event
                await session.send_event(
                    Event(event_type="ready", data={"message": "Agent initialized"})
                )

                while session.is_running:
                    try:
                        submission = await asyncio.wait_for(
                            submission_queue.get(), timeout=1.0
                        )
                        agent_session.is_processing = True
                        op_type = (
                            submission.operation.op_type.value
                            if hasattr(submission.operation.op_type, "value")
                            else str(submission.operation.op_type)
                        )
                        logger.info(
                            "agent.submission_start",
                            session_id=session_id,
                            op_type=op_type,
                            submission_id=submission.id,
                        )
                        t0 = time.monotonic()
                        try:
                            should_continue = await process_submission(
                                session, submission
                            )
                        finally:
                            elapsed = time.monotonic() - t0
                            agent_session.is_processing = False
                            logger.info(
                                "agent.submission_done",
                                session_id=session_id,
                                op_type=op_type,
                                elapsed_s=round(elapsed, 2),
                                context_items=len(session.context_manager.items),
                            )
                        if not should_continue:
                            break
                    except asyncio.TimeoutError:
                        continue
                    except asyncio.CancelledError:
                        logger.info("session.cancelled", session_id=session_id)
                        break
                    except Exception as e:
                        logger.error("session.error", session_id=session_id, error=str(e), exc_info=True)
                        await session.send_event(
                            Event(event_type="error", data={"error": str(e)})
                        )

        finally:
            broadcast_task.cancel()
            try:
                await broadcast_task
            except asyncio.CancelledError:
                pass

            await self._cleanup_sandbox(session)

            async with self._lock:
                if session_id in self.sessions:
                    self.sessions[session_id].is_active = False

            logger.info("session.ended", session_id=session_id)

    async def submit(self, session_id: str, operation: Operation) -> bool:
        """Submit an operation to a session."""
        async with self._lock:
            agent_session = self.sessions.get(session_id)

        if not agent_session or not agent_session.is_active:
            logger.warning(f"Session {session_id} not found or inactive")
            return False

        submission = Submission(id=f"sub_{uuid.uuid4().hex[:8]}", operation=operation)
        await agent_session.submission_queue.put(submission)
        return True

    async def submit_user_input(self, session_id: str, text: str) -> bool:
        """Submit user input to a session."""
        operation = Operation(op_type=OpType.USER_INPUT, data={"text": text})
        return await self.submit(session_id, operation)

    async def submit_approval(
        self, session_id: str, approvals: list[dict[str, Any]]
    ) -> bool:
        """Submit tool approvals to a session."""
        operation = Operation(
            op_type=OpType.EXEC_APPROVAL, data={"approvals": approvals}
        )
        return await self.submit(session_id, operation)

    async def interrupt(self, session_id: str) -> bool:
        """Interrupt a session by signalling cancellation directly (bypasses queue)."""
        agent_session = self.sessions.get(session_id)
        if not agent_session or not agent_session.is_active:
            return False
        agent_session.session.cancel()
        return True

    async def kill(self, session_id: str) -> bool:
        """Hard kill — cancel agent task, close connections, remove session."""
        async with self._lock:
            agent_session = self.sessions.get(session_id)
        if not agent_session:
            return False

        agent_session.session.kill()
        logger.info("session.killed", session_id=session_id)

        await self._cleanup_sandbox(agent_session.session)

        if agent_session.task and not agent_session.task.done():
            agent_session.task.cancel()
            try:
                await asyncio.wait_for(agent_session.task, timeout=3.0)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                pass

        async with self._lock:
            self.sessions.pop(session_id, None)

        asyncio.create_task(_deactivate_session(session_id))
        return True

    async def submit_plan_approval(
        self, session_id: str, approved: bool, modifications: str | None = None
    ) -> bool:
        """Submit plan approval or modification request."""
        agent_session = self.sessions.get(session_id)
        if not agent_session or not agent_session.is_active:
            return False
        agent_session.session.submit_review({
            "approved": approved,
            "modifications": modifications,
        })
        return True

    async def submit_subagent_review(
        self, session_id: str, approved: bool, modifications: str | None = None
    ) -> bool:
        """Submit sub-agent review approval or modification request."""
        agent_session = self.sessions.get(session_id)
        if not agent_session or not agent_session.is_active:
            return False
        agent_session.session.submit_review({
            "approved": approved,
            "modifications": modifications,
        })
        return True

    async def undo(self, session_id: str) -> bool:
        """Undo last turn in a session."""
        operation = Operation(op_type=OpType.UNDO)
        return await self.submit(session_id, operation)

    async def truncate(self, session_id: str, user_message_index: int) -> bool:
        """Truncate conversation to before a specific user message (direct, no queue)."""
        async with self._lock:
            agent_session = self.sessions.get(session_id)
        if not agent_session or not agent_session.is_active:
            return False
        return agent_session.session.context_manager.truncate_to_user_message(
            user_message_index
        )

    async def compact(self, session_id: str) -> bool:
        """Compact context in a session."""
        operation = Operation(op_type=OpType.COMPACT)
        return await self.submit(session_id, operation)

    async def shutdown_session(self, session_id: str) -> bool:
        """Shutdown a specific session."""
        operation = Operation(op_type=OpType.SHUTDOWN)
        success = await self.submit(session_id, operation)

        if success:
            async with self._lock:
                agent_session = self.sessions.get(session_id)
                if agent_session and agent_session.task:
                    # Wait for task to complete
                    try:
                        await asyncio.wait_for(agent_session.task, timeout=5.0)
                    except asyncio.TimeoutError:
                        agent_session.task.cancel()

        return success

    async def delete_session(self, session_id: str) -> bool:
        """Delete a session entirely."""
        async with self._lock:
            agent_session = self.sessions.pop(session_id, None)

        if not agent_session:
            return False

        # Clean up sandbox Space before cancelling the task
        await self._cleanup_sandbox(agent_session.session)

        # Cancel the task if running
        if agent_session.task and not agent_session.task.done():
            agent_session.task.cancel()
            try:
                await agent_session.task
            except asyncio.CancelledError:
                pass

        asyncio.create_task(_deactivate_session(session_id))
        return True

    def get_session_owner(self, session_id: str) -> str | None:
        """Get the user_id that owns a session, or None if session doesn't exist."""
        agent_session = self.sessions.get(session_id)
        if not agent_session:
            return None
        return agent_session.user_id

    def verify_session_access(self, session_id: str, user_id: str) -> bool:
        """Check if a user has access to a session.

        Returns True if:
        - The session exists AND the user owns it
        - The user_id is "dev" (dev mode bypass)
        """
        owner = self.get_session_owner(session_id)
        if owner is None:
            return False
        if user_id == "dev" or owner == "dev":
            return True
        return owner == user_id

    def get_session_info(self, session_id: str) -> dict[str, Any] | None:
        """Get information about a session."""
        agent_session = self.sessions.get(session_id)
        if not agent_session:
            return None

        # Extract pending approval tools if any
        pending_approval = None
        pa = agent_session.session.pending_approval
        if pa and pa.get("tool_calls"):
            pending_approval = []
            for tc in pa["tool_calls"]:
                import json

                try:
                    args = json.loads(tc.function.arguments)
                except (json.JSONDecodeError, AttributeError):
                    args = {}
                pending_approval.append(
                    {
                        "tool": tc.function.name,
                        "tool_call_id": tc.id,
                        "arguments": args,
                    }
                )

        return {
            "session_id": session_id,
            "created_at": agent_session.created_at.isoformat(),
            "is_active": agent_session.is_active,
            "is_processing": agent_session.is_processing,
            "message_count": len(agent_session.session.context_manager.items),
            "user_id": agent_session.user_id,
            "pending_approval": pending_approval,
        }

    def list_sessions(self, user_id: str | None = None) -> list[dict[str, Any]]:
        """List sessions, optionally filtered by user.

        Args:
            user_id: If provided, only return sessions owned by this user.
                     If "dev", return all sessions (dev mode).
        """
        results = []
        for sid in self.sessions:
            info = self.get_session_info(sid)
            if not info:
                continue
            if user_id and user_id != "dev" and info.get("user_id") != user_id:
                continue
            results.append(info)
        return results

    @property
    def active_session_count(self) -> int:
        """Get count of active sessions."""
        return sum(1 for s in self.sessions.values() if s.is_active)


# Global session manager instance
session_manager = SessionManager()
