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
