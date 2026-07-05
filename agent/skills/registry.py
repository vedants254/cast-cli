"""Local skill registry used by prompts and the read_skill tool."""

from __future__ import annotations

import os
import sqlite3
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Skill:
    name: str
    description: str
    body: str


def _db_path() -> Path:
    return Path(os.environ.get("CAST_DB_PATH", "./cast.db"))


def list_enabled_skills(user_id: str = "dev") -> list[Skill]:
    path = _db_path()
    if not path.exists():
        return []

    try:
        with sqlite3.connect(path) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                """
                select name, description, body
                from skills
                where user_id = ? and enabled = 1
                order by name
                """,
                (user_id,),
            ).fetchall()
    except sqlite3.Error:
        return []

    return [
        Skill(
            name=str(row["name"]),
            description=str(row["description"] or ""),
            body=str(row["body"] or ""),
        )
        for row in rows
    ]


def format_available_skills(user_id: str = "dev") -> str:
    skills = list_enabled_skills(user_id)
    if not skills:
        return ""
    lines = [
        "## Available skills",
        "Use `read_skill` to load the full markdown for any relevant skill before applying it.",
    ]
    for skill in skills:
        desc = skill.description or "No description provided."
        lines.append(f"- `{skill.name}`: {desc}")
    return "\n".join(lines)


def read_skill(name: str, user_id: str = "dev") -> Skill | None:
    wanted = name.strip().lower()
    for skill in list_enabled_skills(user_id):
        if skill.name.lower() == wanted:
            return skill
    return None
