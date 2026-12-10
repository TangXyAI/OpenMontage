"""A `visual_design` checkpoint binds all five design artifacts together.

`CANONICAL_STAGE_ARTIFACTS` can only name one artifact per stage, so the
merged stage uses `CANONICAL_STAGE_ARTIFACT_LISTS`. Completion is only legal
once characters, art, reference assets, staging and storyboard are present.
"""

import pytest

from lib.checkpoint import (
    CANONICAL_STAGE_ARTIFACT_LISTS,
    CheckpointValidationError,
    _validate_artifacts_for_stage,
)

VISUAL_DESIGN_ARTIFACTS = (
    "short_drama_characters",
    "short_drama_art",
    "short_drama_reference_assets",
    "short_drama_staging",
    "short_drama_storyboard",
)


def test_visual_design_declares_the_five_design_artifacts():
    assert CANONICAL_STAGE_ARTIFACT_LISTS["visual_design"] == list(VISUAL_DESIGN_ARTIFACTS)


@pytest.mark.parametrize("status", ["completed", "awaiting_human"])
@pytest.mark.parametrize("missing", VISUAL_DESIGN_ARTIFACTS)
def test_each_missing_artifact_blocks_completion(monkeypatch, status, missing):
    monkeypatch.setattr("lib.checkpoint.validate_artifact", lambda *args, **kwargs: None)
    artifacts = {name: {} for name in VISUAL_DESIGN_ARTIFACTS}
    artifacts.pop(missing)

    with pytest.raises(CheckpointValidationError, match=missing):
        _validate_artifacts_for_stage("visual_design", status, artifacts)


def test_complete_artifact_set_passes(monkeypatch):
    monkeypatch.setattr("lib.checkpoint.validate_artifact", lambda *args, **kwargs: None)
    artifacts = {name: {} for name in VISUAL_DESIGN_ARTIFACTS}

    _validate_artifacts_for_stage("visual_design", "completed", artifacts)


def test_in_progress_checkpoint_does_not_require_the_full_set(monkeypatch):
    monkeypatch.setattr("lib.checkpoint.validate_artifact", lambda *args, **kwargs: None)

    _validate_artifacts_for_stage("visual_design", "in_progress", {})
