"""Base sub-agent class — generalized from agent/tools/research_tool.py."""

import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, ClassVar

from agent.agents.protocols import AgentReport, TaskPacket
from agent.backends.router import get_backend
from agent.core.doom_loop import check_for_doom_loop
from agent.core.session import Event, OpType, Session
from agent.llm.types import Message

logger = logging.getLogger(__name__)

_RULES_PATH = Path(__file__).parent.parent / "prompts" / "agent_rules.md"
_AGENT_RULES = _RULES_PATH.read_text() if _RULES_PATH.exists() else ""


@dataclass
class SubAgentConfig:
    name: str
    tool_whitelist: set[str]
    system_prompt: str
    context_warn: int = 170_000
    context_max: int = 190_000
    max_iterations: int = 60
    output_truncate_len: int = 8000


class _SubAgentSessionProxy:
    """Lightweight proxy that overrides model and stream for sub-agent LLM calls.

    The backend's call_llm reads session.config.model_name and session.stream.
    Sub-agents need non-streaming and may use a different model.
    """

    def __init__(self, session: Session, model_override: str | None = None):
        self._session = session
        self._model_override = model_override
        self.stream = False

    @property
    def config(self):
        if not self._model_override:
            return self._session.config
        cfg = self._session.config.model_copy()
        cfg.model_name = self._model_override
        return cfg

    @property
    def hf_token(self):
        return self._session.hf_token

    @property
    def is_cancelled(self):
        return self._session.is_cancelled

    async def send_event(self, event: Event) -> None:
        await self._session.send_event(event)


class BaseSubAgent:
    """Generalized sub-agent loop extracted from research_tool.py.

    Each sub-agent runs an independent LLM loop with its own message list,
    tool whitelist, and context budget. Uses get_backend() from the router
    so Claude Code SDK and OpenRouter both work.
    """

    TOOL_DESCRIPTION: ClassVar[str] = ""
    TOOL_PARAMETERS: ClassVar[dict[str, Any]] = {}

    def __init__(self, config: SubAgentConfig):
        self.config = config

    def _get_model(self, session: Session) -> str | None:
        agent_settings = session.config.sub_agents.get(self.config.name)
        if agent_settings and agent_settings.model_override:
            return agent_settings.model_override
        return None

    def _filter_tool_specs(self, all_specs: list[dict]) -> list[dict]:
        return [
            spec
            for spec in all_specs
            if spec["function"]["name"] in self.config.tool_whitelist
        ]

    async def _log(self, session: Session, text: str) -> None:
        try:
            await session.send_event(
                Event(
                    event_type="tool_log",
                    data={"tool": self.config.name, "log": text},
                )
            )
        except Exception:
            pass

    async def run(
        self, task_packet: TaskPacket, session: Session
    ) -> AgentReport:
        return await self._run_with_review(task_packet, session)

    async def _run_with_review(
        self, task_packet: TaskPacket, session: Session
    ) -> AgentReport:
        try:
            from agent.skills.registry import format_available_skills
            skills_block = format_available_skills(getattr(session, "user_id", "dev"))
        except Exception:
            skills_block = ""
        prompt_parts = [part for part in (_AGENT_RULES, skills_block, self.config.system_prompt) if part]
        system_prompt = "\n\n".join(prompt_parts)
        messages: list[Message] = [
            Message(role="system", content=system_prompt),
        ]

        user_content = f"Task: {task_packet.task}"
        if task_packet.context:
            user_content = f"Context: {task_packet.context}\n\n{user_content}"
        messages.append(Message(role="user", content=user_content))

        tool_specs = self._filter_tool_specs(
            session.tool_router.get_tool_specs_for_llm()
        )

        model_override = self._get_model(session)

        await self._log(session, f"Starting {self.config.name} sub-agent...")

        summary, success = await self._execute_loop(
            messages, tool_specs, session, model_override
        )

        if session.config.yolo_mode:
            return AgentReport(
                task_id=task_packet.task_id,
                from_agent=self.config.name,
                success=success,
                summary=summary,
                metrics={"model_override": model_override},
            )

        truncated = summary[:2000] if len(summary) > 2000 else summary
        await session.send_event(Event(
            event_type="subagent_review_required",
            data={
                "agent": self.config.name,
                "task": task_packet.task,
                "result": truncated,
            },
        ))

        review = await session.wait_for_submission(OpType.SUBAGENT_REVIEW)

        if review.get("approved") or review.get("timed_out"):
            return AgentReport(
                task_id=task_packet.task_id,
                from_agent=self.config.name,
                success=success,
                summary=summary,
                metrics={"model_override": model_override},
            )

        modifications = review.get("modifications", "")
        logger.info(
            "%s sub-agent revision requested: %s",
            self.config.name,
            modifications[:200],
        )

        modified_packet = TaskPacket(
            task_id=task_packet.task_id,
            from_agent=task_packet.from_agent,
            to_agent=task_packet.to_agent,
            task_type=task_packet.task_type,
            task=f"{task_packet.task}\n\nUser feedback: {modifications}",
            context=task_packet.context,
            constraints=task_packet.constraints,
        )
        return await self._run_with_review(modified_packet, session)

    async def _execute_loop(
        self,
        messages: list[Message],
        tool_specs: list[dict],
        session: Session,
        model_override: str | None = None,
    ) -> tuple[str, bool]:
        proxy = _SubAgentSessionProxy(session, model_override)
        model_name = model_override or session.config.model_name
        call_llm = get_backend(model_name)

        tool_uses = 0
        total_tokens = 0
        warned_context = False

        for _iteration in range(self.config.max_iterations):
            doom_prompt = check_for_doom_loop(messages)
            if doom_prompt:
                logger.warning(
                    "%s sub-agent doom loop at iteration %d",
                    self.config.name,
                    _iteration,
                )
                await self._log(session, "Doom loop detected — injecting corrective prompt")
                messages.append(Message(role="user", content=doom_prompt))

            if total_tokens >= self.config.context_max:
                logger.warning(
                    "%s sub-agent hit context max (%d tokens) — forcing summary",
                    self.config.name,
                    total_tokens,
                )
                await self._log(
                    session,
                    f"Context limit reached ({total_tokens} tokens) — forcing wrap-up",
                )
                messages.append(
                    Message(
                        role="user",
                        content=(
                            "[SYSTEM: CONTEXT LIMIT REACHED] You have used all available context. "
                            "Summarize your findings NOW. Do NOT call any more tools."
                        ),
                    )
                )
                try:
                    result = await call_llm(proxy, messages, [])
                    content = result.content or ""
                    return (
                        content or f"{self.config.name} context exhausted — no summary produced.",
                        bool(content),
                    )
                except Exception:
                    return f"{self.config.name} context exhausted and summary call failed.", False

            if not warned_context and total_tokens >= self.config.context_warn:
                warned_context = True
                await self._log(session, f"Context at {total_tokens} tokens — nudging to wrap up")
                messages.append(
                    Message(
                        role="user",
                        content=(
                            "[SYSTEM: You have used 75% of your context budget. "
                            "Start wrapping up: finish any critical lookups, then "
                            "produce your final summary within the next 1-2 iterations.]"
                        ),
                    )
                )

            try:
                result = await call_llm(
                    proxy, messages, tool_specs if tool_specs else []
                )
            except Exception as e:
                logger.error("%s sub-agent LLM error: %s", self.config.name, e)
                return f"{self.config.name} agent LLM error: {e}", False

            if result.token_count:
                total_tokens = result.token_count
                await self._log(session, f"tokens:{total_tokens}")

            if not result.tool_calls_acc:
                await self._log(session, f"{self.config.name} complete.")
                content = result.content or f"{self.config.name} completed but no summary generated."
                return content, True

            tool_calls = [
                {
                    "id": tc["id"],
                    "type": "function",
                    "function": {
                        "name": tc["function"]["name"],
                        "arguments": tc["function"]["arguments"],
                    },
                }
                for tc in result.tool_calls_acc.values()
            ]
            messages.append(
                Message(
                    role="assistant",
                    content=result.content,
                    tool_calls=tool_calls,
                )
            )

            for tc in tool_calls:
                try:
                    tool_args = json.loads(tc["function"]["arguments"])
                except (json.JSONDecodeError, TypeError):
                    messages.append(
                        Message(
                            role="tool",
                            content="Invalid tool arguments.",
                            tool_call_id=tc["id"],
                            name=tc["function"]["name"],
                        )
                    )
                    continue

                tool_name = tc["function"]["name"]
                if tool_name not in self.config.tool_whitelist:
                    messages.append(
                        Message(
                            role="tool",
                            content=f"Tool '{tool_name}' not available for {self.config.name}.",
                            tool_call_id=tc["id"],
                            name=tool_name,
                        )
                    )
                    continue

                try:
                    args_str = json.dumps(tool_args)[:80]
                    await self._log(session, f"▸ {tool_name}  {args_str}")

                    previous_owner = getattr(session, "_active_plan_owner", "main")
                    session._active_plan_owner = self.config.name
                    try:
                        output, _success = await session.tool_router.call_tool(
                            tool_name, tool_args, session=session
                        )
                    finally:
                        session._active_plan_owner = previous_owner
                    tool_uses += 1
                    await self._log(session, f"tools:{tool_uses}")
                    if len(output) > self.config.output_truncate_len:
                        half = self.config.output_truncate_len // 2
                        tail = self.config.output_truncate_len - half
                        output = output[:half] + "\n...(truncated)...\n" + output[-tail:]
                except Exception as e:
                    output = f"Tool error: {e}"

                messages.append(
                    Message(
                        role="tool",
                        content=output,
                        tool_call_id=tc["id"],
                        name=tool_name,
                    )
                )

                if tool_name == "plan_tool" and tool_args.get("needs_approval"):
                    from agent.tools.plan_tool import update_plan_status

                    review = await session.wait_for_submission(OpType.PLAN_APPROVAL)
                    if review.get("approved"):
                        update_plan_status("approved", owner=self.config.name)
                        await self._log(session, "Plan approved.")
                    else:
                        modifications = review.get("modifications", "")
                        update_plan_status("revising", owner=self.config.name)
                        messages.append(
                            Message(
                                role="user",
                                content=(
                                    f"Revise the plan with these changes: {modifications}\n"
                                    "Call plan_tool again with needs_approval: true."
                                ),
                            )
                        )
                        await self._log(session, "Plan revision requested.")

        await self._log(session, "Iteration limit reached — extracting summary")
        messages.append(
            Message(
                role="user",
                content=(
                    f"[SYSTEM: ITERATION LIMIT] You have reached the maximum number of "
                    f"{self.config.name} iterations. Summarize ALL findings so far. "
                    f"Do NOT call any more tools."
                ),
            )
        )
        try:
            result = await call_llm(proxy, messages, [])
            content = result.content or ""
            if content:
                return content, True
        except Exception as e:
            logger.error("%s summary call failed: %s", self.config.name, e)

        return (
            f"{self.config.name} agent hit iteration limit ({self.config.max_iterations}). "
            "Partial findings may be incomplete — try a more focused task.",
            False,
        )
