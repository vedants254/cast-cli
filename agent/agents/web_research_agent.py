"""Web research sub-agent — uses Exa MCP for general web search."""

from typing import Any, ClassVar

from agent.agents.base import BaseSubAgent, SubAgentConfig
from agent.agents.prompts.web_research import WEB_RESEARCH_SYSTEM_PROMPT
from agent.agents.registry import SubAgentRegistry

WEB_RESEARCH_TOOL_NAMES = {
    "web_search_exa",
    "crawling",
    "explore_hf_docs",
    "fetch_hf_docs",
    "github_find_examples",
    "github_read_file",
    "plan_tool",
    "read_skill",
}


class WebResearchAgent(BaseSubAgent):
    TOOL_DESCRIPTION: ClassVar[str] = (
        "Spawn a web research sub-agent to search blogs, Reddit, Stack Overflow, "
        "library docs, and articles via Exa. Returns a synthesis of web findings "
        "with source URLs."
    )
    TOOL_PARAMETERS: ClassVar[dict[str, Any]] = {
        "type": "object",
        "properties": {
            "task": {
                "type": "string",
                "description": (
                    "The web research task to perform. Be specific about what "
                    "information you need from the web."
                ),
            },
            "context": {
                "type": "string",
                "description": (
                    "Optional context from the conversation to help the "
                    "web research agent understand what to search for."
                ),
            },
        },
        "required": ["task"],
    }


SubAgentRegistry.register(
    "web_research",
    WebResearchAgent,
    SubAgentConfig(
        name="web_research",
        tool_whitelist=WEB_RESEARCH_TOOL_NAMES,
        system_prompt=WEB_RESEARCH_SYSTEM_PROMPT,
    ),
)
