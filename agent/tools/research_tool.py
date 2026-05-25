"""Research sub-agent tool — thin shim that delegates to agent/agents/research_agent.py.

Keeps RESEARCH_TOOL_SPEC and research_handler exports for backward compatibility
with any code that imports them directly.
"""

from typing import Any

from agent.agents.protocols import TaskPacket
from agent.agents.research_agent import RESEARCH_TOOL_NAMES, ResearchAgent
from agent.agents.base import SubAgentConfig
from agent.agents.prompts.research import RESEARCH_SYSTEM_PROMPT

RESEARCH_TOOL_SPEC: dict[str, Any] = {
    "name": "research",
    "description": ResearchAgent.TOOL_DESCRIPTION,
    "parameters": ResearchAgent.TOOL_PARAMETERS,
}


async def research_handler(
    arguments: dict[str, Any], session=None, **_kw
) -> tuple[str, bool]:
    """Execute a research sub-agent — delegates to ResearchAgent."""
    task = arguments.get("task", "")
    if not task:
        return "No research task provided.", False
    if not session:
        return "No session available for research agent.", False

    config = SubAgentConfig(
        name="research",
        tool_whitelist=RESEARCH_TOOL_NAMES,
        system_prompt=RESEARCH_SYSTEM_PROMPT,
    )
    agent = ResearchAgent(config)
    packet = TaskPacket(
        from_agent="orchestrator",
        to_agent="research",
        task=task,
        context=arguments.get("context", ""),
    )
    report = await agent.run(packet, session)
    return report.summary, report.success
