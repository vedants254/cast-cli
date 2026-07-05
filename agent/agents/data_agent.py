"""Data sub-agent — dataset discovery, validation, and preparation."""

from typing import Any, ClassVar

from agent.agents.base import BaseSubAgent, SubAgentConfig
from agent.agents.prompts.data import DATA_SYSTEM_PROMPT
from agent.agents.registry import SubAgentRegistry

DATA_TOOL_NAMES = {
    "hf_inspect_dataset",
    "hf_repo_files",
    "explore_hf_docs",
    "fetch_hf_docs",
    "github_find_examples",
    "github_read_file",
    "hf_papers",
    "web_search_exa",
    "crawling",
    "plan_tool",
    "read_skill",
}


class DataAgent(BaseSubAgent):
    TOOL_DESCRIPTION: ClassVar[str] = (
        "Spawn a data sub-agent to discover, preview, validate, and audit "
        "datasets. Checks format compatibility with training methods (SFT, DPO, "
        "GRPO) and returns a detailed data assessment."
    )
    TOOL_PARAMETERS: ClassVar[dict[str, Any]] = {
        "type": "object",
        "properties": {
            "task": {
                "type": "string",
                "description": (
                    "The data task to perform. Specify the training method "
                    "(SFT/DPO/GRPO), domain, and any dataset preferences."
                ),
            },
            "context": {
                "type": "string",
                "description": (
                    "Optional context from the conversation — include any "
                    "model choice, task description, or dataset constraints."
                ),
            },
        },
        "required": ["task"],
    }


SubAgentRegistry.register(
    "data_agent",
    DataAgent,
    SubAgentConfig(
        name="data_agent",
        tool_whitelist=DATA_TOOL_NAMES,
        system_prompt=DATA_SYSTEM_PROMPT,
    ),
)
