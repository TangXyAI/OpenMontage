import json
from pathlib import Path
import jsonschema
import pytest

SCHEMA = json.loads(Path("schemas/artifacts/short_drama_shot_outline.schema.json").read_text())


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
    jsonschema.validate(doc, SCHEMA)


def test_rejects_bad_segment_id_and_negative_duration():
    doc = {"version": "1.0", "episodes": [{"ep": 1, "segments": [{
        "id": "NS1", "sceneId": "S01", "beatRange": ["B01", "B04"],
        "characters": [], "props": [], "summary": "x",
        "approxSeconds": -1, "dialogueRefs": [],
    }]}], "metadata": {}}
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(doc, SCHEMA)
