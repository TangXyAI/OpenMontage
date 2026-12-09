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


def run(tmp_path, storyboard_path, *extra):
    return subprocess.run(
        ["node", str(VALIDATOR), "storyboard", "--project-root", str(tmp_path), "--storyboard", str(storyboard_path), *extra],
        text=True, capture_output=True,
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
    checkpoint = {"status": "completed", "human_approved": True,
                  "artifacts": {"short_drama_storyboard": approved}}
    result = run(tmp_path, write(tmp_path, current), "--storyboard-checkpoint", str(write(tmp_path, checkpoint, "checkpoint.json")))
    assert result.returncode == 2
    assert "differs" in result.stderr


def test_matching_approved_checkpoint_passes(tmp_path):
    current = board()
    checkpoint = {"status": "completed", "human_approved": True,
                  "artifacts": {"short_drama_storyboard": current}}
    result = run(tmp_path, write(tmp_path, current), "--storyboard-checkpoint", str(write(tmp_path, checkpoint, "checkpoint.json")))
    assert result.returncode == 0, result.stderr
