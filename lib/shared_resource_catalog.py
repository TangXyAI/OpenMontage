"""Content-addressed local catalog for reusable production resources."""
from __future__ import annotations

import fcntl
import hashlib
import json
import os
import tempfile
from pathlib import Path
from uuid import UUID


class RevisionConflict(ValueError):
    """The current resource changed since it was read."""


class InvalidMedia(ValueError):
    """A media source is unsafe or differs from its declared digest."""


def _id(value: str) -> str:
    try:
        result = str(UUID(value))
    except (ValueError, TypeError, AttributeError) as exc:
        raise ValueError('invalid resource id') from exc
    if result != value:
        raise ValueError('resource id must be a canonical UUID')
    return result


def _digest(value: str) -> str:
    if not isinstance(value, str) or len(value) != 64 or any(c not in '0123456789abcdef' for c in value):
        raise ValueError('invalid digest')
    return value


def _atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent, prefix='.write-')
    try:
        with os.fdopen(fd, 'wb') as out:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


class SharedResourceCatalog:
    def __init__(self, projects_root: Path):
        self.root = Path(projects_root) / '_shared_resources'

    def _index(self) -> dict:
        path = self.root / 'catalog.json'
        return json.loads(path.read_text('utf-8')) if path.exists() else {}

    def put_current(self, record: dict, expected_revision: str | None) -> dict:
        resource_id = _id(record.get('id'))
        if record.get('kind') not in ('scene', 'prop', 'wardrobe'):
            raise ValueError('invalid resource kind')
        if expected_revision is not None:
            _digest(expected_revision)
        payload = {k: v for k, v in record.items() if k != 'revision'}
        data = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')
        revision = hashlib.sha256(data).hexdigest()
        self.root.mkdir(parents=True, exist_ok=True)
        with (self.root / '.lock').open('a+b') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            index = self._index()
            if index.get(resource_id) != expected_revision:
                raise RevisionConflict(resource_id)
            if expected_revision is not None:
                previous = self.get_revision(resource_id, expected_revision)
                if previous is None or previous['kind'] != record['kind']:
                    raise ValueError('resource kind cannot change')
            path = self.root / 'objects' / resource_id / 'revisions' / (revision + '.json')
            if path.exists():
                if path.read_bytes() != data:
                    raise ValueError('corrupt revision')
            else:
                _atomic(path, data)
            index[resource_id] = revision
            _atomic(self.root / 'catalog.json', json.dumps(index, sort_keys=True).encode())
        return {**payload, 'revision': revision}

    def get_revision(self, shared_id: str, digest: str) -> dict | None:
        path = self.root / 'objects' / _id(shared_id) / 'revisions' / (_digest(digest) + '.json')
        try:
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError('corrupt revision')
            value = json.loads(data)
            if value.get('id') != shared_id:
                raise ValueError('revision id mismatch')
            return {**value, 'revision': digest}
        except FileNotFoundError:
            return None

    def get_current(self, shared_id: str) -> dict | None:
        revision = self._index().get(_id(shared_id))
        return self.get_revision(shared_id, revision) if revision else None

    def list_current(self) -> list[dict]:
        return [item for key in self._index() if (item := self.get_current(key)) is not None]

    def store_media(self, source_root: Path, relative: str, expected_digest: str) -> str:
        try:
            _digest(expected_digest)
            base = Path(source_root).resolve(strict=True)
            path = Path(relative)
            if path.is_absolute() or '..' in path.parts or not path.parts:
                raise InvalidMedia('invalid media path')
            candidate = base
            for part in path.parts:
                candidate = candidate / part
                if candidate.is_symlink():
                    raise InvalidMedia('symlink media rejected')
            if not candidate.resolve(strict=True).is_relative_to(base):
                raise InvalidMedia('media outside project')
            data = candidate.read_bytes()
            if hashlib.sha256(data).hexdigest() != expected_digest:
                raise InvalidMedia('media digest mismatch')
            target = self.root / 'media' / expected_digest
            if target.exists() and target.read_bytes() != data:
                raise InvalidMedia('corrupt catalog media')
            if not target.exists():
                _atomic(target, data)
            return expected_digest
        except (OSError, ValueError) as exc:
            if isinstance(exc, InvalidMedia):
                raise
            raise InvalidMedia('media unavailable') from exc
