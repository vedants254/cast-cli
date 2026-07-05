"""HF ecosystem research sub-agent — refactored from research_tool.py."""

from typing import Any, ClassVar

from agent.agents.base import BaseSubAgent, SubAgentConfig
from agent.agents.prompts.research import RESEARCH_SYSTEM_PROMPT
from agent.agents.registry import SubAgentRegistry

RESEARCH_TOOL_NAMES = {
    "read",
    "bash",
    "explore_hf_docs",
    "fetch_hf_docs",
    "find_hf_api",
    "hf_papers",
    "github_find_examples",
    "github_list_repos",
    "github_read_file",
    "hf_inspect_dataset",
    "hf_repo_files",
    "read_skill",
}


class ResearchAgent(BaseSubAgent):
    TOOL_DESCRIPTION: ClassVar[str] = (
        "Spawn a research sub-agent to explore HF documentation, papers, "
        "datasets, model repos, and GitHub examples. The sub-agent runs in "
        "its own context with read-only tools and returns a summary of findings."
    )
    TOOL_PARAMETERS: ClassVar[dict[str, Any]] = {
        "type": "object",
        "properties": {
            "task": {
                "type": "string",
                "description": (
                    "The research task to perform. Be specific about what "
                    "information you need."
                ),
            },
            "context": {
                "type": "string",
                "description": (
                    "Optional context from the conversation to help the "
                    "research agent understand the broader goal."
                ),
            },
        },
        "required": ["task"],
    }


SubAgentRegistry.register(
    "research",
    ResearchAgent,
    SubAgentConfig(
        name="research",
        tool_whitelist=RESEARCH_TOOL_NAMES,
        system_prompt=RESEARCH_SYSTEM_PROMPT,
    ),
)
