import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from agent.core.tools import ToolRouter
from agent.tools.recipe_select_tool import select_recipe
from agent.tools.recipe_validate_tool import validate_recipe


def _session() -> SimpleNamespace:
    return SimpleNamespace(
        latest_dataset_audit=None,
        dataset_audits={},
        recipe_selection=None,
        recipe_selection_validated=False,
    )


def test_recipe_select_returns_bounded_candidates_and_gepa_artifact():
    session = _session()

    result = asyncio.run(
        select_recipe(
            {
                "task": "Instruction tune a helpful assistant for conversational QA",
                "dataset": "org/example-dataset",
                "model_name": "Qwen/Qwen2.5-3B-Instruct",
                "hardware_flavor": "a10g-large",
                "dataset_audit": {
                    "dataset": "org/example-dataset",
                    "dataset_format": "messages",
                    "sample_length_band": "medium",
                    "recommended_max_length": 2048,
                    "recommended_packing": True,
                    "roles_seen": ["system", "user", "assistant"],
                    "column_names": ["messages"],
                    "selector_notes": ["messages dataset"],
                },
            },
            session=session,
        )
    )

    assert result.get("isError") is False
    assert session.recipe_selection is not None
    winner = session.recipe_selection["winner"]
    alternatives = session.recipe_selection["alternatives"]
    allowed = {"QLoRA", "QLoRA + rsLoRA", "QLoRA + DoRA"}

    assert winner["recipe_family"] in allowed
    assert all(candidate["recipe_family"] in allowed for candidate in alternatives)
    assert "gepa_feedback_artifact" in session.recipe_selection
    assert session.recipe_selection["policy_version"] == "v1"


def test_recipe_validate_marks_selection_as_validated():
    session = _session()
    asyncio.run(
        select_recipe(
            {
                "task": "Instruction tune a helpful assistant for conversational QA",
                "dataset": "org/example-dataset",
                "model_name": "Qwen/Qwen2.5-3B-Instruct",
                "hardware_flavor": "a10g-large",
                "dataset_audit": {
                    "dataset": "org/example-dataset",
                    "dataset_format": "messages",
                    "sample_length_band": "medium",
                    "recommended_max_length": 2048,
                    "recommended_packing": True,
                    "roles_seen": ["system", "user", "assistant"],
                    "column_names": ["messages"],
                    "selector_notes": ["messages dataset"],
                },
            },
            session=session,
        )
    )

    session.recipe_selection["needs_tiebreak_pilot"] = False

    result = asyncio.run(
        validate_recipe(
            {
                "dataset": "org/example-dataset",
                "model_name": "Qwen/Qwen2.5-3B-Instruct",
                "hardware_flavor": "a10g-large",
                "sandbox_status": "passed",
                "pilot_outcome": "not_needed",
                "script_summary": "Smoke-tested SFT script with the selected recipe bundle.",
                "sandbox_findings": "Imports, tokenizer setup, and training args all resolved cleanly.",
            },
            session=session,
        )
    )

    assert result.get("isError") is False
    assert session.recipe_selection_validated is True
    assert session.recipe_selection["validation"]["validated"] is True


def test_tool_router_blocks_hf_jobs_until_recipe_is_selected_and_validated():
    router = object.__new__(ToolRouter)
    router.tools = {}
    router._mcp_initialized = False

    session = _session()
    output, ok = asyncio.run(
        ToolRouter.call_tool(
            router,
            "hf_jobs",
            {"operation": "run", "hardware_flavor": "a10g-large"},
            session=session,
        )
    )
    assert ok is False
    assert "recipe_select" in output

    session.recipe_selection = {
        "dataset": "org/example-dataset",
        "model_name": "Qwen/Qwen2.5-3B-Instruct",
        "hardware_flavor": "a10g-large",
        "winner": {"recipe_family": "QLoRA"},
    }
    output, ok = asyncio.run(
        ToolRouter.call_tool(
            router,
            "hf_jobs",
            {"operation": "run", "hardware_flavor": "a10g-large"},
            session=session,
        )
    )
    assert ok is False
    assert "recipe_validate" in output
