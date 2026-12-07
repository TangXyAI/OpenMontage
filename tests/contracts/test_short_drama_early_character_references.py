from pathlib import Path

import pytest
from jsonschema import ValidationError

from lib.checkpoint import _stage_requires_approval
from lib.pipeline_loader import get_stage_sub_stages, get_stage_tools, load_pipeline
from schemas.artifacts import validate_artifact


DIRECTORS = Path(__file__).resolve().parents[2] / "skills" / "pipelines" / "short-drama"
VALIDATOR_COMMAND = "node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs reference-assets"


@pytest.fixture(scope="module")
def manifest():
    return load_pipeline("short-drama")


def stage(manifest, name):
    return next(entry for entry in manifest["stages"] if entry["name"] == name)


def director(name):
    return (DIRECTORS / f"{name}.md").read_text(encoding="utf-8")


def test_character_stage_keeps_its_human_gate_and_emits_the_early_inventory(manifest):
    characters = stage(manifest, "characters")
    assert _stage_requires_approval("short-drama", "characters") is True
    assert set(characters["produces"]) == {
        "short_drama_characters", "short_drama_reference_assets", "decision_log",
    }
    assert "image_selector" in get_stage_tools(manifest, "characters")
    assert "image_selector" not in characters.get("required_tools", [])


def test_character_image_gates_activate_only_when_their_prerequisites_are_met(manifest):
    gates = get_stage_sub_stages(manifest, "characters")
    assert [gate["name"] for gate in gates] == [
        "character_image_batch_plan", "character_anchor_sample", "character_reference_pack",
    ]
    assert [gate["condition"] for gate in gates] == [
        "character_image_batch_plan_ready", "character_anchor_sample_ready", "character_reference_pack_ready",
    ]
    assert all(gate["human_approval_default"] and gate["tools_available"] == ["image_selector"] for gate in gates)

    context = {gate["condition"]: False for gate in gates}

    def active_names():
        return [gate["name"] for gate in get_stage_sub_stages(
            manifest, "characters", context=context, include_inactive=False,
        )]

    assert active_names() == []  # Text-only approval, empty selection, or explicit skip.
    for index, gate in enumerate(gates):
        context[gate["condition"]] = True
        assert active_names() == [item["name"] for item in gates[:index + 1]]


def test_wardrobe_reference_gates_are_optional_and_require_human_review(manifest):
    gates = get_stage_sub_stages(manifest, "reference_assets")
    wanted = {"wardrobe_image_batch_plan", "wardrobe_identity_baseline", "wardrobe_outfit_anchor", "wardrobe_outfit_pack"}
    selected = [gate for gate in gates if gate["name"] in wanted]
    assert {gate["name"] for gate in selected} == wanted
    assert all(gate["human_approval_default"] and gate["tools_available"] == ["image_selector"] for gate in selected)
    context = {gate["condition"]: False for gate in gates}
    active = get_stage_sub_stages(manifest, "reference_assets", context=context, include_inactive=False)
    assert not wanted.intersection(gate["name"] for gate in active)


def test_character_instructions_require_text_plan_and_anchor_approval():
    instructions = director("characters-director")
    assert "explicit skip or an empty selection" in instructions.lower()
    assert "no image tool calls" in instructions.lower()
    assert instructions.index("## Text Bible Approval") < instructions.index("## Image Batch Plan")
    assert "before any image-generation call" in instructions
    assert "each character's own approved anchor" in instructions
    assert 'anchor_status="rejected"' in instructions
    assert "six images per character" in instructions
    assert "assets/images/characters/<character_id>/v<N>/" in instructions
    assert "never overwrite" in instructions.lower()


def style_log():
    return {
        "version": "1.0",
        "project_id": "test-drama",
        "decisions": [{
            "decision_id": "d-001",
            "stage": "characters",
            "category": "style_selection",
            "subject": "Character reference visual style",
            "options_considered": [{
                "option_id": "naturalistic",
                "label": "Naturalistic",
                "score": 1,
                "reason": "Matches the story's tone.",
            }],
            "selected": "naturalistic",
            "reason": "Matches the story's tone.",
            "user_approved": True,
            "style_details": {"label": "Naturalistic", "palette": ["warm gray"]},
        }],
    }


def test_style_decision_accepts_details_and_existing_decisions_still_validate():
    log = style_log()
    validate_artifact("decision_log", log)
    log["decisions"][0]["category"] = "playbook_selection"
    del log["decisions"][0]["style_details"]
    validate_artifact("decision_log", log)


def test_style_decision_requires_a_style_object():
    log = style_log()
    decision = log["decisions"][0]
    del decision["style_details"]
    with pytest.raises(ValidationError, match="style_details"):
        validate_artifact("decision_log", log)
    decision["style_details"] = "Naturalistic"
    with pytest.raises(ValidationError, match="object"):
        validate_artifact("decision_log", log)


def test_style_is_carried_into_the_proposal_and_changes_require_a_send_back():
    characters = director("characters-director")
    proposal = director("proposal-director")
    for instructions in (characters, proposal):
        assert "`style_selection`" in instructions
        assert "`Character reference visual style`" in instructions
        assert "`style_details`" in instructions
    assert "short_drama_reference_assets.metadata.character_reference_style" in characters
    assert "proposal_packet.metadata.character_reference_style" in proposal
    assert "the exact approved style object" in proposal
    assert "`rejected_because`" in proposal
    assert "`stale`" in proposal
    assert "send back to `characters`" in proposal


@pytest.mark.parametrize("name", ["reference-assets-director", "assets-director"])
def test_boundary_instructions_call_reference_validator_with_current_inputs(name):
    instructions = director(name)
    command = next((line for line in instructions.splitlines() if line.startswith(VALIDATOR_COMMAND)), None)
    assert command is not None, f"{name} must invoke the reference-assets validator"
    for flag in ("project-root", "reference-assets", "art", "characters", "proposal", "decision-log"):
        assert f"--{flag} " in command
    assert "`stale_character_ids`" in instructions
    if name == "reference-assets-director":
        assert "before completing `reference_assets`" in instructions
    else:
        assert "before each H3 submission" in instructions
        assert instructions.index(command) < instructions.index("Call `comfyui_video` directly")


def test_reference_stage_merges_prior_records_and_versions_regeneration(manifest):
    references = stage(manifest, "reference_assets")
    assert "short_drama_reference_assets" in references["optional_artifacts_in"]
    assert references["human_approval_default"] is True
    instructions = director("reference-assets-director")
    assert "preserve approved character records" in instructions
    assert "versioned path" in instructions
    assert "never overwrite" in instructions.lower()


def test_reference_stage_refreshes_approved_style_even_when_all_packs_are_reused():
    process = director("reference-assets-director").split("## Reference Inventory Validation")[0]
    refresh = next((line for line in process.splitlines() if "reuse-only" in line), "")
    assert "proposal_packet.metadata.character_reference_style" in refresh
    assert "short_drama_reference_assets.metadata.character_reference_style" in refresh
    assert process.index(refresh) < process.index("Run `validateReferenceAssets`")


def test_legacy_identity_without_shot_bindings_recovers_approved_packs_from_cut_cast():
    instructions = director("assets-director")
    identity = instructions.split("## Character Identity Bindings\n", 1)[-1]
    identity = identity.split("## RefMods and Per-Shot Video\n", 1)[0]
    assert "`proposal_packet.metadata.character_reference_ids` is authoritative" in identity
    assert "legacy" in identity.lower()
    assert "no existing character bindings" in identity.lower()
    assert "`cut.characters`" in identity
    assert "`short_drama_reference_assets.character_references`" in identity
    assert "complete approved pack" in identity
    assert "missing, incomplete or ambiguous" in identity
    assert "block before H3" in identity


def test_legacy_identity_requires_both_cast_packs_when_only_one_was_deferred():
    identity = director("assets-director").split("## Character Identity Bindings\n", 1)[1]
    identity = identity.split("## RefMods and Per-Shot Video\n", 1)[0]
    fallback = next(line for line in identity.splitlines() if "no existing character bindings" in line)
    assert "full `cut.characters` list, excluding `VO`" in fallback
    assert "Image batch membership cannot narrow the required IDs" in fallback
    deferred_example = next((line for line in identity.splitlines() if "deferred image batch" in line), "")
    assert "a cut with `C01` and `C02` requires both packs" in deferred_example
    assert "lists only `C02`" in deferred_example
    assert "block before H3 if `C01` lacks a valid approved pack" in deferred_example


def test_assets_keeps_approved_inputs_and_gates_and_binds_only_the_chosen_strategy(manifest):
    assets = stage(manifest, "assets")
    assert set(assets["required_artifacts_in"]) == {
        "proposal_packet", "short_drama_storyboard", "short_drama_reference_assets",
        "short_drama_script", "short_drama_staging",
    }
    assert _stage_requires_approval("short-drama", "assets") is True
    gates = get_stage_sub_stages(manifest, "assets")
    assert {gate["name"] for gate in gates if gate["human_approval_default"]} == {
        "shot_batch_plan", "sample_shot",
    }
    instructions = director("assets-director")
    assert "`identity_refmod` requires a complete approved pack" in instructions
    assert "`text_only` binds no identity RefMods" in instructions
    assert "send no `refmod_assets`" in instructions
