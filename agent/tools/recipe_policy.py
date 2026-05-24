"""
Policy and evaluator helpers for the recipe selector.

These artifacts are intentionally separated from the runtime launch path so a
future GEPA-style optimizer can mutate the policy file without changing the
rest of the agent.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_POLICY_PATH = _PROJECT_ROOT / "configs" / "recipe_selector_policy.json"


@lru_cache(maxsize=1)
def load_recipe_policy() -> dict[str, Any]:
    with _POLICY_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def build_gepa_feedback_artifact(
    policy: dict[str, Any],
    *,
    task: str,
    dataset: str,
    model_name: str,
    hardware_flavor: str,
    dataset_audit: dict[str, Any],
    candidates: list[dict[str, Any]],
    gate: dict[str, Any],
) -> dict[str, Any]:
    winner = candidates[0] if candidates else {}
    runner_up = candidates[1] if len(candidates) > 1 else None

    diagnostic_feedback = []
    if gate.get("needs_tiebreak_pilot"):
        diagnostic_feedback.append(
            "Selector confidence is not strong enough for a clean launch; policy should sharpen ranking margins or confidence thresholds."
        )
    if winner.get("score_dimensions", {}).get("hardware_fit", 1.0) < policy[
        "acceptance_thresholds"
    ]["min_hardware_fit"]:
        diagnostic_feedback.append(
            "Winner is weak on hardware fit; policy may be overvaluing quality upside relative to compute safety."
        )
    if runner_up:
        diagnostic_feedback.append(
            f"Runner-up family {runner_up.get('recipe_family')} trails by {gate.get('score_gap', 0.0)}."
        )

    return {
        "policy_version": policy.get("version", "unknown"),
        "reflection_targets": policy.get("reflection_targets", []),
        "selector_inputs": {
            "task": task,
            "dataset": dataset,
            "model_name": model_name,
            "hardware_flavor": hardware_flavor,
            "dataset_audit": dataset_audit,
        },
        "winner_summary": {
            "recipe_family": winner.get("recipe_family"),
            "score": winner.get("score"),
            "score_dimensions": winner.get("score_dimensions", {}),
            "reasons": winner.get("reasons", []),
        },
        "candidate_summaries": [
            {
                "recipe_family": candidate.get("recipe_family"),
                "score": candidate.get("score"),
                "score_dimensions": candidate.get("score_dimensions", {}),
                "reasons": candidate.get("reasons", []),
            }
            for candidate in candidates
        ],
        "gate": gate,
        "diagnostic_feedback": diagnostic_feedback,
        "policy_snapshot": {
            "score_weights": policy.get("score_weights", {}),
            "acceptance_thresholds": policy.get("acceptance_thresholds", {}),
            "family_priors": policy.get("family_priors", {}),
        },
    }
