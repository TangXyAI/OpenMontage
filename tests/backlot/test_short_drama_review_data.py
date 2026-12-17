import json
import hashlib
import pytest

from backlot.state import load_board_state
from backlot.resources import upsert_resource


def test_short_drama_checkpoint_exposes_only_its_bound_review_data(tmp_path):
    project=tmp_path/'drama';project.mkdir()
    (project/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    (project/'plan.json').write_text(json.dumps({'shots':[{'id':'E01-C01'}],'cost':2}))
    (tmp_path/'outside.json').write_text(json.dumps({'secret':'not a project file'}))
    digest=hashlib.sha256((project/'plan.json').read_bytes()).hexdigest()
    checkpoint={'stage':'assets','status':'awaiting_human','artifacts':{'asset_manifest':{'assets':[]}},
                'metadata':{'review_artifacts':{'shot_batch_plan':{'path':'plan.json','sha256':digest},'outside':{'path':'../outside.json','sha256':digest}}}}
    (project/'checkpoint_assets.json').write_text(json.dumps(checkpoint))
    stage=next(x for x in load_board_state(project)['stages'] if x['name']=='assets')
    assert stage['review_artifacts']['shot_batch_plan']['shots'][0]['id']=='E01-C01'
    assert 'outside' not in stage['review_artifacts']
    (project/'plan.json').write_text('{}')
    stage=next(x for x in load_board_state(project)['stages'] if x['name']=='assets')
    assert 'shot_batch_plan' not in stage['review_artifacts']
    assert 'shot_batch_plan' in stage['unavailable_review_artifacts']


def test_script_stage_excludes_legacy_art_check(tmp_path):
    project=tmp_path/'drama';project.mkdir()
    (project/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    review=project/'review.json'
    review.write_text(json.dumps({'checks':[{'id':'refs-scenes','ok':True},{'id':'outline-references','ok':True}]}))
    digest=hashlib.sha256(review.read_bytes()).hexdigest()
    (project/'checkpoint_drama_script.json').write_text(json.dumps({'stage':'drama_script','status':'in_progress','artifacts':{},'metadata':{'review_artifacts':{'quality_checks':{'path':'review.json','sha256':digest}}}}))
    stage=next(x for x in load_board_state(project)['stages'] if x['name']=='drama_script')
    assert [x['id'] for x in stage['review_artifacts']['quality_checks']['checks']]==['outline-references']


@pytest.mark.parametrize('name,contents,media_type', [
    ('note.md', b'# Review', 'document'),
    ('diagram.svg', b'<svg xmlns="http://www.w3.org/2000/svg"/>', 'image'),
    ('sample.png', b'PNG sample', 'image'),
    ('report.html', b'<html>review</html>', 'document'),
])
def test_verified_non_json_review_files_are_available(tmp_path, name, contents, media_type):
    project=tmp_path/'drama';project.mkdir()
    (project/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    file=project/name;file.write_bytes(contents)
    digest=hashlib.sha256(contents).hexdigest()
    (project/'checkpoint_visual_design.json').write_text(json.dumps({'stage':'visual_design','status':'in_progress','artifacts':{},'metadata':{'review_artifacts':{'example':{'path':name,'sha256':digest}}}}))
    state=load_board_state(project);stage=next(x for x in state['stages'] if x['name']=='visual_design')
    assert 'example' not in stage['unavailable_review_artifacts']
    assert stage['review_artifacts']['example']['_review_file']=={'path':name,'sha256':digest,'media_type':media_type}
    resource=next(x for x in state['resources']['items'] if x['id']=='review:visual_design:example')
    assert resource['path']==name and resource['availability']=='available'
    upsert_resource(project, {'id':'explicit', 'title':'已关联审阅资料', 'media_type':media_type, 'review_ref':{'stage':'visual_design','key':'example'}})
    state=load_board_state(project)
    resource=next(x for x in state['resources']['items'] if x['id']=='explicit')
    assert resource['path']==name and resource['availability']=='available'
    file.write_bytes(contents+b' changed')
    stage=next(x for x in load_board_state(project)['stages'] if x['name']=='visual_design')
    assert 'example' in stage['unavailable_review_artifacts']


def test_untitled_compatibility_evidence_is_exposed_as_a_resource(tmp_path):
    project=tmp_path/'drama';project.mkdir()
    (project/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    evidence={'baseline_path':'assets/identity.png','baseline_sha256':'b'*64,'source_style_checkpoint':{'path':'history/checkpoint.json','sha256':'c'*64}}
    file=project/'compatibility-review.json';file.write_text(json.dumps(evidence))
    digest=hashlib.sha256(file.read_bytes()).hexdigest()
    (project/'checkpoint_visual_design.json').write_text(json.dumps({'stage':'visual_design','status':'in_progress','artifacts':{},'metadata':{'review_artifacts':{'evidence':{'path':file.name,'sha256':digest}}}}))
    state=load_board_state(project)
    item=next(x for x in state['resources']['items'] if x['id']=='review:visual_design:evidence')
    assert item['title']=='compatibility-review'
    assert item['details']==evidence
