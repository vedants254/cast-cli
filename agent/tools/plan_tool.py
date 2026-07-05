from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from agent.core.session import Event
from agent.utils.terminal_display import format_plan_tool_output

from .types import ToolResult

_current_plans: dict[str, List[Dict[str, str]]] = {}

PLAN_DIR_NAME = ".cast"
PLAN_FILE_NAME = "plan.md"


def _safe_owner(owner: str) -> str:
    safe = "".join(ch if ch.isalnum() or ch in ("-", "_") else "-" for ch in owner)
    return safe or "main"


def get_plan_path(owner: str = "main") -> Path:
    if owner == "main":
        return Path(PLAN_DIR_NAME) / PLAN_FILE_NAME
    return Path(PLAN_DIR_NAME) / f"plan-{_safe_owner(owner)}.md"


def _write_plan_file(
    todos: list[dict[str, str]],
    status: str = "in_progress",
    task: str = "",
    owner: str = "main",
) -> None:
    plan_dir = Path(PLAN_DIR_NAME)
    plan_dir.mkdir(exist_ok=True)

    lines = [
        "---",
        f"status: {status}",
        f"owner: {owner}",
        f"created: {datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}",
    ]
    if task:
        lines.append(f'task: "{task}"')
    lines.append("---")
    lines.append("")

    for t in todos:
        s = t.get("status", "pending")
        if s == "completed":
            lines.append(f"- [x] {t['content']}")
        elif s == "in_progress":
            lines.append(f"- [~] {t['content']}")
        else:
            lines.append(f"- [ ] {t['content']}")

    get_plan_path(owner).write_text("\n".join(lines) + "\n")


def _read_plan_file(owner: str = "main") -> tuple[dict[str, str], list[dict[str, str]]]:
    """Read .cast/plan.md and return (frontmatter, todos)."""
    plan_path = get_plan_path(owner)
    if not plan_path.exists():
        return {}, []

    text = plan_path.read_text()
    frontmatter: dict[str, str] = {}
    todos: list[dict[str, str]] = []

    in_frontmatter = False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped == "---":
            in_frontmatter = not in_frontmatter
            continue
        if in_frontmatter:
            if ": " in stripped:
                key, val = stripped.split(": ", 1)
                frontmatter[key.strip()] = val.strip().strip('"')
            continue
        if stripped.startswith("- [x] "):
            todos.append({"content": stripped[6:], "status": "completed", "id": str(len(todos) + 1)})
        elif stripped.startswith("- [~] "):
            todos.append({"content": stripped[6:], "status": "in_progress", "id": str(len(todos) + 1)})
        elif stripped.startswith("- [ ] "):
            todos.append({"content": stripped[6:], "status": "pending", "id": str(len(todos) + 1)})

    return frontmatter, todos


class PlanTool:
    def __init__(self, session: Any = None):
        self.session = session

    async def execute(self, params: Dict[str, Any]) -> ToolResult:
        global _current_plans

        todos = params.get("todos", [])
        needs_approval = params.get("needs_approval", False)
        owner = getattr(self.session, "_active_plan_owner", "main") if self.session else "main"

        for todo in todos:
            if not isinstance(todo, dict):
                return {
                    "formatted": (
                        "Error: Each todo must be an object. "
                        "Re call the tool with correct format (mandatory)."
                    ),
                    "isError": True,
                }

            required_fields = ["id", "content", "status"]
            for field in required_fields:
                if field not in todo:
                    return {
                        "formatted": (
                            f"Error: Todo missing required field '{field}'. "
                            "Re call the tool with correct format (mandatory)."
                        ),
                        "isError": True,
                    }

            valid_statuses = ["pending", "in_progress", "completed"]
            if todo["status"] not in valid_statuses:
                return {
                    "formatted": (
                        f"Error: Invalid status '{todo['status']}'. "
                        f"Must be one of: {', '.join(valid_statuses)}. "
                        "Re call the tool with correct format (mandatory)."
                    ),
                    "isError": True,
                }

        _current_plans[owner] = todos

        file_status = "pending_approval" if needs_approval else "in_progress"
        task_desc = params.get("task", "")
        _write_plan_file(todos, status=file_status, task=task_desc, owner=owner)

        if self.session:
            await self.session.send_event(
                Event(
                    event_type="plan_update",
                    data={"plan": todos, "owner": owner},
                )
            )

            if needs_approval:
                await self.session.send_event(
                    Event(
                        event_type="plan_approval_required",
                        data={"plan": todos, "task": task_desc, "owner": owner},
                    )
                )

        formatted_output = format_plan_tool_output(todos)

        if needs_approval:
            formatted_output += "\n\nWaiting for user approval..."

        return {
            "formatted": formatted_output,
            "totalResults": len(todos),
            "isError": False,
            "needs_approval": needs_approval,
        }


def get_current_plan(owner: str = "main") -> List[Dict[str, str]]:
    global _current_plans
    if owner not in _current_plans:
        _, todos = _read_plan_file(owner)
        _current_plans[owner] = todos
    return _current_plans[owner]


def get_plan_status(owner: str = "main") -> str:
    frontmatter, _ = _read_plan_file(owner)
    return frontmatter.get("status", "none")


def update_plan_status(status: str, owner: str = "main") -> None:
    frontmatter, todos = _read_plan_file(owner)
    task = frontmatter.get("task", "")
    _write_plan_file(todos, status=status, task=task, owner=owner)


PLAN_TOOL_SPEC: dict[str, Any] = {
    "name": "plan_tool",
    "description": (
        "Track progress on multi-step tasks with a todo list (pending/in_progress/completed).\n\n"
        "Use for tasks with 3+ steps. Each call replaces the entire plan (send full list).\n\n"
        "Rules: exactly ONE task in_progress at a time. Mark completed immediately after finishing. "
        "Only mark completed when the task fully succeeded — keep in_progress if there are errors. "
        "Update frequently so the user sees progress.\n\n"
        "Set needs_approval: true on the FIRST plan creation to pause for user approval before execution."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "todos": {
                "type": "array",
                "description": "List of todo items",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {
                            "type": "string",
                            "description": "Unique identifier for the todo",
                        },
                        "content": {
                            "type": "string",
                            "description": "Description of the todo task",
                        },
                        "status": {
                            "type": "string",
                            "enum": ["pending", "in_progress", "completed"],
                            "description": "Current status of the todo",
                        },
                    },
                    "required": ["id", "content", "status"],
                },
            },
            "needs_approval": {
                "type": "boolean",
                "description": "Set true on initial plan creation to pause for user approval before execution.",
                "default": False,
            },
            "task": {
                "type": "string",
                "description": "Short description of the overall task this plan is for.",
                "default": "",
            },
        },
        "required": ["todos"],
    },
}


async def plan_tool_handler(
    arguments: Dict[str, Any], session: Any = None
) -> tuple[str, bool]:
    tool = PlanTool(session=session)
    result = await tool.execute(arguments)
    return result["formatted"], not result.get("isError", False)
