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
