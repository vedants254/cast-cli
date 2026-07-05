"""Tool for loading user-uploaded markdown skills."""

from __future__ import annotations

from typing import Any

from agent.skills.registry import read_skill

READ_SKILL_TOOL_SPEC: dict[str, Any] = {
    "name": "read_skill",
    "description": (
        "Load the full markdown body for an enabled user skill by name. Use this "
        "before applying a skill listed in the system prompt."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "Exact skill name from the Available skills list.",
            },
        },
        "required": ["name"],
    },
}


async def read_skill_handler(
    args: dict[str, Any], session: Any = None
) -> tuple[str, bool]:
    name = str(args.get("name", "")).strip()
    if not name:
        return "Missing required skill name.", False
    user_id = getattr(session, "user_id", "dev") if session else "dev"
    skill = read_skill(name, user_id=user_id)
    if not skill:
        return f"Skill not found or disabled: {name}", False
    return f"# {skill.name}\n\n{skill.body}", True
