import json
from pathlib import Path
from lib.project_resource_archive import archive_project_history, project_resource_history, archive_resource_index
from lib.shared_resource_catalog import SharedResourceCatalog


def test_history_checkpoints_and_resource_index_use_unified_archive(tmp_path):
    p=tmp_path/'project'; (p/'history').mkdir(parents=True)
    old={'stage':'characters','timestamp':'2026-01-01T00:00:00Z','artifacts':{'short_drama_characters':{'characters':[{'id':'C01','name':'旧人物','outfits':[{'outfit_id':'coat','label':'旧衣'}]}]}}}
    (p/'history'/'checkpoint.json').write_text(json.dumps(old,ensure_ascii=False))
    c=SharedResourceCatalog(tmp_path); archive_project_history(p,c)
    history=project_resource_history(p,c,'character','C01')
    assert history[0]['data']['name']=='旧人物'
    outfits=project_resource_history(p,c,'outfit','coat','C01')
    assert outfits[0]['data']['label']=='旧衣'
    assert list((c.root/'archive'/'projects'/'project'/'checkpoints').glob('*.json'))
    index={'version':1,'items':[{'id':'resource-a','title':'旧素材'}]}; archive_resource_index(p,c,index)
    assert project_resource_history(p,c,'other','resource-a')[0]['data']['title']=='旧素材'


def test_historical_character_image_is_archived_and_identity_checked(tmp_path):
    import hashlib
    from lib.project_resource_archive import project_history_media
    p=tmp_path/'project'; (p/'history').mkdir(parents=True)
    image=p/'assets/images/characters/C01/front.png'; image.parent.mkdir(parents=True); image.write_bytes(b'old-image')
    digest=hashlib.sha256(image.read_bytes()).hexdigest()
    old={'stage':'characters','timestamp':'2026-01-01T00:00:00Z','artifacts':{'short_drama_characters':{'characters':[{'id':'C01','name':'甲'}]},'short_drama_reference_assets':{'character_references':[{'character_id':'C01','shared_portraits':{'portrait_front':{'path':'assets/images/characters/C01/front.png','sha256':digest}}}]}}}
    (p/'history'/'checkpoint.json').write_text(json.dumps(old))
    c=SharedResourceCatalog(tmp_path); archive_project_history(p,c)
    row=project_resource_history(p,c,'character','C01')[0]
    image.unlink()
    assert project_history_media(p,c,'character','C01',None,row['snapshot'],digest)==b'old-image'
    import pytest
    with pytest.raises(ValueError): project_history_media(p,c,'character','C02',None,row['snapshot'],digest)


def test_existing_projects_are_backfilled_without_touching_sources(tmp_path):
    from lib.project_resource_archive import archive_all_projects
    p=tmp_path/'one'; (p/'history').mkdir(parents=True)
    snapshot={'stage':'characters','artifacts':{'short_drama_characters':{'characters':[{'id':'C01','name':'甲'}]}}}
    source=p/'history'/'old.json'; source.write_text(json.dumps(snapshot)); before=source.read_bytes()
    (p/'resource-index.json').write_text(json.dumps({'version':1,'items':[{'id':'r','title':'素材'}]}))
    archive_all_projects(tmp_path)
    c=SharedResourceCatalog(tmp_path)
    assert project_resource_history(p,c,'character','C01')[0]['data']['name']=='甲'
    assert project_resource_history(p,c,'other','r')[0]['data']['title']=='素材'
    assert source.read_bytes()==before


def test_missing_first_reference_does_not_hide_later_valid_copy(tmp_path):
    import hashlib
    p=tmp_path/'project'; (p/'history').mkdir(parents=True); (p/'image.png').write_bytes(b'asset')
    digest=hashlib.sha256(b'asset').hexdigest()
    snapshot={'stage':'characters','artifacts':{'short_drama_reference_assets':{'items':[{'path':'gone.png','sha256':digest},{'path':'image.png','sha256':digest}]}}}
    (p/'history'/'old.json').write_text(json.dumps(snapshot))
    c=SharedResourceCatalog(tmp_path); issues=archive_project_history(p,c)
    assert (c.root/'archive'/'media'/digest).read_bytes()==b'asset'
    assert not issues


def test_resource_updates_keep_prior_bytes_and_hide_current_from_history(tmp_path):
    import hashlib
    from backlot.resources import upsert_resource
    p=tmp_path/'project'; p.mkdir(); image=p/'image.png'; image.write_bytes(b'first')
    first=hashlib.sha256(b'first').hexdigest(); second=hashlib.sha256(b'second').hexdigest()
    upsert_resource(p,{'id':'asset','kind':'asset','media_type':'image','path':'image.png','sha256':first})
    image.write_bytes(b'second')
    upsert_resource(p,{'id':'asset','kind':'asset','media_type':'image','path':'image.png','sha256':second})
    c=SharedResourceCatalog(tmp_path); current=json.loads((p/'resource-index.json').read_text())
    history=project_resource_history(p,c,'other','asset',current=current)
    assert len(history)==1 and history[0]['data']['sha256']==first
    assert (c.root/'archive'/'media'/first).read_bytes()==b'first'


def test_checkpoint_artifact_pointer_is_resolved_from_verified_archive(tmp_path):
    import hashlib
    p=tmp_path/'project'; (p/'history').mkdir(parents=True); (p/'artifacts').mkdir()
    payload=json.dumps({'characters':[{'id':'C01','name':'旧人物'}]}).encode(); source=p/'artifacts'/'old.json'; source.write_bytes(payload)
    digest=hashlib.sha256(payload).hexdigest()
    checkpoint={'stage':'characters','artifacts':{'short_drama_characters':{'path':'artifacts/old.json','sha256':digest}}}
    (p/'history'/'checkpoint.json').write_text(json.dumps(checkpoint)); c=SharedResourceCatalog(tmp_path)
    archive_project_history(p,c); source.unlink()
    assert project_resource_history(p,c,'character','C01')[0]['data']['name']=='旧人物'


def test_missing_history_produces_actionable_local_report(tmp_path):
    from lib.project_resource_archive import archive_all_projects
    p=tmp_path/'project'; (p/'history').mkdir(parents=True)
    snapshot={'stage':'characters','artifacts':{'short_drama_reference_assets':{'items':[{'path':'assets/missing.png','sha256':'a'*64}]}}}
    (p/'history'/'old.json').write_text(json.dumps(snapshot)); issues=archive_all_projects(tmp_path)
    assert issues[0]['project_id']=='project'
    assert issues[0]['paths']==['assets/missing.png']
    report=json.loads((tmp_path/'_shared_resources'/'archive'/'diagnostics.json').read_text())
    assert report['issues'][0]['paths']==['assets/missing.png']
