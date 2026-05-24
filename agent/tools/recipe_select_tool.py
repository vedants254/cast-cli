"""
Recipe selection tool for bounded LoRA instruction-tuning recipes.

This implements the first three rebuild phases:
1. selector foundation
2. bounded candidate generation + scoring
3. integration with the main agent flow before hf_jobs launch
"""

from __future__ import annotations

import json
from typing import Any

from agent.tools.recipe_policy import (
    build_gepa_feedback_artifact,
    load_recipe_policy,
)
from agent.tools.types import ToolResult

_MODEL_FAMILY_PRESETS: list[tuple[str, dict[str, Any]]] = [
    (
        "qwen",
        {
            "family": "qwen",
            "target_modules_preset": "qwen_attn_mlp",
            "target_modules": [
                "q_proj",
                "k_proj",
                "v_proj",
                "o_proj",
                "gate_proj",
                "up_proj",
                "down_proj",
            ],
            "default_length": 4096,
        },
    ),
    (
        "llama",
        {
            "family": "llama",
            "target_modules_preset": "llama_attn_mlp",
            "target_modules": [
                "q_proj",
                "k_proj",
                "v_proj",
                "o_proj",
                "gate_proj",
                "up_proj",
                "down_proj",
            ],
            "default_length": 4096,
        },
    ),
    (
        "mistral",
        {
            "family": "mistral",
            "target_modules_preset": "mistral_attn_mlp",
            "target_modules": [
                "q_proj",
                "k_proj",
                "v_proj",
                "o_proj",
                "gate_proj",
                "up_proj",
                "down_proj",
            ],
            "default_length": 32768,
        },
    ),
    (
        "gemma",
        {
            "family": "gemma",
            "target_modules_preset": "gemma_attn_mlp",
            "target_modules": [
                "q_proj",
                "k_proj",
                "v_proj",
                "o_proj",
                "gate_proj",
                "up_proj",
                "down_proj",
            ],
            "default_length": 8192,
        },
    ),
]


def _infer_model_profile(model_name: str) -> dict[str, Any]:
    lower_name = model_name.lower()
    for needle, preset in _MODEL_FAMILY_PRESETS:
        if needle in lower_name:
            return preset
    return {
        "family": "generic",
        "target_modules_preset": "generic_attn_mlp",
        "target_modules": [
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
        "default_length": 4096,
    }


def _hardware_profile(hardware_flavor: str | None) -> dict[str, Any]:
    flavor = (hardware_flavor or "a10g-large").lower()
    if "cpu" in flavor:
        return {"tier": "cpu", "memory_score": 0.2}
    if "t4" in flavor:
        return {"tier": "small_gpu", "memory_score": 0.45}
    if "a10g" in flavor or "l4" in flavor:
        return {"tier": "mid_gpu", "memory_score": 0.65}
    if "a100" in flavor or "l40s" in flavor:
        return {"tier": "large_gpu", "memory_score": 0.88}
    if "h100" in flavor:
        return {"tier": "xl_gpu", "memory_score": 1.0}
    return {"tier": "unknown_gpu", "memory_score": 0.6}


def _normalize_dataset_audit(
    dataset: str,
    audit: dict[str, Any] | None,
    fallback_findings: str | None,
) -> dict[str, Any]:
    audit = dict(audit or {})
    audit.setdefault("dataset", dataset)
    if fallback_findings and not audit.get("selector_notes"):
        audit["selector_notes"] = [fallback_findings]
    audit.setdefault("dataset_format", "unknown")
    audit.setdefault("sample_length_band", "medium")
    audit.setdefault("recommended_max_length", 2048)
    audit.setdefault("recommended_packing", True)
    audit.setdefault("roles_seen", [])
    audit.setdefault("column_names", [])
    audit.setdefault("selector_notes", [])
    return audit


def _family_config(
    family: str,
    model_profile: dict[str, Any],
    dataset_audit: dict[str, Any],
    hardware: dict[str, Any],
) -> dict[str, Any]:
    length_band = dataset_audit.get("sample_length_band", "medium")
    default_length = dataset_audit.get(
        "recommended_max_length", model_profile["default_length"]
    )
    max_length = min(default_length, model_profile["default_length"])
    if length_band == "short":
        max_length = min(max_length, 1024)
    elif length_band == "medium":
        max_length = min(max_length, 2048)
    else:
        max_length = min(max_length, 4096)

    batch_bundle = {
        "cpu": (1, 32),
        "small_gpu": (1, 16),
        "mid_gpu": (2, 16),
        "large_gpu": (4, 8),
        "xl_gpu": (8, 4),
        "unknown_gpu": (2, 16),
    }[hardware["tier"]]

    base = {
        "adapter_method": "lora",
        "load_in_4bit": True,
        "target_modules_preset": model_profile["target_modules_preset"],
        "target_modules": model_profile["target_modules"],
        "max_length": max_length,
        "packing": bool(dataset_audit.get("recommended_packing", True)),
        "per_device_train_batch_size": batch_bundle[0],
        "gradient_accumulation_steps": batch_bundle[1],
        "scheduler": "cosine",
        "num_train_epochs": 3,
        "weight_decay": 0.01,
    }

    if family == "QLoRA":
        return {
            **base,
            "recipe_family": family,
            "lora_r": 32,
            "lora_alpha": 64,
            "lora_dropout": 0.05,
            "learning_rate": 2e-4,
            "use_rslora": False,
            "use_dora": False,
        }

    if family == "QLoRA + rsLoRA":
        return {
            **base,
            "recipe_family": family,
            "lora_r": 64,
            "lora_alpha": 128,
            "lora_dropout": 0.05,
            "learning_rate": 2e-4,
            "use_rslora": True,
            "use_dora": False,
        }

    return {
        **base,
        "recipe_family": "QLoRA + DoRA",
        "lora_r": 16,
        "lora_alpha": 32,
        "lora_dropout": 0.0,
        "learning_rate": 1.5e-4,
        "use_rslora": False,
        "use_dora": True,
    }


def _score_candidate(
    candidate: dict[str, Any],
    task: str,
    dataset_audit: dict[str, Any],
    hardware: dict[str, Any],
    policy: dict[str, Any],
) -> tuple[float, dict[str, float], list[str]]:
    family = candidate["recipe_family"]
    dataset_format = dataset_audit.get("dataset_format", "unknown")
    length_band = dataset_audit.get("sample_length_band", "medium")
    tier = hardware["tier"]
    family_priors = policy.get("family_priors", {}).get(family, {})

    literature = family_priors.get("literature_support", 0.8)

    dataset_fit = 0.62
    if dataset_format in {"messages", "prompt_completion"}:
        dataset_fit = 0.92
    elif dataset_format == "text":
        dataset_fit = 0.76
    elif dataset_format == "preference":
        dataset_fit = 0.58

    if "instruction" in task.lower():
        dataset_fit += 0.03

    model_fit = 0.8
    if family == "QLoRA + rsLoRA" and length_band == "long":
        model_fit += 0.06
    if family == "QLoRA + DoRA" and "special" in task.lower():
        model_fit += 0.05

    hardware_fit = hardware["memory_score"]
    if family == "QLoRA + DoRA" and tier in {"cpu", "small_gpu"}:
        hardware_fit -= 0.12
    if family == "QLoRA + rsLoRA" and tier == "cpu":
        hardware_fit -= 0.05
    hardware_fit = max(0.1, min(1.0, hardware_fit))

    implementation_confidence = family_priors.get("implementation_confidence", 0.78)

    stability = family_priors.get("stability", 0.8)
    if length_band == "long" and family == "QLoRA + rsLoRA":
        stability += 0.04

    quality_efficiency = family_priors.get("quality_efficiency_tradeoff", 0.8)

    dimensions = {
        "literature_support": literature,
        "dataset_fit": min(1.0, dataset_fit),
        "model_family_fit": min(1.0, model_fit),
        "hardware_fit": hardware_fit,
        "implementation_confidence": implementation_confidence,
        "stability": min(1.0, stability),
        "quality_efficiency_tradeoff": quality_efficiency,
    }
    weights = policy.get("score_weights", {})

    score = sum(dimensions[key] * weights[key] for key in weights)
    reasons = []
    if family == "QLoRA":
        reasons.append("strongest baseline support with lowest implementation risk")
    if family == "QLoRA + rsLoRA":
        reasons.append("favored when longer contexts or higher rank stability matter")
    if family == "QLoRA + DoRA":
        reasons.append("useful specialization path but carries more overhead")
    if dataset_format in {"messages", "prompt_completion"}:
        reasons.append("dataset format aligns cleanly with instruction tuning")
    if tier in {"large_gpu", "xl_gpu"}:
        reasons.append("hardware tier leaves room for less conservative recipes")
    return score, dimensions, reasons


def _acceptance_gate(candidates: list[dict[str, Any]], policy: dict[str, Any]) -> dict[str, Any]:
    winner = candidates[0]
    runner_up = candidates[1] if len(candidates) > 1 else None
    confidence = winner["score"]
    score_gap = winner["score"] - runner_up["score"] if runner_up else 0.08
    thresholds = policy.get("acceptance_thresholds", {})
    safe_enough = (
        winner["score_dimensions"]["hardware_fit"]
        >= thresholds.get("min_hardware_fit", 0.45)
        and winner["score_dimensions"]["implementation_confidence"]
        >= thresholds.get("min_implementation_confidence", 0.72)
    )
    meaningful_gap = score_gap >= thresholds.get("min_score_gap", 0.03)
    needs_tiebreak = (
        not meaningful_gap
        or confidence < thresholds.get("min_confidence", 0.76)
        or not safe_enough
    )

    gate_reasons = []
    if not meaningful_gap:
        gate_reasons.append("top two recipes are too close to claim a clear winner")
    if confidence < thresholds.get("min_confidence", 0.76):
        gate_reasons.append("top recipe confidence is below the default acceptance bar")
    if not safe_enough:
        gate_reasons.append(
            "winner is not safe enough on hardware fit or implementation confidence"
        )
    if not gate_reasons:
        gate_reasons.append("winner clears confidence, margin, and safety thresholds")

    return {
        "score_gap": round(score_gap, 4),
        "meaningful_gap": meaningful_gap,
        "safe_enough": safe_enough,
        "needs_tiebreak_pilot": needs_tiebreak,
        "gate_reasons": gate_reasons,
    }


def _json_for_llm(data: dict[str, Any]) -> str:
    return json.dumps(data, indent=2, sort_keys=True)


async def select_recipe(arguments: dict[str, Any], session=None) -> ToolResult:
    task = arguments["task"]
    dataset = arguments["dataset"]
    model_name = arguments["model_name"]
    hardware_flavor = arguments.get("hardware_flavor") or "a10g-large"
    max_candidates = max(3, min(int(arguments.get("candidate_count", 3)), 5))
    policy = load_recipe_policy()
    model_profile = _infer_model_profile(model_name)
    hardware = _hardware_profile(hardware_flavor)

    session_audit = None
    if session:
        session_audit = session.dataset_audits.get(dataset)
        if (
            session_audit is None
            and session.latest_dataset_audit
            and session.latest_dataset_audit.get("dataset") == dataset
        ):
            session_audit = session.latest_dataset_audit

    explicit_audit = arguments.get("dataset_audit")
    fallback_findings = arguments.get("dataset_findings")
    if session_audit is None and not explicit_audit and not fallback_findings:
        return {
            "formatted": (
                "Error: recipe_select needs dataset audit context first. "
                "Run hf_inspect_dataset on this dataset or pass dataset_audit / dataset_findings explicitly."
            ),
            "isError": True,
        }

    dataset_audit = _normalize_dataset_audit(
        dataset=dataset,
        audit=explicit_audit or session_audit,
        fallback_findings=fallback_findings,
    )

    candidate_pool = []
    allowed_families = policy.get(
        "allowed_families", ["QLoRA", "QLoRA + rsLoRA", "QLoRA + DoRA"]
    )
    for family in allowed_families:
        recipe = _family_config(family, model_profile, dataset_audit, hardware)
        score, dimensions, reasons = _score_candidate(
            recipe, task, dataset_audit, hardware, policy
        )
        candidate_pool.append(
            {
                **recipe,
                "model_name": model_name,
                "score": round(score, 4),
                "score_dimensions": {
                    key: round(val, 4) for key, val in dimensions.items()
                },
                "reasons": reasons,
            }
        )

    candidate_pool.sort(key=lambda item: item["score"], reverse=True)
    ranked = candidate_pool[:max_candidates]
    gate = _acceptance_gate(ranked, policy)
    winner = ranked[0]
    gepa_feedback_artifact = build_gepa_feedback_artifact(
        policy,
        task=task,
        dataset=dataset,
        model_name=model_name,
        hardware_flavor=hardware_flavor,
        dataset_audit=dataset_audit,
        candidates=ranked,
        gate=gate,
    )

    result = {
        "task": task,
        "dataset": dataset,
        "model_name": model_name,
        "model_profile": model_profile,
        "hardware_flavor": hardware_flavor,
        "dataset_audit": dataset_audit,
        "winner": winner,
        "alternatives": ranked[1:],
        "confidence": round(winner["score"], 4),
        "why_this_wins": winner["reasons"],
        "rejection_reasons": [
            {
                "recipe_family": candidate["recipe_family"],
                "reason": "; ".join(candidate["reasons"]),
            }
            for candidate in ranked[1:]
        ],
        "policy_version": policy.get("version", "unknown"),
        "policy_snapshot": {
            "score_weights": policy.get("score_weights", {}),
            "acceptance_thresholds": policy.get("acceptance_thresholds", {}),
        },
        "gepa_feedback_artifact": gepa_feedback_artifact,
        **gate,
    }

    formatted = "\n".join(
        [
            "# Recipe Selection",
            "",
            f"- Task: {task}",
            f"- Dataset: {dataset}",
            f"- Model: {model_name}",
            f"- Hardware: {hardware_flavor}",
            f"- Winner: {winner['recipe_family']}",
            f"- Confidence: {result['confidence']}",
            f"- Needs tie-break pilot: {'yes' if result['needs_tiebreak_pilot'] else 'no'}",
            "",
            "## Why This Wins",
            *[f"- {reason}" for reason in result["why_this_wins"]],
            "",
            "## Acceptance Gate",
            *[f"- {reason}" for reason in result["gate_reasons"]],
            "",
            "## Structured Output",
            "```json",
            _json_for_llm(result),
            "```",
        ]
    )

    if session:
        session.recipe_selection = result
        session.recipe_selection_validated = False

    return {
        "formatted": formatted,
        "totalResults": len(ranked),
        "resultsShared": len(ranked),
        "isError": False,
    }


RECIPE_SELECT_TOOL_SPEC = {
    "name": "recipe_select",
    "description": (
        "Select the best bounded LoRA instruction-tuning recipe before launching hf_jobs.\n\n"
        "Use after dataset inspection and before any training job. Only considers three families:\n"
        "  - QLoRA\n"
        "  - QLoRA + rsLoRA\n"
        "  - QLoRA + DoRA\n\n"
        "Returns a structured winner, ranked alternatives, confidence, and tie-break guidance."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "task": {
                "type": "string",
                "description": "The instruction-tuning objective being solved.",
            },
            "dataset": {
                "type": "string",
                "description": "Dataset identifier already inspected with hf_inspect_dataset.",
            },
            "model_name": {
                "type": "string",
                "description": "Base model name being considered for tuning.",
            },
            "hardware_flavor": {
                "type": "string",
                "description": "Target job hardware flavor, e.g. a10g-large or a100-large.",
            },
            "dataset_findings": {
                "type": "string",
                "description": "Optional free-form notes from the dataset audit if you want to override or enrich the cached summary.",
            },
            "dataset_audit": {
                "type": "object",
                "description": "Optional explicit dataset audit object. If omitted, the selector will use the latest hf_inspect_dataset summary from the session.",
            },
            "candidate_count": {
                "type": "integer",
                "default": 3,
                "minimum": 3,
                "maximum": 5,
                "description": "Maximum number of ranked candidates to keep.",
            },
        },
        "required": ["task", "dataset", "model_name", "hardware_flavor"],
    },
}


async def recipe_select_handler(
    arguments: dict[str, Any], session=None
) -> tuple[str, bool]:
    try:
        result = await select_recipe(arguments, session=session)
        return result["formatted"], not result.get("isError", False)
    except Exception as e:
        return f"Error selecting recipe: {e}", False
