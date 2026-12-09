import copy

import jsonschema
import pytest

from schemas.artifacts import validate_artifact


def descriptor(text="描述"):
    return {"text": text, "source": "stated", "evidence": ["原文"]}


def character():
    return {
        "id": "C01", "name": "角色", "aliases": [], "importance": "protagonist",
        "oneLiner": "角色简介", "persona": {}, "image": {"prompt": "", "sheet": ""}, "voice": {},
        "visual_identity": {"face": descriptor(), "build": descriptor(), "hair": descriptor(),
                            "parameters": {}, "revision": 1, "approval": "approved"},
        "outfits": [{"outfit_id": "daily", "label": "常服", "top": "外套", "bottom": "长裤",
                     "details": [], "context": "日常", "source": "stated", "evidence": ["原文"],
                     "revision": 1, "approval": "approved"}],
    }


def cast(c):
    return {"source": "故事", "lang": "zh", "summary": "故事简介", "characters": [c]}


def inventory():
    return {"version": "1.0", "scene_images": [], "character_references": [{
        "character_id": "C01", "source_tool": "image_selector", "model": "test", "status": "planned", "approved": False,
        "identity_baseline": {"status": "planned"},
        "outfits": [{"outfit_id": "daily", "variants": [{"variant_id": "base", "version": 1, "purpose": "常态", "status": "planned", "approved": False}]}],
    }]}


def test_new_character_and_planned_wardrobe_are_schema_valid():
    c = character()
    extra = copy.deepcopy(c["outfits"][0]); extra.update(outfit_id="formal", label="礼服")
    c["outfits"].append(extra)
    validate_artifact("short_drama_characters", cast(c))
    validate_artifact("short_drama_reference_assets", inventory())


def test_visual_identity_requires_source_and_known_approval():
    c = character()
    del c["visual_identity"]["build"]["source"]
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_characters", cast(c))
    c = character(); c["visual_identity"]["approval"] = "maybe"
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_characters", cast(c))


def test_approved_variant_requires_identity_and_complete_provenance():
    data = inventory()
    variant = data["character_references"][0]["outfits"][0]["variants"][0]
    variant.update(status="approved", approved=True)
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_reference_assets", data)


def test_new_and_legacy_shapes_cannot_be_mixed():
    data = inventory()
    data["character_references"][0]["views"] = []
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact("short_drama_reference_assets", data)


def test_approved_wardrobe_pack_accepts_complete_provenance():
    from tests.contracts.test_short_drama_reference_assets import VIEW_ROLES, _provenance

    data = inventory()
    row = data["character_references"][0]
    provenance = _provenance()
    row["identity_baseline"] = {"status": "approved", "path": "assets/images/characters/C01/v1/identity.png", "sha256": "a"*64,
        "identity_sha256": "b"*64, **provenance}
    variant = row["outfits"][0]["variants"][0]
    variant.update(status="approved", approved=True, identity_sha256="b"*64, outfit_sha256="c"*64, variant_sha256="d"*64,
        identity_baseline_sha256="a"*64, visual_style_sha256=provenance["visual_style_sha256"], anchor_status="approved",
        anchor_path="assets/images/characters/C01/v1/anchor.png", anchor_sha256="e"*64,
        **{f"anchor_{key}": value for key, value in provenance.items()},
        views=[{"role": role,"path": f"assets/images/characters/C01/v1/{role}.png","sha256":"f"*64,"source_anchor_sha256":"e"*64,**provenance} for role in VIEW_ROLES])
    validate_artifact("short_drama_reference_assets", data)


def test_late_wardrobe_reopens_reference_gate_without_replacing_storyboard(tmp_path):
    import json
    from lib.checkpoint import CheckpointValidationError, init_project, write_checkpoint
    from tests.contracts.test_phase0_contracts import sample_artifact

    project=init_project("wardrobe",title="故事",pipeline_type="short-drama",pipeline_dir=tmp_path)
    outline={"source":"故事","params":{"episodes":1,"minutesPerEpisode":1,"genre":"剧情","adaptMode":"忠实"},
             "adaptation":{"core":"故事","keep":["情节"],"cut":[],"merge":[],"risks":[]},"characters":[],"scenes":[],"beats":[],"episodes":[]}
    art={"source":"故事","scenes":[],"props":[]}
    script={"source":"故事","episodes":[{"ep":1,"targetSeconds":60,"hook":"开场","cliff":"悬念","beatsClaimed":[],"hookBeat":[1,1],"scenes":[]}]}
    inputs=[("idea","brief",sample_artifact("brief")),("adaptation","short_drama_outline",outline),
            ("characters","short_drama_characters",cast(character())),("art","short_drama_art",art),
            ("drama_script","short_drama_script",script),("proposal","proposal_packet",sample_artifact("proposal_packet")),
            ("reference_assets","short_drama_reference_assets",inventory())]
    for stage,name,value in inputs:
        write_checkpoint(tmp_path,"wardrobe",stage,"completed",{name:value},pipeline_type="short-drama",human_approved=True)
    rect={"name":"门","alt":"门","box":[0,0,1,1],"plan":[0,0,1,1],"on":True}
    staging={"source":"故事","locations":[{"sceneId":"S01","name":"房间","readFrom":"picture","referenceImagePath":"assets/scene.png","referenceImageSha256":"a"*64,"items":[rect]*4}],"scenes":[]}
    write_checkpoint(tmp_path,"wardrobe","staging","completed",{"short_drama_staging":staging},pipeline_type="short-drama",human_approved=True)
    cut={"beats":[1,1],"seconds":3,"size":"中景","camera":"Static Shot","characters":["C01"],"frame":"人物","shot":"行走","lens":"","cameraPosition":"","composition":"","eyeline":"","focus":"","stability":"stable"}
    board={"source":"故事","episodes":[{"ep":1,"segments":[{"id":"E01-01","sceneIndex":1,"ambientMotion":"窗外细雨持续飘落。","cuts":[cut],"h3Prompt":"画面","blocking":"站立"}]}]}
    write_checkpoint(tmp_path,"wardrobe","storyboard","completed",{"short_drama_storyboard":board},pipeline_type="short-drama",human_approved=True)
    before=(project/"checkpoint_storyboard.json").read_bytes()
    updated=inventory(); updated["character_references"][0]["outfits"].append({"outfit_id":"formal","variants":[]})
    write_checkpoint(tmp_path,"wardrobe","reference_assets","awaiting_human",{"short_drama_reference_assets":updated},pipeline_type="short-drama")
    assert (project/"checkpoint_storyboard.json").read_bytes()==before
    archived=list((project/"history").glob("checkpoint_reference_assets_*.json"))
    assert archived and json.loads(archived[-1].read_text())["status"]=="completed"
    with pytest.raises(CheckpointValidationError,match="PREREQUISITE VIOLATION"):
        write_checkpoint(tmp_path,"wardrobe","assets","awaiting_human",{},pipeline_type="short-drama")
    write_checkpoint(tmp_path,"wardrobe","reference_assets","completed",{"short_drama_reference_assets":updated},pipeline_type="short-drama",human_approved=True)
    resumed=write_checkpoint(tmp_path,"wardrobe","assets","awaiting_human",{"asset_manifest":sample_artifact("asset_manifest")},pipeline_type="short-drama")
    assert json.loads(resumed.read_text())["status"]=="awaiting_human"
    assert (project/"checkpoint_storyboard.json").read_bytes()==before


def shared_inventory():
    from tests.contracts.test_short_drama_reference_assets import _provenance
    data = inventory()
    row = data['character_references'][0]
    prov = _provenance()
    row['reference_layout'] = 'shared_identity_ghost_v1'
    row['identity_baseline'] = {'status': 'approved', 'path': 'assets/images/characters/C01/v1/identity.png',
        'sha256': 'a'*64, 'identity_sha256': 'b'*64, 'lineage_node_id':'base', **prov}
    row['shared_portraits'] = {role: {'role': role, 'path': f'assets/images/characters/C01/v1/{role}.png',
        'sha256': 'c'*64, 'lineage_node_id': role, 'source_identity_baseline_sha256':'a'*64, 'status': 'approved', 'approved': True, **prov}
        for role in ('portrait_front','portrait_side')}
    row['generation_lineage'] = {'nodes': [{'id':'base','path':'assets/images/characters/C01/v1/identity.png',
        'sha256':'a'*64,'operation':'origin','inputs':[],
        'origin_evidence':{'kind':'text_generation','source_tool':'image_selector','prompt_sha256':'f'*64}}]}
    variant = row['outfits'][0]['variants'][0]
    variant.update(status='approved', approved=True, identity_sha256='b'*64, outfit_sha256='c'*64,
        variant_sha256='d'*64, identity_baseline_sha256='a'*64, visual_style_sha256=prov['visual_style_sha256'],
        anchor_status='approved', anchor_path='assets/images/characters/C01/v1/anchor.png', anchor_sha256='e'*64, anchor_lineage_node_id='anchor', anchor_semantic_review={'method':'human','approved':True,'image_sha256':'e'*64},
        **{f'anchor_{key}': value for key, value in prov.items()},
        views=[{'role':role, 'path':f'assets/images/characters/C01/v1/{role}.png', 'sha256':'f'*64,
            'lineage_node_id':role, 'source_anchor_sha256':'e'*64, 'source_identity_baseline_sha256':'a'*64,
            'status':'approved', 'approved':True, **prov}
            for role in ('full_body_front_headless','full_body_side_headless','full_body_back_headed')])
    return data


def test_shared_layout_approved_pack_requires_two_shared_portraits():
    data = shared_inventory()
    validate_artifact('short_drama_reference_assets', data)
    del data['character_references'][0]['shared_portraits']['portrait_side']
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact('short_drama_reference_assets', data)


def test_accepts_legacy_wardrobe_without_migration():
    validate_artifact('short_drama_reference_assets', inventory())


def test_shared_layout_allows_generated_images_pending_review():
    data = shared_inventory()
    row = data['character_references'][0]
    row['shared_portraits']['portrait_front'].update(status='generated', approved=False)
    variant = row['outfits'][0]['variants'][0]
    variant.update(status='planned', approved=False)
    variant['views'][0].update(status='generated', approved=False)
    validate_artifact('short_drama_reference_assets', data)
    variant.update(status='approved', approved=True)
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact('short_drama_reference_assets', data)


@pytest.mark.parametrize('field', ['anchor_lineage_node_id', 'anchor_semantic_review'])
def test_shared_approved_pack_requires_review_and_anchor_lineage(field):
    data=shared_inventory()
    del data['character_references'][0]['outfits'][0]['variants'][0][field]
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact('short_drama_reference_assets', data)


def test_shared_approved_pack_requires_baseline_lineage_and_portrait_source():
    data=shared_inventory()
    del data['character_references'][0]['identity_baseline']['lineage_node_id']
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact('short_drama_reference_assets', data)
    data=shared_inventory()
    del data['character_references'][0]['shared_portraits']['portrait_front']['source_identity_baseline_sha256']
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact('short_drama_reference_assets', data)


def test_shared_portrait_keys_must_match_roles():
    data=shared_inventory();portraits=data['character_references'][0]['shared_portraits']
    portraits['portrait_front'],portraits['portrait_side']=portraits['portrait_side'],portraits['portrait_front']
    with pytest.raises(jsonschema.ValidationError):
        validate_artifact('short_drama_reference_assets', data)


def _storyboard_for_schema():
    return {
        "source": "故事",
        "episodes": [{
            "ep": 1,
            "segments": [{
                "id": "E01-01", "sceneIndex": 1, "blocking": "两人对坐",
                "ambientMotion": "窗外细雨持续飘落，顶灯轻微闪烁。",
                "h3Prompt": "integrated_multimodal_description: [Shot 1] A room.",
                "cuts": [{
                    "beats": [1, 1], "seconds": 3, "size": "中景", "camera": "Static Shot",
                    "characters": ["C01"], "frame": "画面", "shot": "行走",
                    "lens": "50mm 标准，中浅景深", "cameraPosition": "平视正面",
                    "composition": "三分法", "eyeline": "对方面部", "focus": "锁定人物",
                    "stability": "stable",
                }],
            }],
        }],
    }


def test_storyboard_schema_requires_ambient_motion():
    board = _storyboard_for_schema()
    validate_artifact("short_drama_storyboard", board)
    del board["episodes"][0]["segments"][0]["ambientMotion"]
    with pytest.raises(jsonschema.ValidationError, match="ambientMotion"):
        validate_artifact("short_drama_storyboard", board)


def test_storyboard_schema_requires_camera_trigger_only_for_moving_camera():
    board = _storyboard_for_schema()
    cut = board["episodes"][0]["segments"][0]["cuts"][0]
    cut["camera"] = "Push In"
    with pytest.raises(jsonschema.ValidationError, match="cameraTrigger"):
        validate_artifact("short_drama_storyboard", board)
    cut["cameraTrigger"] = "她抬眼时镜头短促前推，落在面部中近景。"
    validate_artifact("short_drama_storyboard", board)


def test_storyboard_schema_accepts_chinese_static_camera():
    board = _storyboard_for_schema()
    board["episodes"][0]["segments"][0]["cuts"][0]["camera"] = "固定"
    validate_artifact("short_drama_storyboard", board)


def test_storyboard_schema_rejects_whitespace_only_fields():
    board = _storyboard_for_schema()
    board["episodes"][0]["segments"][0]["ambientMotion"] = "   "
    with pytest.raises(jsonschema.ValidationError, match="ambientMotion"):
        validate_artifact("short_drama_storyboard", board)

    board = _storyboard_for_schema()
    cut = board["episodes"][0]["segments"][0]["cuts"][0]
    cut["camera"] = "Push In"
    cut["cameraTrigger"] = "   "
    with pytest.raises(jsonschema.ValidationError, match="cameraTrigger"):
        validate_artifact("short_drama_storyboard", board)
