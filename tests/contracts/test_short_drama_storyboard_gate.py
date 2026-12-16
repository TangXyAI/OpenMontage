import json
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
VALIDATOR = REPO / "skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is required")


def board(cut=None, ambient="窗外细雨持续飘落。"):
    cut = cut or {"beats": [1, 1], "seconds": 3, "camera": "Static Shot"}
    return {"source": "示例", "episodes": [{"ep": 1, "segments": [{
        "id": "E01-01", "sceneIndex": 1, "blocking": "站立", "h3Prompt": "提示词",
        "ambientMotion": ambient, "cuts": [cut],
    }]}]}


def write(tmp_path, value, name="storyboard.json"):
    path = tmp_path / name
    path.write_text(json.dumps(value), encoding="utf-8")
    return path


def write_checkpoint(tmp_path, artifact, name="checkpoint_storyboard.json", stage="storyboard"):
    value = {"stage": stage, "status": "completed", "human_approved": True,
             "artifacts": {"short_drama_storyboard": artifact}}
    return write(tmp_path, value, name)


def run(tmp_path, storyboard_path, *extra):
    return subprocess.run(
        ["node", str(VALIDATOR), "storyboard", "--project-root", str(tmp_path), "--storyboard", str(storyboard_path), *extra],
        text=True, encoding="utf-8", capture_output=True,
    )


def test_complete_storyboard_passes(tmp_path):
    result = run(tmp_path, write(tmp_path, board()))
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout)["segment_count"] == 1


def test_missing_ambient_motion_fails(tmp_path):
    result = run(tmp_path, write(tmp_path, board(ambient="  ")))
    assert result.returncode == 2
    assert "ambientMotion" in result.stderr


def test_moving_cut_missing_trigger_fails(tmp_path):
    result = run(tmp_path, write(tmp_path, board(cut={"beats": [1, 1], "seconds": 3, "camera": "Push In"})))
    assert result.returncode == 2
    assert "cameraTrigger" in result.stderr


def test_approved_checkpoint_mismatch_fails(tmp_path):
    current = board()
    approved = board(ambient="门外风声持续呼啸。")
    write_checkpoint(tmp_path, approved)
    supplied = write_checkpoint(tmp_path, approved, "supplied.json")
    result = run(tmp_path, write(tmp_path, current), "--storyboard-checkpoint", str(supplied))
    assert result.returncode == 2
    assert "differs" in result.stderr


def test_matching_approved_checkpoint_passes(tmp_path):
    current = board()
    write_checkpoint(tmp_path, current)
    supplied = write_checkpoint(tmp_path, current, "supplied.json")
    result = run(tmp_path, write(tmp_path, current), "--storyboard-checkpoint", str(supplied))
    assert result.returncode == 0, result.stderr


def test_supplied_checkpoint_must_match_project_checkpoint(tmp_path):
    project_artifact = board(ambient="门外风声持续呼啸。")
    supplied_artifact = board(ambient="河面雾气缓慢流动。")
    write_checkpoint(tmp_path, project_artifact)
    supplied = write_checkpoint(tmp_path, supplied_artifact, "supplied.json")
    result = run(tmp_path, write(tmp_path, supplied_artifact), "--storyboard-checkpoint", str(supplied))
    assert result.returncode == 2
    assert "current approved" in result.stderr


def test_checkpoint_artifact_as_relative_path_is_resolved(tmp_path):
    current = board()
    write_checkpoint(tmp_path, "storyboard.json")
    supplied = write_checkpoint(tmp_path, "storyboard.json", "supplied.json")
    result = run(tmp_path, write(tmp_path, current), "--storyboard-checkpoint", str(supplied))
    assert result.returncode == 0, result.stderr


def test_checkpoint_with_wrong_stage_fails(tmp_path):
    current = board()
    write_checkpoint(tmp_path, current)
    supplied = write_checkpoint(tmp_path, current, "supplied.json", stage="assets")
    result = run(tmp_path, write(tmp_path, current), "--storyboard-checkpoint", str(supplied))
    assert result.returncode == 2
    assert "stage" in result.stderr


def test_size_detail_conflicting_with_size_fails(tmp_path):
    cut = {"beats": [1, 1], "seconds": 3, "camera": "Static Shot",
           "size": "medium", "sizeDetail": "特写"}
    result = run(tmp_path, write(tmp_path, board(cut=cut)))
    assert result.returncode == 2
    assert "sizeDetail" in result.stderr


def test_medium_without_size_detail_warns(tmp_path):
    cut = {"beats": [1, 1], "seconds": 3, "camera": "Static Shot", "size": "medium"}
    result = run(tmp_path, write(tmp_path, board(cut=cut)))
    assert result.returncode == 0, result.stderr
    assert any("sizeDetail" in w for w in json.loads(result.stdout)["warnings"])


def test_size_detail_consistent_with_size_passes(tmp_path):
    cut = {"beats": [1, 1], "seconds": 3, "camera": "Static Shot",
           "size": "medium", "sizeDetail": "中近景"}
    result = run(tmp_path, write(tmp_path, board(cut=cut)))
    assert result.returncode == 0, result.stderr


def write_checkpoint_for(tmp_path, stage, artifact_name, artifact):
    value = {"stage": stage, "status": "completed", "human_approved": True,
             "artifacts": {artifact_name: artifact}}
    return write(tmp_path, value, f"checkpoint_{stage}.json")


def art(lighting=("冷白顶灯",)):
    return {"scenes": [{"id": "S01", "name": "简报室", "primary": True, "summary": "室内",
                        "anchors": ["长桌"], "lighting": list(lighting),
                        "image": {}, "usage": {}}]}


def staging(ambient=None, sound=None):
    scene = {"ep": 1, "scene": 1, "sceneId": "S01", "cast": [], "places": [],
             "extras": 0, "extrasWhere": None}
    if ambient is not None:
        scene["ambientBaseline"] = ambient
    if sound is not None:
        scene["soundBaseline"] = sound
    return {"scenes": [scene]}


def test_missing_art_or_staging_checkpoint_is_skipped(tmp_path):
    result = run(tmp_path, write(tmp_path, board()))
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout)["skipped"]


def test_scene_without_lighting_and_without_cut_override_fails(tmp_path):
    write_checkpoint_for(tmp_path, "staging", "short_drama_staging", staging())
    write_checkpoint_for(tmp_path, "art", "short_drama_art", art(lighting=()))
    result = run(tmp_path, write(tmp_path, board()))
    assert result.returncode == 2
    assert "lighting" in result.stderr


def test_unapproved_staging_checkpoint_fails(tmp_path):
    value = {"stage": "staging", "status": "completed", "human_approved": False,
             "artifacts": {"short_drama_staging": staging()}}
    write(tmp_path, value, "checkpoint_staging.json")
    result = run(tmp_path, write(tmp_path, board()))
    assert result.returncode == 2
    assert "approved" in result.stderr.lower()


SENTINEL = "无（固定机位静物特写）"


def two_segment_board(first="窗外细雨持续飘落。", second="室内灯带轻微闪烁。", notes=(None, None)):
    segments = []
    for index, (ambient, note) in enumerate(zip((first, second), notes), start=1):
        segment = {"id": f"E01-0{index}", "sceneIndex": 1, "blocking": "站立",
                   "h3Prompt": "提示词", "ambientMotion": ambient,
                   "cuts": [{"beats": [1, 1], "seconds": 3, "camera": "Static Shot"}]}
        if note:
            segment["note"] = note
        segments.append(segment)
    return {"source": "示例", "episodes": [{"ep": 1, "segments": segments}]}


def test_ambient_baseline_must_be_contained(tmp_path):
    write_checkpoint_for(tmp_path, "staging", "short_drama_staging", staging(ambient="大屏线框持续旋转。"))
    write_checkpoint_for(tmp_path, "art", "short_drama_art", art())
    result = run(tmp_path, write(tmp_path, board(ambient="窗外细雨持续飘落。")))
    assert result.returncode == 2
    assert "ambientBaseline" in result.stderr


def test_static_detail_sentinel_exempts_ambient_baseline(tmp_path):
    write_checkpoint_for(tmp_path, "staging", "short_drama_staging", staging(ambient="大屏线框持续旋转。"))
    write_checkpoint_for(tmp_path, "art", "short_drama_art", art())
    storyboard = board(ambient=SENTINEL)
    storyboard["episodes"][0]["segments"][0]["note"] = "固定机位静物特写"
    result = run(tmp_path, write(tmp_path, storyboard))
    assert result.returncode == 0, result.stderr


def test_same_scene_ambient_drift_warns_without_note(tmp_path):
    write_checkpoint_for(tmp_path, "staging", "short_drama_staging", staging())
    write_checkpoint_for(tmp_path, "art", "short_drama_art", art())
    result = run(tmp_path, write(tmp_path, two_segment_board()))
    assert result.returncode == 0, result.stderr
    assert any("ambientMotion" in w for w in json.loads(result.stdout)["warnings"])


def test_same_scene_ambient_drift_with_notes_is_silent(tmp_path):
    write_checkpoint_for(tmp_path, "staging", "short_drama_staging", staging())
    write_checkpoint_for(tmp_path, "art", "short_drama_art", art())
    result = run(tmp_path, write(tmp_path, two_segment_board(notes=("雨势变小。", "切到室内。"))))
    assert result.returncode == 0, result.stderr
    assert not any("ambientMotion" in w for w in json.loads(result.stdout)["warnings"])


def test_sound_baseline_must_be_contained(tmp_path):
    write_checkpoint_for(tmp_path, "staging", "short_drama_staging", staging(sound="室内电流底噪。"))
    write_checkpoint_for(tmp_path, "art", "short_drama_art", art())
    storyboard = board()
    storyboard["episodes"][0]["segments"][0]["soundscape"] = "走廊脚步声。"
    result = run(tmp_path, write(tmp_path, storyboard))
    assert result.returncode == 2
    assert "soundBaseline" in result.stderr
