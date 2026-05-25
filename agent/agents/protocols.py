"""Bridge-inspired communication protocol for sub-agents."""

import uuid
from dataclasses import dataclass, field
from typing import Any


@dataclass
class TaskPacket:
    """Structured task from orchestrator to sub-agent.

    Mirrors Bridge CLI task format: FROM/TO/TYPE/TASK/ASK/CONSTRAINTS.
    """

    task_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    from_agent: str = "orchestrator"
    to_agent: str = ""
    task_type: str = "general"
    task: str = ""
    context: str = ""
    constraints: dict[str, Any] = field(default_factory=dict)


@dataclass
class AgentReport:
    """Structured report from sub-agent back to orchestrator.

    Mirrors Bridge CLI BRIDGE_REPORT format.
    """

    task_id: str = ""
    from_agent: str = ""
    success: bool = False
    summary: str = ""
    artifacts: dict[str, Any] = field(default_factory=dict)
    metrics: dict[str, Any] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)
