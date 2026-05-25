"""Sub-agent registry — maps agent names to classes and creates ToolSpecs."""

import logging
import uuid
from typing import Any

from agent.agents.base import BaseSubAgent, SubAgentConfig
from agent.agents.protocols import AgentReport, TaskPacket

logger = logging.getLogger(__name__)


class SubAgentRegistry:
    _agents: dict[str, tuple[type[BaseSubAgent], SubAgentConfig]] = {}

    @classmethod
    def register(
        cls, name: str, agent_cls: type[BaseSubAgent], config: SubAgentConfig
    ) -> None:
        cls._agents[name] = (agent_cls, config)
        logger.info("Registered sub-agent: %s", name)

    @classmethod
    def get_tool_specs(cls) -> list:
        from agent.core.tools import ToolSpec

        specs = []
        for name, (agent_cls, config) in cls._agents.items():
            specs.append(
                ToolSpec(
                    name=name,
                    description=agent_cls.TOOL_DESCRIPTION,
                    parameters=agent_cls.TOOL_PARAMETERS,
                    handler=cls._make_handler(name),
                )
            )
        return specs

    @classmethod
    def _make_handler(cls, name: str):
        async def handler(
            arguments: dict[str, Any], session=None, **_kw
        ) -> tuple[str, bool]:
            if not session:
                return f"No session available for {name} agent.", False

            agent_cls, config = cls._agents[name]

            agent_settings = session.config.sub_agents.get(name)
            if agent_settings and not agent_settings.enabled:
                return f"{name} agent is disabled in configuration.", False

            agent = agent_cls(config)
            task_packet = TaskPacket(
                task_id=str(uuid.uuid4()),
                from_agent="orchestrator",
                to_agent=name,
                task_type=arguments.get("task_type", "general"),
                task=arguments.get("task", ""),
                context=arguments.get("context", ""),
                constraints=arguments.get("constraints", {}),
            )

            if not task_packet.task:
                return f"No task provided for {name} agent.", False

            report: AgentReport = await agent.run(task_packet, session)
            return report.summary, report.success

        return handler
