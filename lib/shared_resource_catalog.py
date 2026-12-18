"""Content-addressed local catalog for reusable production resources."""
from __future__ import annotations

import fcntl
import hashlib
import json
import os
import tempfile
import stat
from pathlib import Path
from datetime import datetime, timezone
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


def _append_history(path: Path, value: dict) -> None:
    value = {'at': datetime.now(timezone.utc).isoformat(), **value}
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('ab') as out:
        out.write(json.dumps(value, ensure_ascii=False, sort_keys=True).encode() + b'\n')
        out.flush()
        os.fsync(out.fileno())


def _history(path: Path) -> list[dict] | None:
    try:
        return [json.loads(line) for line in path.read_text('utf-8').splitlines()]
    except (OSError, ValueError):
        return None


def _time(value: str) -> datetime:
    date = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if date.tzinfo is None:
        raise ValueError('timezone required')
    return date.astimezone(timezone.utc)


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
            _append_history(self.root / 'history.jsonl', {'id':resource_id, 'revision':revision})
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

    def list_at(self, at: str) -> list[dict] | None:
        try:
            moment = _time(at)
            events = _history(self.root / 'history.jsonl')
            if events is None:
                return None
            latest = {}
            past = {}
            for event in events:
                resource_id, revision = _id(event['id']), _digest(event['revision'])
                latest[resource_id] = revision
                if _time(event['at']) <= moment:
                    past[resource_id] = revision
            if latest != self._index():
                return None
            values = [self.get_revision(key, revision) for key, revision in past.items()]
            return None if any(value is None for value in values) else values
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def store_media(self, source_root: Path, relative: str, expected_digest: str) -> str:
        try:
            _digest(expected_digest)
            base = Path(source_root).resolve(strict=True)
            path = Path(relative)
            if path.is_absolute() or '..' in path.parts or not path.parts:
                raise InvalidMedia('invalid media path')
            # Resolve each component through directory descriptors; a concurrent
            # symlink replacement cannot redirect the file after validation.
            directory = os.open(base, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                for part in path.parts[:-1]:
                    next_directory = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
                    os.close(directory)
                    directory = next_directory
                file_descriptor = os.open(path.parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
                with os.fdopen(file_descriptor, 'rb') as source:
                    if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                        raise InvalidMedia('media must be a regular file')
                    data = source.read()
            finally:
                os.close(directory)
            if hashlib.sha256(data).hexdigest() != expected_digest:
                raise InvalidMedia('media digest mismatch')
            target = self.root / 'media' / expected_digest
            if target.is_symlink():
                raise InvalidMedia('catalog media symlink rejected')
            if target.exists() and target.read_bytes() != data:
                raise InvalidMedia('corrupt catalog media')
            if not target.exists():
                _atomic(target, data)
            return expected_digest
        except (OSError, ValueError) as exc:
            if isinstance(exc, InvalidMedia):
                raise
            raise InvalidMedia('media unavailable') from exc
