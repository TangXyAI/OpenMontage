import json
from pathlib import Path
import pytest

from lib.shared_resource_catalog import SharedResourceCatalog
from lib.shared_resource_migration import migrate_project
from lib.shared_resource_bindings import bind_project_resource, read_links, assert_current_shared_bindings


def project(root, name):
    p = root / name
    (p / 'artifacts').mkdir(parents=True)
    (p / 'artifacts' / 'short_drama_outline.json').write_text(json.dumps({'scenes':[{'id':'S01','name':'庭院'}], 'props':[{'id':'P01','name':'信'}]}))
    (p / 'artifacts' / 'short_drama_characters.json').write_text(json.dumps({'characters':[{'id':'C01','name':'甲','outfits':[{'outfit_id':'coat','label':'外套'}]}, {'id':'C02','name':'乙','outfits':[{'outfit_id':'coat','label':'外套'}]}]}))
    return p


def test_migration_is_idempotent_and_preserves_sources(tmp_path):
    p = project(tmp_path, 'a'); c = SharedResourceCatalog(tmp_path)
    source = (p / 'artifacts' / 'short_drama_outline.json').read_bytes()
    migrate_project(p, c); before = read_links(p); migrate_project(p, c)
    assert read_links(p) == before
    assert len(before) == 4
    assert (p / 'artifacts' / 'short_drama_outline.json').read_bytes() == source


def test_same_names_do_not_merge_without_explicit_binding(tmp_path):
    a = project(tmp_path, 'a'); b = project(tmp_path, 'b'); c = SharedResourceCatalog(tmp_path)
    migrate_project(a, c); migrate_project(b, c)
    aa = read_links(a); bb = read_links(b)
    assert aa[0]['shared_id'] != bb[0]['shared_id']
    assert aa[2]['shared_id'] != aa[3]['shared_id']
    target = c.get_current(aa[0]['shared_id'])
    bind_project_resource(b, bb[0]['local_ref'], target['id'], bb[0]['revision'], c)
    assert read_links(b)[0]['shared_id'] == target['id']


def test_changed_resource_makes_binding_stale(tmp_path):
    p = project(tmp_path, 'a'); c = SharedResourceCatalog(tmp_path)
    migrate_project(p, c); link = read_links(p)[0]
    assert_current_shared_bindings(p, [link], c)
    old = c.get_current(link['shared_id']); c.put_current({**old, 'name':'新庭院'}, old['revision'])
    with pytest.raises(ValueError, match='过期'):
        assert_current_shared_bindings(p, [link], c)


def test_project_source_change_stales_prior_approval(tmp_path):
    p = project(tmp_path, 'a'); c = SharedResourceCatalog(tmp_path)
    migrate_project(p, c)
    path = p / 'artifacts' / 'short_drama_outline.json'
    value = json.loads(path.read_text()); value['scenes'][0]['name'] = '花园'; path.write_text(json.dumps(value))
    migrate_project(p, c)
    link = read_links(p)[0]
    assert c.get_current(link['shared_id'])['data']['name'] == '花园'
    with pytest.raises(ValueError, match='过期'):
        assert_current_shared_bindings(p, [link], c)


def test_narrative_consumption_rejects_stale_wardrobe(tmp_path):
    from lib.narrative_assets import NarrativeAssets
    p=project(tmp_path,'a'); c=SharedResourceCatalog(tmp_path); migrate_project(p,c)
    link=next(x for x in read_links(p) if x['local_ref']=={'kind':'wardrobe','character_id':'C01','id':'coat'})
    item=c.get_current(link['shared_id']); c.put_current({**item,'data':{'label':'新衣'}},item['revision'])
    assets=NarrativeAssets(p)
    asset={'kind':'character','entity_id':'C01','metadata':{'wardrobe':{'character_id':'C01','outfit_id':'coat'}}}
    with pytest.raises(ValueError, match='过期'):
        assets.assert_asset_current(asset)
    assets.assert_asset_current({'kind':'character','entity_id':'C02','metadata':{'wardrobe':{'character_id':'C02','outfit_id':'coat'}}})


def test_art_props_and_duplicate_scene_diagnostics(tmp_path):
    p=project(tmp_path,'a'); c=SharedResourceCatalog(tmp_path)
    art={'scenes':[{'id':'S01','name':'甲'},{'id':'S01','name':'乙'}], 'props':[{'id':'P02','name':'印章','states':[{'name':'破损'}]}]}
    (p/'artifacts'/'short_drama_art.json').write_text(json.dumps(art))
    result=migrate_project(p,c)
    assert any(x['reason']=='资源登记冲突，待确认' and x['local_ref']['id']=='S01' for x in result['diagnostics'])
    prop=next(x for x in c.list_current() if x['kind']=='prop' and x['data']['id']=='P02')
    assert prop['data']['states'][0]['name']=='破损'


def test_reapproval_requires_explicit_matching_checkpoint(tmp_path):
    from lib.shared_resource_migration import approve_project_bindings
    a=project(tmp_path,'a'); b=project(tmp_path,'b'); c=SharedResourceCatalog(tmp_path)
    migrate_project(a,c); migrate_project(b,c)
    x=read_links(a)[0]; y=read_links(b)[0]
    bind_project_resource(b,y['local_ref'],x['shared_id'],y['revision'],c)
    outline=json.loads((b/'artifacts'/'short_drama_outline.json').read_text())
    checkpoint={'human_approved':False, 'status':'completed', 'artifacts':{'short_drama_outline':outline}}
    assert approve_project_bindings(b,c,checkpoint)==0
    checkpoint['human_approved']=True
    assert approve_project_bindings(b,c,checkpoint)>0
    link=read_links(b)[0]
    assert_current_shared_bindings(b,[link],c)


def test_unverified_wardrobe_anchor_does_not_enter_public_media(tmp_path):
    import hashlib
    p=project(tmp_path,'a'); d=p/'assets'/'images'/'characters'/'C02'; d.mkdir(parents=True)
    image=d/'portrait.png'; image.write_bytes(b'other-character')
    refs={'character_references':[{'character_id':'C01','reference_layout':'shared_identity_ghost_v1','outfits':[{'outfit_id':'coat','variants':[{'anchor_path':'assets/images/characters/C02/portrait.png','anchor_sha256':hashlib.sha256(image.read_bytes()).hexdigest()}]}]}]}
    (p/'artifacts'/'short_drama_reference_assets.json').write_text(json.dumps(refs))
    c=SharedResourceCatalog(tmp_path); migrate_project(p,c)
    link=next(x for x in read_links(p) if x['local_ref']=={'kind':'wardrobe','character_id':'C01','id':'coat'})
    assert c.get_current(link['shared_id'])['media'] == []


def test_materialize_shared_media_keeps_immutable_project_copy(tmp_path):
    import hashlib
    from lib.shared_resource_bindings import materialize_for_project
    p=project(tmp_path,'a'); c=SharedResourceCatalog(tmp_path)
    image=p/'source.png'; image.write_bytes(b'image-bytes'); digest=hashlib.sha256(image.read_bytes()).hexdigest()
    c.store_media(p,'source.png',digest)
    migrate_project(p,c); link=read_links(p)[0]; item=c.get_current(link['shared_id'])
    item=c.put_current({**item,'media':[{'digest':digest}]},item['revision'])
    material=materialize_for_project(p,c,item['id'],digest)
    assert (p/material['path']).read_bytes()==b'image-bytes'
    with pytest.raises(ValueError): materialize_for_project(p,c,item['id'],'0'*64)
