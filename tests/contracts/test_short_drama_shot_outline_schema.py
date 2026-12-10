import jsonschema
import pytest

from schemas.artifacts import ARTIFACT_NAMES, validate_artifact


def test_valid_shot_outline():
    doc = {
        "version": "1.0",
        "episodes": [{"ep": 1, "segments": [{
            "id": "E01-NS01", "sceneId": "S01", "beatRange": ["B01", "B04"],
            "characters": ["C01", "C02"], "props": ["P01"],
            "summary": "陈屿要求停机，林岚以配额反驳。",
            "approxSeconds": 12, "dialogueRefs": [1, 2],
        }]}],
        "metadata": {},
    }
    validate_artifact("short_drama_shot_outline", doc)


def test_shot_outline_is_registered_for_checkpoint_validation():
    assert "short_drama_shot_outline" in ARTIFACT_NAMES


def test_rejects_bad_segment_id_and_negative_duration():
    doc = {"version": "1.0", "episodes": [{"ep": 1, "segments": [{
        "id": "NS1", "sceneId": "S01", "beatRange": ["B01", "B04"],
        "characters": [], "props": [], "summary": "x",
        "approxSeconds": -1, "dialogueRefs": [],
    }]}], "metadata": {}}
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_shot_outline", doc)
