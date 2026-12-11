import json
import hashlib

from backlot.state import load_board_state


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
