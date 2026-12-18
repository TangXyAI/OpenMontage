"""Explicit project-to-catalog bindings; source artifacts remain untouched."""
from __future__ import annotations

import fcntl
import json
from contextlib import contextmanager
from pathlib import Path

from lib.shared_resource_catalog import SharedResourceCatalog, _atomic, _append_history, _history, _time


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
            _append_history(root / 'shared-resource-links.history.jsonl', {'links':links})


def links_at(project_dir: Path, at: str) -> list[dict] | None:
    try:
        events = _history(Path(project_dir) / 'shared-resource-links.history.jsonl')
        if not events or events[-1]['links'] != read_links(project_dir):
            return None
        matching = [event['links'] for event in events if _time(event['at']) <= _time(at)]
        return matching[-1] if matching else []
    except (OSError, ValueError, KeyError, TypeError):
        return None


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
        if link['shared_id'] != shared_id:
            link['approved_revision'] = None
        link['shared_id'] = shared_id
        link['revision'] = target['revision']
        return dict(link)


def assert_current_shared_bindings(project_dir: Path, bindings: list[dict], catalog: SharedResourceCatalog) -> None:
    for binding in bindings:
        current = catalog.get_current(binding['shared_id'])
        if not current or current['revision'] != binding.get('approved_revision'):
            raise ValueError(f"资源绑定已过期: {binding['shared_id']}")
