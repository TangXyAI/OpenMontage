import jsonschema
import pytest

from schemas.artifacts import validate_artifact


def cut(size_detail="中近景"):
    return {
        "beats": [1, 1], "seconds": 3, "size": "medium", "camera": "Static Shot",
        "characters": [], "frame": "分镜图", "shot": "镜头正文", "lens": "50mm 标准，中浅景深",
        "cameraPosition": "平视中近景", "composition": "三分法", "eyeline": "对方",
        "focus": "面部", "stability": "stable", "sizeDetail": size_detail,
    }


def storyboard(size_detail="中近景"):
    return {"source": "示例", "episodes": [{"ep": 1, "segments": [{
        "id": "E01-01", "sceneIndex": 1, "blocking": "站立", "h3Prompt": "提示词",
        "ambientMotion": "窗外细雨持续飘落。", "cuts": [cut(size_detail)],
    }]}]}


def staging(ambient="窗外细雨持续飘落。", lighting_detail="浓白雾吞没栈桥远端。"):
    return {
        "source": "示例",
        "locations": [{
            "sceneId": "S01", "name": "简报室", "readFrom": "picture",
            "referenceImagePath": "assets/locations/S01.png",
            "referenceImageSha256": "a" * 64,
            "items": [
                {"name": f"物体{index}", "alt": "物体", "box": [0, 0, 1, 1],
                 "plan": [0, 0, 1, 1], "on": False}
                for index in range(4)
            ],
        }],
        "scenes": [{"ep": 1, "scene": 1, "sceneId": "S01", "cast": [], "places": [],
                    "extras": 0, "extrasWhere": None,
                    "ambientBaseline": ambient, "soundBaseline": "室内电流底噪。",
                    "lightingDetail": lighting_detail}],
    }


def test_size_detail_is_accepted_and_enum_is_enforced():
    validate_artifact("short_drama_storyboard", storyboard("中近景"))
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_storyboard", storyboard("中景特写"))


def test_staging_baselines_are_accepted_and_non_empty():
    validate_artifact("short_drama_staging", staging())
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_staging", staging(""))


def test_lighting_detail_is_accepted_and_non_empty():
    validate_artifact("short_drama_staging", staging())
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_staging", staging(lighting_detail=""))


def test_legacy_staging_without_lighting_detail_is_valid():
    data = staging()
    del data["scenes"][0]["lightingDetail"]
    validate_artifact("short_drama_staging", data)
