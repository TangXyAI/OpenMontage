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
