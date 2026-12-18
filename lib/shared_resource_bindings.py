"""Explicit project-to-catalog bindings; source artifacts remain untouched."""
from __future__ import annotations

import fcntl
import hashlib
import os
import json
from contextlib import contextmanager
from pathlib import Path

from lib.shared_resource_catalog import SharedResourceCatalog, _atomic, _append_history, _history, _time, _digest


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


def materialize_for_project(project_dir: Path, catalog: SharedResourceCatalog, shared_id: str, digest: str) -> dict:
    current = catalog.get_current(shared_id)
    _digest(digest)
    if not current or not any(isinstance(m, dict) and m.get('digest') == digest for m in current.get('media', [])):
        raise ValueError('资源素材未登记')
    source = catalog.root / 'media' / digest
    try:
        fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, 'rb') as stream:
            data = stream.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('资源素材摘要不匹配')
        root = Path(project_dir).resolve()
        relative = Path('assets') / 'shared-resource-inputs' / shared_id / digest
        target = root / relative
        for part in [root / 'assets', root / 'assets' / 'shared-resource-inputs', target.parent, target]:
            if part.is_symlink():
                raise ValueError('资源副本路径不可为符号链接')
        if target.exists():
            if not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
                raise ValueError('资源副本已损坏')
        else:
            _atomic(target, data)
        return {'path':relative.as_posix(), 'sha256':digest, 'shared_id':shared_id}
    except OSError as exc:
        raise ValueError('资源素材不可用') from exc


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
        copies = [materialize_for_project(project_dir, catalog, shared_id, m['digest']) for m in target.get('media', [])]
        latest = catalog.get_current(shared_id)
        if not latest or latest['revision'] != target['revision']:
            raise ValueError('资源已变更，请重试')
        if link['shared_id'] != shared_id:
            link['approved_revision'] = None
        link['shared_id'] = shared_id
        link['revision'] = target['revision']
        link['materialized'] = copies
        return dict(link)


def assert_current_shared_bindings(project_dir: Path, bindings: list[dict], catalog: SharedResourceCatalog) -> None:
    for binding in bindings:
        current = catalog.get_current(binding['shared_id'])
        if not current or current['revision'] != binding.get('approved_revision'):
            raise ValueError(f"资源绑定已过期: {binding['shared_id']}")
        copies = binding.get('materialized')
        if copies is not None and {x.get('sha256') for x in copies} != {x.get('digest') for x in current.get('media', [])}:
            raise ValueError(f"资源副本已过期: {binding['shared_id']}")
        for copy in copies or []:
            path = Path(project_dir) / copy['path']
            if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(Path(project_dir).resolve()) or hashlib.sha256(path.read_bytes()).hexdigest() != copy['sha256']:
                raise ValueError(f"资源副本已过期: {binding['shared_id']}")
