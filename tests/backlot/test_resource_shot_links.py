import hashlib
import json

from backlot.resources import sync_generated_resources, upsert_resource
from backlot.state import load_board_state


def make_project(tmp_path, plans):
    root=tmp_path/'drama';root.mkdir()
    (root/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    review_refs={}
    for index,plan in enumerate(plans):
        file=root/f'plan-{index}.json';raw=json.dumps(plan['details']).encode();file.write_bytes(raw)
        review_refs[f'plan-{index}']={'path':file.name,'sha256':hashlib.sha256(raw).hexdigest()}
    (root/'checkpoint_visual_design.json').write_text(json.dumps({'stage':'visual_design','status':'in_progress','artifacts':{},'metadata':{'review_artifacts':review_refs}}))
    for index,plan in enumerate(plans):
        upsert_resource(root,{'id':f'plan-{index}','kind':'review','stage':'visual_design','media_type':'document','review_ref':{'stage':'visual_design','key':f'plan-{index}'},'associations':plan.get('associations',{})})
    return root


def output(root, path):
    file=root/path;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(b'generated image');sync_generated_resources(root)
    return next(x for x in load_board_state(root)['resources']['items'] if x.get('path')==path)


def test_generated_output_inherits_explicit_plan_shot_without_linking_inputs(tmp_path):
    target='assets/images/output.png';reference='assets/images/reference.png'
    root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1','report_id':'report-1'},'details':{'first_sample':{'output_path':target,'inputs':[{'path':reference}]}}}])
    item=output(root,target)
    assert item['associations']['shot_id']=='shot-1'
    assert item['associations']['report_id']=='report-1'
    assert item['association_origin']['type']=='planned_output'
    assert item['status']=='未知（未验证审批）'
    before=(root/'resource-index.json').read_bytes()
    assert next(x for x in load_board_state(root)['resources']['items'] if x.get('path')==target)['associations']['shot_id']=='shot-1'
    assert (root/'resource-index.json').read_bytes()==before
    reference_item=output(root,reference)
    assert 'shot_id' not in reference_item['associations']


def test_input_cannot_also_be_treated_as_a_generated_output(tmp_path):
    target='assets/images/reference.png'
    root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1'},'details':{'first_sample':{'output_path':target,'inputs':[{'path':target}]}}}])
    assert 'shot_id' not in output(root,target)['associations']


def test_plan_with_output_digest_does_not_link_different_bytes(tmp_path):
    target='assets/images/output.png'
    root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1'},'details':{'first_sample':{'output_path':target,'output_sha256':hashlib.sha256(b'other bytes').hexdigest()}}}])
    assert 'shot_id' not in output(root,target)['associations']


def test_plan_with_matching_output_digest_links_the_recorded_shot(tmp_path):
    target='assets/images/output.png'
    root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1'},'details':{'first_sample':{'output_path':target,'output_sha256':hashlib.sha256(b'generated image').hexdigest()}}}])
    assert output(root,target)['associations']['shot_id']=='shot-1'


def test_conflicting_plans_leave_output_unassociated(tmp_path):
    target='assets/images/output.png'
    root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1'},'details':{'first_sample':{'output_path':target}}},{'associations':{'shot_id':'shot-2'},'details':{'first_sample':{'output_path':target}}}])
    item=output(root,target)
    assert 'shot_id' not in item['associations']
    assert item['association_origin']['type']=='conflict'


def test_missing_or_modified_plan_never_supplies_an_association(tmp_path):
    target='assets/images/output.png';root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1'},'details':{'first_sample':{'output_path':target}}}])
    (root/'plan-0.json').write_text('{}')
    assert 'shot_id' not in output(root,target)['associations']


def test_shot_like_filename_does_not_infer_association(tmp_path):
    root=make_project(tmp_path,[])
    assert 'shot_id' not in output(root,'assets/images/E01-A01-C01.png')['associations']


def test_structured_batch_item_links_its_own_output(tmp_path):
    target='assets/video/output.mp4';root=make_project(tmp_path,[{'details':{'items':[{'shot_id':'shot-2','output_path':target}]}}])
    item=output(root,target)
    assert item['associations']['shot_id']=='shot-2'


def test_manifest_shot_metadata_links_the_matching_asset(tmp_path):
    root=make_project(tmp_path,[]);file=root/'assets'/'video'/'clip.mp4';file.parent.mkdir(parents=True);file.write_bytes(b'clip')
    checkpoint={'stage':'assets','status':'in_progress','artifacts':{'asset_manifest':{'assets':[{'id':'asset-1','type':'video','path':'assets/video/clip.mp4','scene_id':'scene-1'}],'metadata':{'short_drama_raw_assets':{'asset-1':{'shot_id':'shot-3'}}}}}}
    (root/'checkpoint_assets.json').write_text(json.dumps(checkpoint))
    item=next(x for x in load_board_state(root)['resources']['items'] if x['id']=='manifest:asset-1')
    assert item['associations']['shot_id']=='shot-3'
    assert item['associations']['scene_id']=='scene-1'


def test_mismatched_manifest_asset_does_not_link_different_current_bytes(tmp_path):
    root=make_project(tmp_path,[]);file=root/'assets'/'video'/'clip.mp4';file.parent.mkdir(parents=True);file.write_bytes(b'new bytes')
    checkpoint={'stage':'assets','status':'in_progress','artifacts':{'asset_manifest':{'assets':[{'id':'asset-1','type':'video','path':'assets/video/clip.mp4','scene_id':'scene-1','sha256':hashlib.sha256(b'old bytes').hexdigest()}],'metadata':{'short_drama_raw_assets':{'asset-1':{'shot_id':'shot-3'}}}}}}
    (root/'checkpoint_assets.json').write_text(json.dumps(checkpoint));sync_generated_resources(root)
    item=next(x for x in load_board_state(root)['resources']['items'] if x.get('automatically_discovered') and x.get('path')=='assets/video/clip.mp4')
    assert 'shot_id' not in item['associations']


def test_duplicate_manifest_asset_id_is_not_used_as_link_evidence(tmp_path):
    root=make_project(tmp_path,[])
    for name in ('one.mp4','two.mp4'):
        file=root/'assets'/'video'/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(name.encode())
    assets=[{'id':'same','type':'video','path':'assets/video/'+name,'scene_id':'scene'} for name in ('one.mp4','two.mp4')]
    checkpoint={'stage':'assets','status':'in_progress','artifacts':{'asset_manifest':{'assets':assets,'metadata':{'short_drama_raw_assets':{'same':{'shot_id':'shot-3'}}}}}}
    (root/'checkpoint_assets.json').write_text(json.dumps(checkpoint));sync_generated_resources(root)
    for item in load_board_state(root)['resources']['items']:
        if item.get('path') in {'assets/video/one.mp4','assets/video/two.mp4'}:
            assert 'shot_id' not in item['associations']


def test_json_resource_with_explicit_shot_id_links_itself(tmp_path):
    root=make_project(tmp_path,[]);file=root/'assets'/'data'/'sample.json';file.parent.mkdir(parents=True)
    file.write_text(json.dumps({'shot_id':'shot-4','new_field':'value'}));sync_generated_resources(root)
    item=next(x for x in load_board_state(root)['resources']['items'] if x.get('path')=='assets/data/sample.json')
    assert item['associations']['shot_id']=='shot-4'
    assert item['association_origin']['type']=='recorded_shot'


def test_conflicting_explicit_shot_fields_do_not_link(tmp_path):
    root=make_project(tmp_path,[]);file=root/'assets'/'data'/'sample.json';file.parent.mkdir(parents=True)
    file.write_text(json.dumps({'shot_id':'shot-4','associations':{'shot_id':'shot-5'}}));sync_generated_resources(root)
    item=next(x for x in load_board_state(root)['resources']['items'] if x.get('path')=='assets/data/sample.json')
    assert 'shot_id' not in item['associations']
    assert item['association_origin']['type']=='conflict'


def test_conflicting_explicit_index_and_record_are_not_projected_as_a_shot(tmp_path):
    root=make_project(tmp_path,[]);file=root/'assets'/'data'/'sample.json';file.parent.mkdir(parents=True)
    raw=json.dumps({'shot_id':'shot-4'}).encode();file.write_bytes(raw)
    upsert_resource(root,{'id':'sample','kind':'asset','media_type':'document','path':'assets/data/sample.json','sha256':hashlib.sha256(raw).hexdigest(),'associations':{'shot_id':'shot-5'}})
    item=next(x for x in load_board_state(root)['resources']['items'] if x['id']=='sample')
    assert 'shot_id' not in item['associations']
    assert item['association_origin']['type']=='conflict'


def test_structured_edit_mapping_links_raw_and_final_outputs(tmp_path):
    root=make_project(tmp_path,[])
    paths=['assets/video/raw.mp4','assets/video/final.mp4']
    for path in paths:
        file=root/path;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(path.encode())
    edit={'episodes':[{'ep':1,'shot_outputs':[{'shot_id':'shot-6','raw_path':paths[0],'output_path':paths[1]}]}]}
    (root/'checkpoint_drama_edit.json').write_text(json.dumps({'stage':'drama_edit','status':'in_progress','artifacts':{'short_drama_edit_decisions':edit}}))
    sync_generated_resources(root)
    items=load_board_state(root)['resources']['items']
    for path in paths:
        item=next(x for x in items if x.get('path')==path)
        assert item['associations']['shot_id']=='shot-6'
        assert item['association_origin']['type']=='edit_mapping'


def test_unique_structured_report_membership_enables_report_view(tmp_path):
    root=make_project(tmp_path,[])
    report={'title':'shot report','shots':[{'shot_id':'shot-7'}]}
    upsert_resource(root,{'id':'report','kind':'shot_review','stage':'visual_design','details':report,'associations':{'report_id':'report-7'}})
    file=root/'assets'/'data'/'sample.json';file.parent.mkdir(parents=True)
    file.write_text(json.dumps({'shot_id':'shot-7'}));sync_generated_resources(root)
    item=next(x for x in load_board_state(root)['resources']['items'] if x.get('path')=='assets/data/sample.json')
    assert item['associations']=={'shot_id':'shot-7','report_id':'report-7'}
    upsert_resource(root,{'id':'report-2','kind':'shot_review','stage':'visual_design','details':report,'associations':{'report_id':'report-8'}})
    item=next(x for x in load_board_state(root)['resources']['items'] if x.get('path')=='assets/data/sample.json')
    assert item['associations']=={'shot_id':'shot-7'}


def test_conflicting_report_links_do_not_pick_a_report(tmp_path):
    target='assets/images/output.png'
    root=make_project(tmp_path,[{'associations':{'shot_id':'shot-1','report_id':'report-1'},'details':{'first_sample':{'output_path':target}}},{'associations':{'shot_id':'shot-1','report_id':'report-2'},'details':{'first_sample':{'output_path':target}}}])
    upsert_resource(root,{'id':'report','kind':'shot_review','stage':'visual_design','details':{'shots':[{'shot_id':'shot-1'}]},'associations':{'report_id':'report-1'}})
    item=output(root,target)
    assert item['associations']=={'shot_id':'shot-1'}
    assert item['association_origin']['report_conflict'] is True


def test_record_with_non_object_association_origin_does_not_break_state(tmp_path):
    root=make_project(tmp_path,[])
    upsert_resource(root,{'id':'item','kind':'review','details':{},'associations':{},'association_origin':'legacy'})
    assert any(x['id']=='item' for x in load_board_state(root)['resources']['items'])
