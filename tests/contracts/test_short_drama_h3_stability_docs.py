from pathlib import Path

from lib.pipeline_loader import load_pipeline

REPO = Path(__file__).resolve().parents[2]


def stage(name):
    manifest = load_pipeline("short-drama")
    return next(item for item in manifest["stages"] if item["name"] == name)


def test_manifest_review_focus_names_both_fields():
    for name in ("visual_design", "assets"):
        focus = " ".join(stage(name)["review_focus"])
        assert "ambientMotion" in focus
        assert "cameraTrigger" in focus
    assets = " ".join(stage("assets")["success_criteria"])
    assert "background_dynamics" in assets
    assert "camera_action_sync" in assets


def test_directors_gate_the_new_fields():
    storyboard = (REPO / "skills/pipelines/short-drama/storyboard-director.md").read_text(encoding="utf-8")
    assert "ambientMotion" in storyboard and "cameraTrigger" in storyboard
    assert "validate-short-drama-artifacts.mjs storyboard" in storyboard
    assets = (REPO / "skills/pipelines/short-drama/assets-director.md").read_text(encoding="utf-8")
    assert "validate-short-drama-artifacts.mjs storyboard" in assets
    assert "--staging" in assets and "--script" in assets
    assert "ambientMotion" in assets


def test_h3_skills_carry_the_new_rules():
    authoring = (REPO / "skills/creative/minimax-h3-prompt-authoring.md").read_text(encoding="utf-8")
    assert "continuous background motion" in authoring
    assert "triggered by" in authoring
    review = (REPO / "skills/creative/minimax-h3-prompt-review.md").read_text(encoding="utf-8")
    assert "background_dynamics" in review
    assert "camera_action_sync" in review


def test_review_skill_enumerates_every_required_check():
    review = (REPO / "skills/creative/minimax-h3-prompt-review.md").read_text(encoding="utf-8")
    line = next(item for item in review.splitlines() if "`mode_and_duration`" in item)
    for name in ("background_dynamics", "camera_action_sync"):
        assert f"`{name}`" in line


def test_static_detail_exemption_is_documented():
    for relative in ("skills/pipelines/short-drama/storyboard-director.md",
                     "skills/creative/shot-camera-vocabulary.md"):
        text = (REPO / relative).read_text(encoding="utf-8")
        assert "无（固定机位静物特写）" in text


def test_vocabulary_maps_fields_to_terms_and_links():
    text = (REPO / "skills/creative/shot-camera-vocabulary.md").read_text(encoding="utf-8")
    for token in ("ambientMotion", "cameraTrigger", "焦距", "景别", "构图", "光线", "运镜",
                  "Cinematique", "Melies", "vvsvs.pro/cinematique", "melies.co/cinematic-techniques"):
        assert token in text


def test_vocabulary_is_offline_comprehensive():
    text = (REPO / "skills/creative/shot-camera-vocabulary.md").read_text(encoding="utf-8")
    rows = [line for line in text.splitlines() if line.startswith("| ") and not line.startswith("| ---")]
    assert len(rows) >= 120
    for token in ("焦段", "光圈", "景别", "机位", "构图", "光线", "运镜", "风格", "反查"):
        assert token in text


def test_vocabulary_is_referenced_by_the_authoring_paths():
    for relative in (
        "skills/creative/minimax-h3-prompt-authoring.md",
        "skills/pipelines/short-drama/storyboard-director.md",
        "skills/pipelines/short-drama/assets-director.md",
    ):
        text = (REPO / relative).read_text(encoding="utf-8")
        assert "shot-camera-vocabulary" in text


def test_gap_closure_fields_are_documented():
    storyboard = (REPO / "skills/pipelines/short-drama/storyboard-director.md").read_text(encoding="utf-8")
    assert "sizeDetail" in storyboard
    assert "ambientBaseline" in storyboard
    staging = (REPO / "skills/pipelines/short-drama/staging-director.md").read_text(encoding="utf-8")
    for token in ("ambientBaseline", "soundBaseline"):
        assert token in staging
    manifest = load_pipeline("short-drama")
    focus = " ".join(
        item for name in ("visual_design", "assets")
        for item in next(stage for stage in manifest["stages"] if stage["name"] == name)["review_focus"]
    )
    assert "sizeDetail" in focus
    assert "ambientBaseline" in focus


def test_h3_skills_require_lighting_and_same_scene_continuity():
    vocabulary = (REPO / "skills/creative/shot-camera-vocabulary.md").read_text(encoding="utf-8")
    for token in ("sizeDetail", "中全景", "中近景", "近景"):
        assert token in vocabulary
    authoring = (REPO / "skills/creative/minimax-h3-prompt-authoring.md").read_text(encoding="utf-8").lower()
    assert "lighting" in authoring
    assert "same scene" in authoring or "adjacent segments" in authoring
    review = (REPO / "skills/creative/minimax-h3-prompt-review.md").read_text(encoding="utf-8").lower()
    assert "`framing_and_camera`:" in review and "light's direction" in review
    assert "`background_dynamics`:" in review and "same scene" in review
    assert "`dialogue_and_audio`:" in review and "ambient bed stays continuous" in review


def test_lighting_detail_is_documented():
    staging = (REPO / "skills/pipelines/short-drama/staging-director.md").read_text(encoding="utf-8")
    assets = (REPO / "skills/pipelines/short-drama/assets-director.md").read_text(encoding="utf-8")
    assert "lightingDetail" in staging
    assert "lightingDetail" in assets
    manifest = load_pipeline("short-drama")
    assets_stage = next(stage for stage in manifest["stages"] if stage["name"] == "assets")
    assert "lightingDetail" in " ".join(assets_stage["review_focus"])


def test_h3_skills_require_sound_baseline_and_size_detail():
    authoring = (REPO / "skills/creative/minimax-h3-prompt-authoring.md").read_text(encoding="utf-8").lower()
    sound_line = next(line for line in authoring.splitlines() if "soundbaseline" in line)
    assert "overall_soundscape" in sound_line
    size_line = next(line for line in authoring.splitlines() if "sizedetail" in line)
    assert "framing" in size_line
    review = (REPO / "skills/creative/minimax-h3-prompt-review.md").read_text(encoding="utf-8").lower()
    framing_line = next(line for line in review.splitlines() if "`framing_and_camera`" in line)
    assert "sizedetail" in framing_line
    audio_line = next(line for line in review.splitlines() if "`dialogue_and_audio`" in line)
    assert "soundbaseline" in audio_line
    assert "overall_soundscape" in audio_line
    assets = (REPO / "skills/pipelines/short-drama/assets-director.md").read_text(encoding="utf-8")
    assert "overall_soundscape" in assets
    storyboard = (REPO / "skills/pipelines/short-drama/storyboard-director.md").read_text(encoding="utf-8")
    assert "soundBaseline" in storyboard
    manifest = load_pipeline("short-drama")
    assets_stage = next(stage for stage in manifest["stages"] if stage["name"] == "assets")
    assert "soundBaseline" in " ".join(assets_stage["review_focus"])
    assert "soundBaseline" in " ".join(assets_stage["success_criteria"])
