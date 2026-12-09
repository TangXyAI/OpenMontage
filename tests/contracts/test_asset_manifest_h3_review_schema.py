import json
from pathlib import Path

import jsonschema
import pytest

SCHEMA = json.loads(
    (Path(__file__).resolve().parents[2] / "schemas/artifacts/asset_manifest.schema.json").read_text(encoding="utf-8")
)
H3_REVIEW = SCHEMA["properties"]["assets"]["items"]["properties"]["h3_prompt_review"]
LEGACY_CHECKS = {
    name: {"status": "pass", "evidence": "Reviewed against the approved shot specification."}
    for name in (
        "mode_and_duration", "subject_and_identity", "references_and_labels", "scene_geometry",
        "action_and_state", "framing_and_camera", "dialogue_and_audio", "visible_text_and_overlays",
        "constraints_and_contradictions",
    )
}


def report(version, checks):
    return {
        "version": version, "status": "pass", "operation": "reference_to_video",
        "prompt_sha256": "a" * 64, "reference_labels": [],
        "reference_context_sha256": "b" * 64, "generation_context_sha256": "c" * 64,
        "duration_seconds": 3, "shot_policy": "single_shot", "reviewer": "reviewer",
        "static_findings": [], "checks": checks, "findings": [],
    }


def full_checks():
    return {
        **LEGACY_CHECKS,
        **{name: {"status": "pass", "evidence": "Reviewed against the approved shot specification."}
           for name in ("background_dynamics", "camera_action_sync")},
    }


def test_v12_report_requires_both_new_checks():
    jsonschema.validate(report("1.2", full_checks()), H3_REVIEW)
    with pytest.raises(jsonschema.ValidationError, match="background_dynamics"):
        jsonschema.validate(report("1.2", LEGACY_CHECKS), H3_REVIEW)


def test_legacy_v11_report_remains_accepted():
    jsonschema.validate(report("1.1", LEGACY_CHECKS), H3_REVIEW)
