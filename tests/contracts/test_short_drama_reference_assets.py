import jsonschema
import pytest

from schemas.artifacts import validate_artifact


VIEW_ROLES = (
    "portrait_front",
    "portrait_side",
    "full_body_front_headless",
    "full_body_side_headless",
    "full_body_back_headed",
)


def _provenance():
    return {
        "source_prompt": "Full-length character reference, head to toe.",
        "source_prompt_sha256": "a" * 64,
        "visual_style_sha256": "b" * 64,
        "summary": "Front full-body reference",
        "version": 1,
        "source_tool": "image_selector",
        "provider": "test-provider",
        "model": "test-model",
    }


def _early_artifact():
    provenance = _provenance()
    return {
        "version": "1.0",
        "scene_images": [],
        "metadata": {"character_reference_style": {"label": "Naturalistic drama"}},
        "character_references": [{
            "character_id": "C01",
            "status": "planned",
            "approved": False,
            "anchor_status": "planned",
            "source_tool": provenance["source_tool"],
            "model": provenance["model"],
            "source_character_sha256": "c" * 64,
            "visual_style_sha256": provenance["visual_style_sha256"],
            **{f"anchor_{key}": value for key, value in provenance.items()},
        }],
    }


def _approve_artifact(artifact):
    artifact["scene_images"] = [_scene_image()]
    character = artifact["character_references"][0]
    character.update(
        status="approved",
        approved=True,
        anchor_status="approved",
        anchor_path="assets/images/characters/C01/v1/anchor.png",
        anchor_sha256="d" * 64,
        views=[{
            "role": role,
            "path": f"assets/images/characters/C01/v1/{role}.png",
            "sha256": "e" * 64,
            "source_anchor_sha256": "d" * 64,
            **_provenance(),
        } for role in VIEW_ROLES],
    )
    return character


def _scene_image():
    return {
        "scene_id": "S01",
        "path": "assets/images/scenes/S01.png",
        "sha256": "f" * 64,
        "source_prompt": "Abandoned station",
        "source_tool": "image_selector",
        "model": "test-model",
        "status": "approved",
        "approved": True,
    }


def _validate(artifact):
    validate_artifact("short_drama_reference_assets", artifact)


def test_early_inventory_accepts_empty_scene_images_and_planned_anchor():
    _validate(_early_artifact())


@pytest.mark.parametrize("status", ["generated", "approved", "rejected"])
def test_early_inventory_accepts_anchor_file_before_pack_exists(status):
    artifact = _early_artifact()
    artifact["character_references"][0].update(
        anchor_status=status,
        anchor_path="assets/images/characters/C01/v1/anchor.png",
        anchor_sha256="d" * 64,
    )
    _validate(artifact)


def test_inventory_accepts_complete_approved_pack_with_matching_file_digests():
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    character["anchor_sha256"] = character["views"][0]["sha256"]
    for view in character["views"]:
        view["source_anchor_sha256"] = character["anchor_sha256"]
    _validate(artifact)


@pytest.mark.parametrize("source_digest", [None, "invalid"])
def test_new_view_requires_source_anchor_digest(source_digest):
    artifact = _early_artifact()
    view = _approve_artifact(artifact)["views"][0]
    if source_digest is None:
        del view["source_anchor_sha256"]
    else:
        view["source_anchor_sha256"] = source_digest
    with pytest.raises(jsonschema.ValidationError, match="source_anchor_sha256|invalid"):
        _validate(artifact)


@pytest.mark.parametrize("fields", [
    {"anchor_status": "unknown"},
    {"anchor_path": "assets/images/characters/C01/v1/anchor.png"},
    {"anchor_sha256": "d" * 64},
    {"anchor_path": "assets/images/characters/C01/v1/anchor.png", "anchor_sha256": "d" * 64},
    {"anchor_status": "generated", "anchor_path": "assets/anchor.png"},
    {"anchor_status": "approved", "anchor_sha256": "d" * 64},
    {"anchor_status": "rejected"},
    {"approved": True},
])
def test_inventory_rejects_invalid_anchor_and_pack_state_combinations(fields):
    artifact = _early_artifact()
    artifact["scene_images"] = [_scene_image()]
    artifact["character_references"][0].update(fields)
    with pytest.raises(jsonschema.ValidationError):
        _validate(artifact)


@pytest.mark.parametrize("role", ["portrait_front", "unknown_role"])
def test_inventory_rejects_duplicate_and_unknown_view_roles(role):
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    character["views"][1]["role"] = role
    with pytest.raises(jsonschema.ValidationError):
        _validate(artifact)


def test_inventory_accepts_stale_marker_without_removing_historical_approval():
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    character.update(anchor_stale=True, anchor_stale_reason="Character profile changed")
    character["views"][0].update(stale=True, stale_reason="Anchor replaced")
    _validate(artifact)


def test_inventory_requires_a_reason_for_stale_anchor():
    artifact = _early_artifact()
    _approve_artifact(artifact)["anchor_stale"] = True
    with pytest.raises(jsonschema.ValidationError, match="anchor_stale_reason"):
        _validate(artifact)


def test_inventory_requires_complete_views_for_approved_pack():
    artifact = _early_artifact()
    _approve_artifact(artifact)["views"].pop()
    with pytest.raises(jsonschema.ValidationError):
        _validate(artifact)


@pytest.mark.parametrize("field", ["anchor_path", "anchor_sha256"])
def test_inventory_requires_anchor_path_and_digest_for_approved_pack(field):
    artifact = _early_artifact()
    del _approve_artifact(artifact)[field]
    with pytest.raises(jsonschema.ValidationError, match=field):
        _validate(artifact)


def test_inventory_requires_new_anchor_path_under_character_images():
    artifact = _early_artifact()
    _approve_artifact(artifact)["anchor_path"] = "assets/images/anchor.png"
    with pytest.raises(jsonschema.ValidationError, match="anchor_path"):
        _validate(artifact)


def test_inventory_requires_new_derived_path_under_character_images():
    artifact = _early_artifact()
    _approve_artifact(artifact)["views"][0]["path"] = "assets/images/portrait.png"
    with pytest.raises(jsonschema.ValidationError, match="path"):
        _validate(artifact)


@pytest.mark.parametrize("segments", ["./", "linked/../", "linked\\..\\"])
def test_inventory_rejects_new_anchor_dot_segments(segments):
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    character["anchor_path"] = f"assets/images/characters/C01/{segments}anchor.png"
    with pytest.raises(jsonschema.ValidationError, match="anchor_path"):
        _validate(artifact)


def test_inventory_rejects_new_view_dot_segments():
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    character["views"][0]["path"] = "assets/images/characters/C01/./portrait.png"
    with pytest.raises(jsonschema.ValidationError, match="path"):
        _validate(artifact)


def test_inventory_accepts_partial_views_after_anchor_approval():
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    character.update(status="planned", approved=False, views=character["views"][:1])
    _validate(artifact)


def test_inventory_requires_anchor_approval_before_derived_views():
    artifact = _early_artifact()
    _approve_artifact(artifact)["anchor_status"] = "generated"
    with pytest.raises(jsonschema.ValidationError):
        _validate(artifact)


def test_inventory_requires_provenance_for_new_anchor_and_views():
    artifact = _early_artifact()
    character = _approve_artifact(artifact)
    del character["anchor_source_prompt"]
    with pytest.raises(jsonschema.ValidationError, match="anchor_source_prompt"):
        _validate(artifact)
    character["anchor_source_prompt"] = _provenance()["source_prompt"]
    del character["views"][0]["source_prompt"]
    with pytest.raises(jsonschema.ValidationError, match="source_prompt"):
        _validate(artifact)


def _legacy_artifact():
    return {
        "version": "1.0",
        "scene_images": [_scene_image()],
        "character_references": [{
            "character_id": "C01",
            "views": [{
                "role": role,
                "path": f"assets/images/{role}.png",
                "sha256": "e" * 64,
            } for role in VIEW_ROLES],
            "source_tool": "image_selector",
            "provider": "test-provider",
            "model": "test-model",
            "status": "approved",
            "approved": True,
        }],
    }


def test_inventory_preserves_legacy_complete_pack_and_scene_fields():
    _validate(_legacy_artifact())


@pytest.mark.parametrize(("level", "field", "value"), [
    ("anchor", "anchor_source_prompt_sha256", "a" * 64),
    ("anchor", "anchor_reference_prompt_version", 1),
    ("anchor", "anchor_version", 1),
    ("anchor", "anchor_stale", False),
    ("anchor", "anchor_provider", "test-provider"),
    ("view", "visual_style_sha256", "b" * 64),
    ("view", "version", 1),
    ("view", "source_tool", "image_selector"),
    ("view", "source_anchor_sha256", "d" * 64),
])
def test_inventory_rejects_partial_early_provenance_on_legacy_shape(level, field, value):
    artifact = _legacy_artifact()
    artifact["metadata"] = {"character_reference_style": {"label": "Naturalistic drama"}}
    character = artifact["character_references"][0]
    target = character["views"][0] if level == "view" else character
    target[field] = value
    with pytest.raises(jsonschema.ValidationError, match="anchor_status"):
        _validate(artifact)


def test_inventory_preserves_legacy_stale_markers_without_early_provenance():
    artifact = _legacy_artifact()
    character = artifact["character_references"][0]
    character.update(stale=True, stale_reason="Legacy pack superseded.")
    character["views"][0].update(stale=True, stale_reason="Legacy view superseded.")
    _validate(artifact)


def test_scene_anchor_accepts_explicit_physical_location_identifier():
    artifact = _early_artifact()
    artifact['scene_images'] = [{**_scene_image(), 'location_id': 'study', 'view_id': 'S01-V2', 'role': 'establishing'}]
    _validate(artifact)
    artifact['scene_images'][0]['location_id'] = '../outside'
    with pytest.raises(jsonschema.ValidationError):
        _validate(artifact)
