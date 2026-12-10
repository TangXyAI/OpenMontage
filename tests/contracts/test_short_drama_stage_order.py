"""The visual-design pivot reorders the short-drama stages.

`characters`, `art`, `reference_assets`, `staging` and `storyboard` are no
longer separate stages: one `visual_design` stage owns all five design
artifacts and has no sub-stage gates.
"""

import pytest

from lib.checkpoint import get_pipeline_stages
from lib.pipeline_loader import load_pipeline


def test_short_drama_stage_order():
    assert get_pipeline_stages("short-drama") == [
        "idea", "adaptation", "drama_script", "proposal",
        "visual_design", "assets", "drama_edit", "drama_compose",
    ]


def test_visual_design_has_no_sub_stages_and_all_artifacts():
    manifest = load_pipeline("short-drama")
    stage = next(s for s in manifest["stages"] if s["name"] == "visual_design")
    assert "sub_stages" not in stage
    assert set(stage["produces"]) >= {
        "short_drama_characters", "short_drama_art",
        "short_drama_reference_assets", "short_drama_staging",
        "short_drama_storyboard", "decision_log",
    }


def test_visual_design_checkpoint_requires_all_five_artifacts(monkeypatch):
    from lib.checkpoint import (
        CANONICAL_STAGE_ARTIFACT_LISTS,
        CheckpointValidationError,
        _validate_artifacts_for_stage,
    )

    expected = {
        "short_drama_characters", "short_drama_art", "short_drama_reference_assets",
        "short_drama_staging", "short_drama_storyboard",
    }
    assert set(CANONICAL_STAGE_ARTIFACT_LISTS["visual_design"]) == expected
    monkeypatch.setattr("lib.checkpoint.validate_artifact", lambda *args: None)
    artifacts = {name: {} for name in expected}
    _validate_artifacts_for_stage("visual_design", "completed", artifacts)
    artifacts.pop("short_drama_staging")
    with pytest.raises(CheckpointValidationError):
        _validate_artifacts_for_stage("visual_design", "completed", artifacts)
