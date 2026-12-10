"""The visual-design pivot keeps one orchestrating director plus four internal
phase references. None of the four phase files is an independent stage."""

from pathlib import Path

BASE = Path(__file__).resolve().parents[2] / "skills" / "pipelines" / "short-drama"
INTERNAL_PHASES = [
    "characters-director.md",
    "art-director.md",
    "staging-director.md",
    "storyboard-director.md",
]


def test_visual_design_skill_files_exist():
    for name in ["visual-design-director.md", *INTERNAL_PHASES]:
        assert (BASE / name).is_file()


def test_visual_design_director_describes_the_demand_loop():
    text = (BASE / "visual-design-director.md").read_text(encoding="utf-8")
    assert "分镜" in text
    assert "visual_design_demand" in text
    assert "artifacts/visual_design_demand.json" in text


def test_visual_design_director_binds_outfits_in_two_stages():
    text = (BASE / "visual-design-director.md").read_text(encoding="utf-8")
    assert "outfit_context" in text
    assert "character_outfits" in text
    # No fixed sub-stages: only the final stage gate.
    assert "不设子阶段" in text or "no sub-stage" in text.lower()


def test_merged_directors_are_internal_phases():
    for name in INTERNAL_PHASES:
        text = (BASE / name).read_text(encoding="utf-8")
        assert "visual_design" in text


def test_storyboard_director_uses_visual_design_inputs():
    text = (BASE / "storyboard-director.md").read_text(encoding="utf-8")
    assert "--visual-design-checkpoint" in text
    assert "secondary_inputs" in text
    assert "lighting_state" in text
