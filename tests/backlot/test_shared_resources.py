import json
from pathlib import Path
from lib.shared_resource_catalog import SharedResourceCatalog
from lib.shared_resource_migration import migrate_project
from backlot.shared_resources import build_resource_view


def test_projection_keeps_missing_characters_and_five_roles(tmp_path):
    p = tmp_path / 'a'; (p / 'artifacts').mkdir(parents=True)
    characters = {'characters':[{'id':'C01','name':'甲','importance':'lead','outfits':[{'outfit_id':'o','label':'衣服'}]}, {'id':'C02','name':'乙','outfits':[]}]}
    refs = {'character_references':[{'character_id':'C01','reference_layout':'shared_identity_ghost_v1','shared_portraits':{'portrait_front':{'role':'portrait_front'}},'outfits':[{'outfit_id':'o','variants':[{'views':[{'role':'full_body_front_headless'}]}]}]}]}
    (p/'artifacts'/'short_drama_characters.json').write_text(json.dumps(characters))
    catalog=SharedResourceCatalog(tmp_path); migrate_project(p,catalog)
    state={'artifacts':{'short_drama_characters':characters,'short_drama_reference_assets':refs},'resources':{'items':[{'id':'unknown'}]}}
    view=build_resource_view(p,state,catalog)
    assert [x['name'] for x in view['characters']] == ['甲','乙']
    outfit=view['characters'][0]['outfits'][0]
    assert [v['role'] for v in outfit['views']] == ['portrait_front','portrait_side','full_body_front_headless','full_body_side_headless','full_body_back_headed']
    assert all(v['path'] is None for v in outfit['views'])
    assert view['other'] == [{'id':'unknown'}]


def test_replay_uses_recorded_revision_or_unverified(tmp_path):
    from datetime import datetime, timezone
    p=tmp_path/'a'; (p/'artifacts').mkdir(parents=True)
    (p/'artifacts'/'short_drama_outline.json').write_text(json.dumps({'scenes':[{'id':'S01','name':'旧景'}]}))
    catalog=SharedResourceCatalog(tmp_path); migrate_project(p,catalog)
    at=datetime.now(timezone.utc).isoformat()
    current=catalog.list_current()[0]
    catalog.put_current({**current,'data':{'id':'S01','name':'新景'}},current['revision'])
    past=build_resource_view(p,{'artifacts':{}},catalog,at)
    assert [x['name'] for x in past['scenes']] == ['旧景']
    assert build_resource_view(p,{'artifacts':{}},catalog)['scenes'][0]['name'] == '新景'


def test_character_images_never_escape_character_directory(tmp_path):
    import hashlib
    p=tmp_path/'a'; (p/'artifacts').mkdir(parents=True)
    for cid in ('C01','C02'):
        d=p/'assets'/'images'/'characters'/cid; d.mkdir(parents=True); (d/'p.png').write_bytes(cid.encode())
    digest=hashlib.sha256(b'C02').hexdigest()
    chars={'characters':[{'id':'C01','name':'甲','outfits':[]}]}
    refs={'character_references':[{'character_id':'C01','shared_portraits':{'portrait_front':{'path':'assets/images/characters/C02/p.png','sha256':digest}}}]}
    result=build_resource_view(p,{'artifacts':{'short_drama_characters':chars,'short_drama_reference_assets':refs}},SharedResourceCatalog(tmp_path))
    assert result['characters'][0]['portrait'] is None


def test_replaced_unreferenced_resource_is_not_shown_as_current(tmp_path):
    from lib.shared_resource_bindings import read_links, bind_project_resource
    def make(name):
        p=tmp_path/name; (p/'artifacts').mkdir(parents=True)
        (p/'artifacts'/'short_drama_outline.json').write_text(json.dumps({'props':[{'id':'P01','name':'印章'}]}))
        return p
    a=make('a'); b=make('b'); catalog=SharedResourceCatalog(tmp_path)
    migrate_project(a,catalog); migrate_project(b,catalog)
    old=read_links(b)[0]; source=read_links(a)[0]
    bind_project_resource(b,old['local_ref'],source['shared_id'],old['revision'],catalog)
    view=build_resource_view(b,{'artifacts':{}},catalog)
    assert [x['id'] for x in view['props']] == [source['shared_id']]
    assert catalog.get_revision(old['shared_id'],old['revision']) is not None


def test_unreadable_registered_resource_remains_visible(tmp_path):
    p=tmp_path/'a'; (p/'artifacts').mkdir(parents=True)
    (p/'artifacts'/'short_drama_outline.json').write_text(json.dumps({'props':[{'id':'P01','name':'印章'}]}))
    catalog=SharedResourceCatalog(tmp_path); migrate_project(p,catalog)
    item=catalog.list_current()[0]
    (catalog.root/'objects'/item['id']/'revisions'/(item['revision']+'.json')).unlink()
    view=build_resource_view(p,{'artifacts':{}},catalog)
    assert any(x.get('status')=='资源不可用' for x in view['other'])
    assert any('不可用' in x['reason'] for x in view['diagnostics'] if isinstance(x,dict))
