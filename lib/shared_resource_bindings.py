"""Explicit project-to-catalog bindings; source artifacts remain untouched."""
from __future__ import annotations

import fcntl
import json
from contextlib import contextmanager
from pathlib import Path

from lib.shared_resource_catalog import SharedResourceCatalog, _atomic


def read_links(project_dir: Path) -> list[dict]:
    path = Path(project_dir) / 'shared-resource-links.json'
    try:
        value = json.loads(path.read_text('utf-8'))
    except FileNotFoundError:
        return []
    if not isinstance(value, list):
        raise ValueError('invalid resource bindings')
    return value


@contextmanager
def edit_links(project_dir: Path):
    root = Path(project_dir)
    with (root / '.shared-resource-links.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        links = read_links(root)
        before = json.dumps(links, ensure_ascii=False, sort_keys=True)
        yield links
        if before != json.dumps(links, ensure_ascii=False, sort_keys=True):
            _atomic(root / 'shared-resource-links.json', json.dumps(links, ensure_ascii=False, indent=2).encode())


def bind_project_resource(project_dir: Path, local_ref: dict, shared_id: str, expected_revision: str | None, catalog: SharedResourceCatalog) -> dict:
    target = catalog.get_current(shared_id)
    if target is None or target.get('kind') != local_ref.get('kind'):
        raise ValueError('资源不存在或类型不匹配')
    with edit_links(project_dir) as links:
        matches = [link for link in links if link.get('local_ref') == local_ref]
        if len(matches) != 1:
            raise ValueError('项目资源不存在或关联不唯一')
        link = matches[0]
        if link.get('revision') != expected_revision:
            raise ValueError('项目资源关联已变更')
        link['shared_id'] = shared_id
        link['revision'] = target['revision']
        return dict(link)


def assert_current_shared_bindings(project_dir: Path, bindings: list[dict], catalog: SharedResourceCatalog) -> None:
    for binding in bindings:
        current = catalog.get_current(binding['shared_id'])
        if not current or current['revision'] != binding.get('revision'):
            raise ValueError(f"资源绑定已过期: {binding['shared_id']}")
