"""
Validation gate for selected recipes.

The selector chooses a recipe; this tool marks whether the selected recipe has
actually passed the required pre-launch checks after sandbox smoke testing.
"""

from __future__ import annotations

import json
from typing import Any

from agent.tools.types import ToolResult


def _normalize_status(value: str | None) -> str:
    return (value or "").strip().lower()


async def validate_recipe(arguments: dict[str, Any], session=None) -> ToolResult:
    selection = getattr(session, "recipe_selection", None) if session else None
    if not selection:
        return {
            "formatted": (
                "Error: no recipe selection found in the current session. "
                "Run recipe_select before recipe_validate."
            ),
            "isError": True,
        }

    dataset = arguments["dataset"]
    model_name = arguments["model_name"]
    hardware_flavor = arguments["hardware_flavor"]
    sandbox_status = _normalize_status(arguments.get("sandbox_status"))
    pilot_outcome = _normalize_status(arguments.get("pilot_outcome", "not_needed"))
    script_summary = (arguments.get("script_summary") or "").strip()
    sandbox_findings = (arguments.get("sandbox_findings") or "").strip()

    errors: list[str] = []
    notes: list[str] = []

    if selection.get("dataset") != dataset:
        errors.append("dataset does not match the active recipe selection")
    if selection.get("model_name") != model_name:
        errors.append("model_name does not match the active recipe selection")
    if selection.get("hardware_flavor") != hardware_flavor:
        errors.append("hardware_flavor does not match the active recipe selection")

    if sandbox_status != "passed":
        errors.append("sandbox_status must be 'passed' before hf_jobs launch")
    else:
        notes.append("sandbox smoke test marked as passed")

    if not script_summary:
        errors.append("script_summary is required so the validation record explains what was tested")

    if selection.get("needs_tiebreak_pilot"):
        if pilot_outcome not in {"winner_confirmed", "winner_still_best"}:
            errors.append(
                "selection required a tie-break pilot; pilot_outcome must confirm the winner before launch"
            )
        else:
            notes.append("tie-break pilot confirms the selected winner")
    else:
        notes.append("tie-break pilot not required by acceptance gate")

    validation_record = {
        "dataset": dataset,
        "model_name": model_name,
        "hardware_flavor": hardware_flavor,
        "recipe_family": selection["winner"]["recipe_family"],
        "sandbox_status": sandbox_status,
        "pilot_outcome": pilot_outcome,
        "script_summary": script_summary,
        "sandbox_findings": sandbox_findings,
        "notes": notes,
        "errors": errors,
        "validated": not errors,
    }

    if session:
        session.recipe_selection_validated = not errors
        if session.recipe_selection is not None:
            session.recipe_selection["validation"] = validation_record

    heading = "# Recipe Validation"
    if errors:
        lines = [
            heading,
            "",
            "- Validation status: failed",
            *[f"- {error}" for error in errors],
            "",
            "## Validation Record",
            "```json",
            json.dumps(validation_record, indent=2, sort_keys=True),
            "```",
        ]
    else:
        lines = [
            heading,
            "",
            "- Validation status: passed",
            *[f"- {note}" for note in notes],
            "",
            "## Validation Record",
            "```json",
            json.dumps(validation_record, indent=2, sort_keys=True),
            "```",
        ]

    return {
        "formatted": "\n".join(lines),
        "totalResults": 1,
        "resultsShared": 1,
        "isError": bool(errors),
    }


RECIPE_VALIDATE_TOOL_SPEC = {
    "name": "recipe_validate",
    "description": (
        "Mark a selected recipe as validated after sandbox smoke testing and any required tie-break pilot.\n\n"
        "Use after recipe_select and after the script has been tested in sandbox. "
        "hf_jobs launch should only happen after this tool passes."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "dataset": {
                "type": "string",
                "description": "Dataset ID for the selected recipe.",
            },
            "model_name": {
                "type": "string",
                "description": "Base model name for the selected recipe.",
            },
            "hardware_flavor": {
                "type": "string",
                "description": "Planned launch hardware flavor.",
            },
            "sandbox_status": {
                "type": "string",
                "enum": ["passed", "failed"],
                "description": "Whether the sandbox smoke test passed.",
            },
            "pilot_outcome": {
                "type": "string",
                "enum": [
                    "not_needed",
                    "winner_confirmed",
                    "winner_still_best",
                    "failed"
                ],
                "description": "Outcome of the tiny tie-break pilot if one was required.",
                "default": "not_needed"
            },
            "script_summary": {
                "type": "string",
                "description": "Short summary of the script or config that was smoke-tested.",
            },
            "sandbox_findings": {
                "type": "string",
                "description": "Optional notes from the sandbox run, including fixes made before validation.",
            }
        },
        "required": [
            "dataset",
            "model_name",
            "hardware_flavor",
            "sandbox_status",
            "script_summary"
        ],
    },
}


async def recipe_validate_handler(
    arguments: dict[str, Any], session=None
) -> tuple[str, bool]:
    try:
        result = await validate_recipe(arguments, session=session)
        return result["formatted"], not result.get("isError", False)
    except Exception as e:
        return f"Error validating recipe: {e}", False
