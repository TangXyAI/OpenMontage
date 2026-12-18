import hashlib
import json
import pytest
from concurrent.futures import ThreadPoolExecutor

from backlot.resources import read_resources, upsert_resource, sync_generated_resources


def test_registered_resources_and_integrity(tmp_path):
    (tmp_path / 'image.png').write_bytes(b'image')
    digest = hashlib.sha256(b'image').hexdigest()
    upsert_resource(tmp_path, {'id': 'new', 'kind': 'asset', 'title': 'New', 'stage': 'assets', 'media_type': 'image', 'path': 'image.png', 'sha256': digest, 'associations': {'shot_id': 'shot-2'}})
    upsert_resource(tmp_path, {'id': 'bad', 'kind': 'asset', 'title': 'Bad', 'stage': 'assets', 'media_type': 'image', 'path': '../outside', 'associations': {}})
    items = {item['id']: item for item in read_resources(tmp_path, [], {})['items']}
    assert items['new']['availability'] == 'available'
    assert items['new']['associations']['shot_id'] == 'shot-2'
    assert items['new']['status'] == '未知（未验证审批）'
    assert items['bad']['availability'] == 'unavailable'
    assert not items['bad'].get('path')
    (tmp_path / 'image.png').write_bytes(b'changed')
    assert read_resources(tmp_path, [], {})['items'][0]['availability'] == 'unavailable'
    assert read_resources(tmp_path, [], {})['items'][0]['status'] == '未知（资源不可验证）'


def test_legacy_review_and_manifest_are_preserved_on_bad_index(tmp_path):
    (tmp_path / 'asset.png').write_bytes(b'asset')
    digest = hashlib.sha256(b'asset').hexdigest()
    (tmp_path / 'resource-index.json').write_text(json.dumps({'version': 99, 'items': []}))
    stages = [{'name': 'visual_design', 'review_artifacts': {'sample': {'title': 'Sample', 'path': 'asset.png', 'sha256': digest, 'approved': False}}}]
    state = read_resources(tmp_path, stages, {'asset_manifest': {'assets': [{'id': 'a', 'type': 'image', 'path': 'asset.png'}]}})
    assert state['issues']
    assert any(item['title'] == 'Sample' and item['availability'] == 'available' for item in state['items'])
    assert any(item['id'] == 'manifest:a' for item in state['items'])


def test_explicit_review_association_keeps_verified_legacy_status(tmp_path):
    (tmp_path / 'sample.png').write_bytes(b'image')
    digest = hashlib.sha256(b'image').hexdigest()
    stage = {'name': 'visual_design', 'review_artifacts': {'sample': {'title': 'Old sample', 'path': 'sample.png', 'sha256': digest, 'status': '待审阅', 'approved': False}}}
    upsert_resource(tmp_path, {'id': 'sample', 'review_ref': {'stage': 'visual_design', 'key': 'sample'}, 'media_type': 'image', 'associations': {'shot_id': 'shot-1'}})
    result = read_resources(tmp_path, [stage], {})['items']
    assert len(result) == 1
    assert result[0]['associations'] == {'shot_id': 'shot-1'}
    assert result[0]['status'] == '待审阅'
    assert result[0]['availability'] == 'available'
    stage['review_artifacts'] = {}
    result = read_resources(tmp_path, [stage], {})['items'][0]
    assert result['availability'] == 'unavailable'
    assert 'path' not in result


def test_malformed_index_and_unbound_review_cannot_break_state_or_show_media(tmp_path):
    (tmp_path / 'image.png').write_bytes(b'image')
    data = {'version': 1, 'items': [
        {'id': 'malformed', 'review_ref': {'stage': [], 'key': 'sample'}},
        {'id': 'unbound', 'path': 'image.png', 'media_type': 'image', 'review_ref': {'stage': 'visual_design', 'key': 'plan'}},
    ]}
    (tmp_path / 'resource-index.json').write_text(json.dumps(data))
    result = read_resources(tmp_path, [{'name': 'visual_design', 'review_artifacts': {'plan': {'title': 'Plan'}}}], {})
    assert result['issues']
    assert result['items'][0]['availability'] == 'unavailable'
    assert 'path' not in result['items'][0]


def test_concurrent_updates_preserve_all_records(tmp_path):
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(lambda number: upsert_resource(tmp_path, {'id': str(number)}), range(30)))
    assert len(json.loads((tmp_path / 'resource-index.json').read_text())['items']) == 30


def test_rejected_digest_does_not_inherit_approval(tmp_path):
    (tmp_path / 'sample.png').write_bytes(b'image')
    digest = hashlib.sha256(b'image').hexdigest()
    stage = {'name': 'visual_design', 'review_artifacts': {
        'sample': {'title': 'Sample', 'path': 'sample.png', 'sha256': digest, 'approved': True, 'status': '已批准'},
        'approval': {'user_approved': True, 'image': {'sha256': digest}},
        'rejection': {'user_approved': False, 'image': {'sha256': digest}},
    }}
    upsert_resource(tmp_path, {'id': 'sample', 'media_type': 'image', 'review_ref': {'stage': 'visual_design', 'key': 'sample'}})
    assert read_resources(tmp_path, [stage], {})['items'][0]['status'] == '未知（未验证审批）'
    assert read_resources(tmp_path, [stage], {})['items'][0]['approval_verified'] is False
    stage['review_artifacts']['approval']['approved_at'] = '2026-12-17T10:00:00Z'
    stage['review_artifacts']['rejection']['rejected_at'] = '2026-12-17T09:00:00Z'
    assert read_resources(tmp_path, [stage], {})['items'][0]['status'] == '已批准'
    assert read_resources(tmp_path, [stage], {})['items'][0]['approval_verified'] is True


def test_new_generated_media_is_registered_without_producer_changes(tmp_path):
    media = tmp_path / 'assets' / 'images' / 'new' / 'fresh.png'
    media.parent.mkdir(parents=True)
    media.write_bytes(b'generated image')
    sync_generated_resources(tmp_path)
    data = json.loads((tmp_path / 'resource-index.json').read_text())
    record = next(item for item in data['items'] if item.get('path') == 'assets/images/new/fresh.png')
    assert record['sha256'] == hashlib.sha256(b'generated image').hexdigest()
    items = read_resources(tmp_path, [], {})['items']
    assert next(item for item in items if item['id'] == record['id'])['availability'] == 'available'
    assert record['associations'] == {}
    media.write_bytes(b'new version')
    sync_generated_resources(tmp_path)
    records = json.loads((tmp_path / 'resource-index.json').read_text())['items']
    assert len(records) == 1
    assert records[0]['sha256'] == hashlib.sha256(b'new version').hexdigest()
    media.unlink()
    sync_generated_resources(tmp_path)
    assert json.loads((tmp_path / 'resource-index.json').read_text())['items'] == []


def test_automatic_resources_do_not_duplicate_registered_records(tmp_path):
    media = tmp_path / 'assets' / 'images' / 'fresh.png'
    media.parent.mkdir(parents=True)
    media.write_bytes(b'image')
    digest = hashlib.sha256(b'image').hexdigest()
    upsert_resource(tmp_path, {'id': 'explicit', 'title': '已有记录', 'path': 'assets/images/fresh.png', 'sha256': digest, 'media_type': 'image'})
    sync_generated_resources(tmp_path)
    items = read_resources(tmp_path, [], {})['items']
    assert [item['id'] for item in items if item.get('path') == 'assets/images/fresh.png'] == ['explicit']
    media.write_bytes(b'new generation')
    sync_generated_resources(tmp_path)
    items = [item for item in read_resources(tmp_path, [], {})['items'] if item.get('path') == 'assets/images/fresh.png']
    assert len(items) == 2
    assert next(item for item in items if item['id'] == 'explicit')['availability'] == 'unavailable'
    assert next(item for item in items if item.get('automatically_discovered'))['availability'] == 'available'


@pytest.mark.parametrize('value',[{'new_field':{'flag':False,'count':0,'list':['一','二']}},[{'new_field':'新值'},False,0],0,False,None])
def test_automatically_registered_json_exposes_unknown_fields(tmp_path, value):
    file=tmp_path/'assets'/'data'/'new-resource.json'
    file.parent.mkdir(parents=True)
    file.write_text(json.dumps(value,ensure_ascii=False))
    sync_generated_resources(tmp_path)
    item=next(x for x in read_resources(tmp_path,[],{})['items'] if x.get('path')=='assets/data/new-resource.json')
    assert item['details']==(value if isinstance(value,dict) else {'value':value})
    assert item['availability']=='available'


def test_auto_registration_does_not_follow_external_symlinks_or_clobber_bad_index(tmp_path):
    media = tmp_path / 'assets' / 'images'
    media.mkdir(parents=True)
    outside = tmp_path.parent / (tmp_path.name + '-outside.png')
    outside.write_bytes(b'outside')
    try:
        (media / 'escape.png').symlink_to(outside)
        (tmp_path / 'resource-index.json').write_text('{broken')
        sync_generated_resources(tmp_path)
        assert (tmp_path / 'resource-index.json').read_text() == '{broken'
        (tmp_path / 'resource-index.json').unlink()
        sync_generated_resources(tmp_path)
        assert not any(item.get('path') == 'assets/images/escape.png' for item in read_resources(tmp_path, [], {})['items'])
    finally:
        outside.unlink()


def test_verified_review_exposes_explicit_character_association_without_guessing(tmp_path):
    image=tmp_path/'assets/images/characters/C01/anchor.png'; image.parent.mkdir(parents=True); image.write_bytes(b'image')
    digest=hashlib.sha256(b'image').hexdigest()
    stage={'name':'visual_design','review_artifacts':{'sample':{'title':'参考图','path':'assets/images/characters/C01/anchor.png','sha256':digest,'character_id':'C01'}}}
    upsert_resource(tmp_path,{'id':'sample','media_type':'image','review_ref':{'stage':'visual_design','key':'sample'},'associations':{'shot_id':'shot-1'}})
    record=next(x for x in read_resources(tmp_path,[stage],{})['items'] if x['id']=='sample')
    assert record['associations']['character_id']=='C01'
    assert record['associations']['shot_id']=='shot-1'


def test_conflicting_character_identity_is_not_promoted(tmp_path):
    image=tmp_path/'assets/images/characters/C01/anchor.png'; image.parent.mkdir(parents=True); image.write_bytes(b'image')
    digest=hashlib.sha256(b'image').hexdigest()
    stage={'name':'visual_design','review_artifacts':{'sample':{'title':'参考图','path':'assets/images/characters/C01/anchor.png','sha256':digest,'character_id':'C01'}}}
    upsert_resource(tmp_path,{'id':'sample','media_type':'image','review_ref':{'stage':'visual_design','key':'sample'},'associations':{'shot_id':'shot-1','character_id':'C02'}})
    state=read_resources(tmp_path,[stage],{})
    record=next(x for x in state['items'] if x['id']=='sample')
    assert 'character_id' not in record['associations']
    assert any('关联冲突' in issue for issue in state['issues'])
