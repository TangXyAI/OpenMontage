"""Move explicitly rejected media out of production and resolve history safely."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import tempfile
from pathlib import Path, PurePosixPath


def _path(root: Path, value: str, prefix: str | None = None) -> Path:
    if not isinstance(value, str) or not value or '\\' in value:
        raise ValueError('Invalid project-relative path')
    parts = PurePosixPath(value)
    if parts.is_absolute() or any(x in ('.', '..') for x in parts.parts):
        raise ValueError('Invalid project-relative path')
    if prefix and not value.startswith(prefix + '/'):
        raise ValueError('Path outside allowed directory')
    target = root / value
    if not target.resolve().is_relative_to(root.resolve()):
        raise ValueError('Path escapes project')
    return target


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _index(root: Path) -> dict:
    file = _path(root, 'rejected/index.json', 'rejected')
    if not file.exists():
        return {'entries': []}
    data = json.loads(file.read_text(encoding='utf-8'))
    if not isinstance(data, dict) or not isinstance(data.get('entries'), list):
        raise ValueError('Invalid rejected index')
    return data


def _write_index(file: Path, data: dict) -> None:
    file.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=file.parent, prefix='.index-', suffix='.tmp')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
        os.replace(name, file)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def _contains_approved_reference(node: object, source: str, approved: bool = False) -> bool:
    if isinstance(node, dict):
        approved = approved or node.get('approved') is True or node.get('status') == 'approved'
        return any(_contains_approved_reference(value, source, approved) for value in node.values())
    if isinstance(node, list):
        return any(_contains_approved_reference(value, source, approved) for value in node)
    return approved and node == source


def archive_rejected(project_root: Path, source: str, expected_sha256: str, category: str, entity: str, rejection_evidence: str) -> dict:
    root = Path(project_root).resolve()
    src = _path(root, source, 'assets')
    evidence = _path(root, rejection_evidence, 'artifacts')
    if category not in ('images/scenes', 'images/characters') or not entity.isalnum():
        raise ValueError('Invalid category or entity')
    if len(expected_sha256) != 64 or any(c not in '0123456789abcdef' for c in expected_sha256):
        raise ValueError('Invalid SHA-256')
    if _digest(src) != expected_sha256:
        raise ValueError('Source hash mismatch')
    proof = json.loads(evidence.read_text(encoding='utf-8'))
    if (proof.get('status') != 'rejected' or proof.get('user_approved') is not False
            or proof.get('image_path') != source or proof.get('image_sha256') != expected_sha256):
        raise ValueError('Explicit rejection evidence does not match')
    checkpoint = root / 'checkpoint_visual_design.json'
    if checkpoint.exists():
        inventory = json.loads(checkpoint.read_text(encoding='utf-8')).get('artifacts', {}).get('short_drama_reference_assets', {})
        if _contains_approved_reference(inventory, source):
            raise ValueError('Source is referenced by approved inventory')
    data = _index(root)
    if any(e.get('original_path') == source for e in data['entries']):
        raise ValueError('Source already mapped')
    directory = _path(root, f'rejected/{category}/{entity}', 'rejected')
    directory.mkdir(parents=True, exist_ok=True)
    suffix = src.suffix.lower()
    if suffix not in ('.png', '.jpg', '.jpeg', '.webp'):
        raise ValueError('Unsupported image type')
    for size in range(12, 65, 4):
        dest = _path(root, f'rejected/{category}/{entity}/asset-{expected_sha256[:size]}{suffix}', 'rejected')
        if not dest.exists():
            break
    else:
        raise ValueError('Archive destination collision')
    record = {'original_path': source, 'archived_path': dest.relative_to(root).as_posix(), 'sha256': expected_sha256, 'rejection_evidence': rejection_evidence, 'status': 'rejected'}
    index_file = _path(root, 'rejected/index.json', 'rejected')
    created = False
    try:
        with src.open('rb') as incoming:
            with dest.open('xb') as outgoing:
                created = True
                shutil.copyfileobj(incoming, outgoing)
        if _digest(dest) != expected_sha256:
            raise ValueError('Archive hash mismatch')
        src.unlink()
        try:
            _write_index(index_file, {**data, 'entries': [*data['entries'], record]})
        except BaseException:
            os.replace(dest, src)
            raise
    except BaseException:
        if created and src.exists() and dest.exists():
            dest.unlink()
        raise
    return record


def resolve_rejected_history(project_root: Path, original_path: str, expected_sha256: str) -> Path:
    root = Path(project_root).resolve()
    _path(root, original_path, 'assets')
    entries = [e for e in _index(root)['entries'] if e.get('original_path') == original_path]
    if len(entries) != 1:
        raise ValueError('Missing or ambiguous historical mapping')
    entry = entries[0]
    if entry.get('status') != 'rejected' or entry.get('sha256') != expected_sha256:
        raise ValueError('Historical mapping mismatch')
    dest = _path(root, entry['archived_path'], 'rejected')
    if _digest(dest) != expected_sha256:
        raise ValueError('Archived hash mismatch')
    return dest
