from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest

from lib.shared_resource_catalog import SharedResourceCatalog, RevisionConflict, InvalidMedia


def test_current_replacement_archives_exact_old_bytes(tmp_path):
    c = SharedResourceCatalog(tmp_path)
    item = {"id": str(uuid4()), "kind": "scene", "name": "庭院"}
    first = c.put_current(item, None)
    second = c.put_current({**item, "name": "花园"}, first["revision"])
    assert c.get_current(item["id"])["name"] == "花园"
    assert c.get_revision(item["id"], first["revision"])["name"] == "庭院"
    assert second["revision"] != first["revision"]


def test_concurrent_writers_publish_one_revision(tmp_path):
    c = SharedResourceCatalog(tmp_path)
    item = {"id": str(uuid4()), "kind": "prop", "name": "信"}
    first = c.put_current(item, None)
    def write(name):
        try:
            return c.put_current({**item, "name": name}, first["revision"])
        except RevisionConflict:
            return None
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(write, ["甲", "乙"]))
    assert sum(x is not None for x in results) == 1
    assert c.get_revision(item["id"], first["revision"])["name"] == "信"


def test_media_path_rejects_traversal_symlink_and_hash_mismatch(tmp_path):
    c = SharedResourceCatalog(tmp_path)
    source = tmp_path / 'project'
    source.mkdir()
    (source / 'image').write_bytes(b'picture')
    (source / 'link').symlink_to(source / 'image')
    for name in ('../outside', 'link'):
        with pytest.raises(InvalidMedia):
            c.store_media(source, name, '0' * 64)
    with pytest.raises(InvalidMedia):
        c.store_media(source, 'image', '0' * 64)


def test_interrupted_index_write_preserves_current(tmp_path, monkeypatch):
    import lib.shared_resource_catalog as module
    c = SharedResourceCatalog(tmp_path)
    item = {"id": str(uuid4()), "kind": "scene", "name": "原始"}
    first = c.put_current(item, None)
    atomic = module._atomic
    def interrupted(path, data):
        if path.name == 'catalog.json':
            raise OSError('interrupted')
        return atomic(path, data)
    monkeypatch.setattr(module, '_atomic', interrupted)
    with pytest.raises(OSError):
        c.put_current({**item, 'name': '新内容'}, first['revision'])
    assert c.get_current(item['id'])['revision'] == first['revision']


def test_old_revisions_and_media_are_copied_to_central_archive(tmp_path):
    import hashlib
    c=SharedResourceCatalog(tmp_path); project=tmp_path/'p'; project.mkdir()
    media=project/'image.png'; media.write_bytes(b'asset-a'); digest=hashlib.sha256(media.read_bytes()).hexdigest()
    c.store_media(project,'image.png',digest)
    item={'id':str(uuid4()),'kind':'scene','name':'旧场景','media':[{'digest':digest}]}
    old=c.put_current(item,None); new=c.put_current({**item,'name':'新场景','media':[]},old['revision'])
    assert (c.root/'archive'/'objects'/item['id']/(old['revision']+'.json')).is_file()
    assert (c.root/'archive'/'media'/digest).read_bytes()==b'asset-a'
    assert c.get_revision(item['id'],old['revision'])['name']=='旧场景'
    assert c.get_current(item['id'])['revision']==new['revision']
    assert [x['revision'] for x in c.list_history(item['id'])]==[old['revision']]


def test_missing_historic_media_preserves_snapshot_and_reports_unavailable(tmp_path):
    c=SharedResourceCatalog(tmp_path); item={'id':str(uuid4()),'kind':'scene','name':'旧场景','media':[{'digest':'a'*64}]}
    old=c.put_current(item,None)
    import pytest
    with pytest.raises((OSError,ValueError)): c.put_current({**item,'name':'新场景','media':[]},old['revision'])
    assert (c.root/'archive'/'objects'/item['id']/(old['revision']+'.json')).is_file()
    assert c.get_current(item['id'])['revision']==old['revision']


def test_archived_revision_survives_removed_or_corrupt_legacy_copy(tmp_path):
    c=SharedResourceCatalog(tmp_path); item={'id':str(uuid4()),'kind':'prop','name':'旧物'}
    first=c.put_current(item,None); c.put_current({**item,'name':'新物'},first['revision'])
    source=c.root/'objects'/item['id']/'revisions'/(first['revision']+'.json')
    source.write_bytes(b'corrupt')
    assert c.get_revision(item['id'],first['revision'])['name']=='旧物'
    source.unlink()
    assert c.get_revision(item['id'],first['revision'])['name']=='旧物'


def test_archive_media_survives_damaged_legacy_copy(tmp_path):
    import hashlib
    c=SharedResourceCatalog(tmp_path); p=tmp_path/'p'; p.mkdir(); (p/'i').write_bytes(b'old')
    digest=hashlib.sha256(b'old').hexdigest(); c.store_media(p,'i',digest)
    item={'id':str(uuid4()),'kind':'scene','media':[{'digest':digest}]}
    first=c.put_current(item,None); c.put_current({**item,'media':[]},first['revision'])
    (c.root/'media'/digest).write_bytes(b'damaged')
    assert c.list_history(item['id'])[0]['available'] is True
