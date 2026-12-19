"""Versioned, project-local Dashboard resource records and legacy adapters."""
from __future__ import annotations

import hashlib
import json
import os
import tempfile
from pathlib import Path
from typing import Any
from contextlib import contextmanager
from datetime import datetime
from functools import lru_cache
from backlot.resource_shot_links import derive_shot_links
from backlot.resource_wardrobe_links import derive_wardrobe_groups

INDEX = 'resource-index.json'


class ReviewFile(dict):
    """Internal marker for a verified non-JSON review reference."""


class ReviewValue(dict):
    """Internal marker for a verified JSON review with a non-object root."""


_MEDIA_TYPES = {**dict.fromkeys(('.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'), 'image'),
                **dict.fromkeys(('.mp4', '.webm', '.mov'), 'video'),
                **dict.fromkeys(('.mp3', '.wav', '.m4a', '.ogg', '.flac'), 'audio')}


@lru_cache(maxsize=2048)
def _hash_version(path: str, size: int, mtime_ns: int, ctime_ns: int) -> str:
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    stat = os.stat(path)
    if (stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns) != (size, mtime_ns, ctime_ns):
        raise OSError('文件在读取期间发生变化')
    return digest.hexdigest()


def _file_version(path: Path) -> tuple[int, int, int]:
    stat = path.stat()
    return stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns


@contextmanager
def _lock(stream):
    if os.name == 'nt':
        import msvcrt
        stream.seek(0)
        if not stream.read(1):
            stream.write('0')
            stream.flush()
        stream.seek(0)
        msvcrt.locking(stream.fileno(), msvcrt.LK_LOCK, 1)
        try:
            yield
        finally:
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
    else:
        import fcntl
        fcntl.flock(stream, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(stream, fcntl.LOCK_UN)


def _safe_file(root: Path, path: Any) -> Path | None:
    if not isinstance(path, str) or not path or Path(path).is_absolute():
        return None
    try:
        result = (root / path).resolve()
        result.relative_to(root.resolve())
        return result
    except (OSError, ValueError, RuntimeError):
        return None


def _project(record: dict, root: Path) -> dict:
    item = dict(record)
    item.setdefault('status', '未知')
    item.setdefault('approval_verified', False)
    item.setdefault('associations', {})
    path = item.get('path')
    if not path:
        item['availability'] = 'metadata'
        item['approval_verified'] = False
        return item
    file = _safe_file(root, path)
    if file is None:
        item.pop('path', None)
        item.update(availability='unavailable', unavailable_reason='路径不可用', status='未知（资源不可验证）', approval_verified=False)
        return item
    try:
        digest = item.get('sha256')
        if not file.is_file():
            raise ValueError('文件不存在')
        if digest:
            if not isinstance(digest, str) or len(digest) != 64:
                raise ValueError('文件摘要无效')
            if _hash_version(str(file), *_file_version(file)) != digest:
                raise ValueError('文件摘要不匹配')
    except (OSError, ValueError) as exc:
        item.update(availability='unavailable', unavailable_reason=str(exc), status='未知（资源不可验证）', approval_verified=False)
        return item
    item['availability'] = 'available'
    return item


def read_resources(project_dir: Path, stages: list[dict], artifacts: dict) -> dict:
    root = Path(project_dir)
    items, issues = [], []
    reviews = {(stage.get('name'), key): value for stage in stages for key, value in (stage.get('review_artifacts') or {}).items() if isinstance(value, dict)}
    review_bindings = {}
    for stage in stages:
        name = stage.get('name')
        if not isinstance(name, str):
            continue
        checkpoint = _safe_file(root, f'checkpoint_{name}.json')
        try:
            cp = json.loads(checkpoint.read_text(encoding='utf-8')) if checkpoint else {}
            refs = cp.get('metadata', {}).get('review_artifacts', {})
            if isinstance(refs, dict):
                review_bindings.update({(name, key): (ref.get('path'), ref.get('sha256')) for key, ref in refs.items() if isinstance(ref, dict) and isinstance(ref.get('path'), str) and isinstance(ref.get('sha256'), str)})
        except (OSError, ValueError, UnicodeError, AttributeError):
            pass
    decisions: dict[tuple[str | None, str], list[tuple[bool, datetime | None]]] = {}
    for evidence in reviews.values():
        decision = evidence.get('user_approved')
        if not isinstance(decision, bool):
            continue
        image = evidence.get('image')
        images = [image] if isinstance(image, dict) else []
        if isinstance(evidence.get('images'), list):
            images.extend(row for row in evidence['images'] if isinstance(row, dict))
        if isinstance(evidence.get('image_path'), str) and isinstance(evidence.get('sha256'), str):
            images.append({'path': evidence['image_path'], 'sha256': evidence['sha256']})
        if isinstance(evidence.get('image_path'), str) and isinstance(evidence.get('image_sha256'), str):
            images.append({'path': evidence['image_path'], 'sha256': evidence['image_sha256']})
        timestamp = (evidence.get('approved_at') if decision else evidence.get('rejected_at')) or evidence.get('recorded_at')
        try:
            moment = datetime.fromisoformat(timestamp.replace('Z', '+00:00')) if isinstance(timestamp, str) else None
            if moment is not None and moment.utcoffset() is None:
                moment = None
        except ValueError:
            moment = None
        for row in images:
            digest, path = row.get('sha256'), row.get('path')
            if isinstance(digest, str) and (path is None or isinstance(path, str)):
                decisions.setdefault((path, digest), []).append((decision, moment))
    def approved(values):
        if not values:
            return False
        if all(value for value, _ in values):
            return True
        if all(moment is not None for _, moment in values):
            latest = max(moment for _, moment in values if moment is not None)
            latest_values = {value for value, moment in values if moment == latest}
            return latest_values == {True}
        return False
    approved_hashes = {digest for (path, digest), values in decisions.items() if path is None and approved(values)}
    mapped_reviews = set()
    index = root / INDEX
    if index.exists():
        try:
            data = json.loads(index.read_text(encoding='utf-8'))
            if not isinstance(data, dict) or data.get('version') != 1 or not isinstance(data.get('items'), list):
                raise ValueError('资源索引格式或版本不支持')
            seen = set()
            for record in data['items']:
                if not isinstance(record, dict) or not isinstance(record.get('id'), str) or not record['id'] or record['id'] in seen:
                    issues.append('资源索引含无效或重复的 ID')
                    continue
                seen.add(record['id'])
                record = dict(record)
                if any(key in record and not isinstance(record[key], str) for key in ('title', 'kind', 'stage', 'media_type', 'path', 'sha256')) or ('associations' in record and (not isinstance(record['associations'], dict) or any(not isinstance(v, (str, int)) or isinstance(v, bool) for v in record['associations'].values()))) or ('review_ref' in record and not isinstance(record['review_ref'], dict)) or ('details' in record and not isinstance(record['details'], dict)):
                    issues.append('资源索引含无效字段：' + record['id'])
                    continue
                record['status'] = '未知（未验证审批）'
                record['approval_verified'] = False
                source = record.get('review_ref')
                if isinstance(source, dict):
                    if not isinstance(source.get('stage'), str) or not isinstance(source.get('key'), str):
                        issues.append('资源索引含无效审阅引用：' + record['id'])
                        continue
                    identity = (source.get('stage'), source.get('key'))
                    value = reviews.get(identity)
                    if value is None:
                        record.update(availability='unavailable', unavailable_reason='审阅记录不可用或摘要不匹配')
                        record.pop('path', None)
                        items.append(record)
                        continue
                    mapped_reviews.add(identity)
                    # Direct structured identity from the verified review, not
                    # a guess based on a file name or narrative description.
                    explicit_character = value.get('character_id')
                    if isinstance(explicit_character, str) and explicit_character:
                        associations = dict(record.get('associations') or {})
                        existing = associations.get('character_id')
                        if existing is None:
                            associations['character_id'] = explicit_character
                        elif existing != explicit_character:
                            associations.pop('character_id', None)
                            issues.append('资源人物关联冲突：' + record['id'])
                        record['associations'] = associations
                    record.pop('path', None)
                    record.pop('sha256', None)
                    details = {'value': value.get('_review_value')} if isinstance(value, ReviewValue) else value
                    record.update(title=value.get('title') if isinstance(value.get('title'), str) else record.get('title', record['id']), details=details)
                    review_file = value.get('_review_file') if isinstance(value, ReviewFile) else None
                    if isinstance(review_file, dict) and isinstance(review_file.get('path'), str) and isinstance(review_file.get('sha256'), str):
                        record.update(path=review_file['path'], sha256=review_file['sha256'], media_type=review_file.get('media_type', 'document'))
                    elif isinstance(value.get('path'), str) and isinstance(value.get('sha256'), str):
                        record.update(path=value['path'], sha256=value['sha256'])
                        if value.get('approved') is True and value['sha256'] in approved_hashes:
                            record['status'] = value.get('status') if isinstance(value.get('status'), str) else '已批准'
                            record['approval_verified'] = True
                        elif value.get('approved') is False:
                            record['status'] = value.get('status') if isinstance(value.get('status'), str) else '待审阅'
                    elif record.get('media_type') in ('image', 'audio', 'video'):
                        record.update(availability='unavailable', unavailable_reason='审阅记录未绑定媒体及摘要')
                        items.append(record)
                        continue
                elif record.get('path') and not record.get('sha256'):
                    item = _project(record, root)
                    item.update(availability='unavailable', unavailable_reason=item.get('unavailable_reason', '未提供资源摘要'), status='未知（资源不可验证）')
                    items.append(item)
                    continue
                items.append(_project(record, root))
        except (OSError, ValueError, UnicodeError) as exc:
            issues.append(f'资源索引不可用：{exc}')

    for stage in stages:
        for key, value in (stage.get('review_artifacts') or {}).items():
            if (stage.get('name'), key) in mapped_reviews:
                continue
            binding = review_bindings.get((stage.get('name'), key))
            if binding and any(review_bindings.get(identity) == binding for identity in mapped_reviews):
                continue
            if not isinstance(value, dict):
                continue
            if isinstance(value, ReviewValue):
                value = {'value': value.get('_review_value')}
            review_file = value.get('_review_file') if isinstance(value, ReviewFile) else None
            if isinstance(review_file, dict):
                file_path = review_file.get('path')
                if isinstance(file_path, str):
                    items.append(_project({'id': f"review:{stage.get('name')}:{key}", 'kind': 'review', 'title': Path(file_path).name, 'stage': stage.get('name'), 'media_type': review_file.get('media_type', 'document'), 'path': file_path, 'sha256': review_file.get('sha256'), 'status': '未知（未验证审批）', 'associations': {}}, root))
                continue
            title = value.get('title')
            if not isinstance(title, str):
                # The verified reference supplies a label even when a producer
                # records a new kind of structured evidence without a title.
                title = Path(binding[0]).stem if binding else key
            # An image's hash in an already verified review JSON binds its bytes.
            path = value.get('path') if isinstance(value.get('sha256'), str) else None
            media = Path(path).suffix.lower() if isinstance(path, str) else ''
            if media not in {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.webm', '.wav', '.mp3', '.ogg'}:
                path = None
            verified_status = '未知（未验证审批）'
            if path and value.get('approved') is False:
                verified_status = value.get('status') if isinstance(value.get('status'), str) else '待审阅'
            elif path and value.get('approved') is True and value.get('sha256') in approved_hashes:
                verified_status = value.get('status') if isinstance(value.get('status'), str) else '已批准'
            items.append(_project({'id': f"review:{stage.get('name')}:{key}", 'kind': 'review', 'title': title, 'stage': stage.get('name'), 'media_type': {'.png':'image','.jpg':'image','.jpeg':'image','.webp':'image','.gif':'image','.mp4':'video','.webm':'video','.wav':'audio','.mp3':'audio','.ogg':'audio'}.get(media, 'document'), 'path': path, 'sha256': value.get('sha256') if path else None, 'status': verified_status, 'approval_verified': bool(path and value.get('approved') is True and value.get('sha256') in approved_hashes), 'associations': {}, 'details': value}, root))
    manifest = artifacts.get('asset_manifest') or {}
    for row in manifest.get('assets', []) if isinstance(manifest, dict) else []:
        if not isinstance(row, dict) or not isinstance(row.get('id'), str):
            continue
        items.append(_project({'id': 'manifest:' + row['id'], 'kind': 'asset', 'title': row.get('title') or row['id'], 'stage': 'assets', 'media_type': row.get('type', 'document'), 'path': row.get('path'), 'sha256': row.get('sha256'), 'associations': {'scene_id': row['scene_id']} if row.get('scene_id') else {}, 'details': row}, root))
    for item in items:
        file_path = item.get('path')
        if item.get('availability') != 'available' or item.get('details') or not isinstance(file_path, str) or Path(file_path).suffix.lower() != '.json' or not isinstance(item.get('sha256'), str):
            continue
        target = _safe_file(root, file_path)
        try:
            if target is None:
                raise ValueError('路径不可用')
            raw = target.read_bytes()
            if hashlib.sha256(raw).hexdigest() != item['sha256']:
                raise ValueError('文件摘要不匹配')
            def invalid_constant(_value: str) -> None:
                raise ValueError('JSON 包含无效数值')
            data = json.loads(raw, parse_constant=invalid_constant)
            item['details'] = data if isinstance(data, dict) else {'value': data}
        except (OSError, ValueError, UnicodeError) as exc:
            item.update(availability='unavailable', unavailable_reason=str(exc), status='未知（资源不可验证）', approval_verified=False)
    for item in items:
        path, digest = item.get('path'), item.get('sha256')
        if item.get('availability') != 'available' or not isinstance(path, str) or not isinstance(digest, str):
            continue
        values = decisions.get((path, digest), []) + decisions.get((None, digest), [])
        if values:
            item['approval_verified'] = approved(values)
    derive_shot_links(root, items, artifacts)
    derive_wardrobe_groups(items, root)
    # Explicit records have the authoritative title, relationships, and review
    # bindings; do not show the automatic discovery of the same file twice.
    recorded_paths = {item.get('path') for item in items if not item.get('automatically_discovered') and item.get('path') and item.get('availability') == 'available'}
    items = [item for item in items if not (item.get('automatically_discovered') and item.get('path') in recorded_paths)]
    return {'version': 1, 'items': items, 'issues': issues}


def sync_generated_resources(project_dir: Path) -> bool:
    """Register files in canonical output directories without guessing meaning.

    Returns whether the display index changed. Invalid indexes are left intact.
    """
    root = Path(project_dir)
    if not root.is_dir():
        return False
    path = root / INDEX
    try:
        snapshot = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'version': 1, 'items': []}
        if not isinstance(snapshot, dict) or snapshot.get('version') != 1 or not isinstance(snapshot.get('items'), list):
            return False
    except (OSError, ValueError, UnicodeError):
        return False
    old = {item.get('path'): item for item in snapshot['items'] if isinstance(item, dict) and item.get('automatically_discovered') is True and isinstance(item.get('path'), str)}
    discovered: dict[str, dict] = {}
    failed = False
    def on_error(_error: OSError) -> None:
        nonlocal failed
        failed = True
    for directory in ('assets', 'renders'):
        base = root / directory
        if base.is_symlink() or not base.is_dir():
            continue
        for current, dirs, files in os.walk(base, followlinks=False, onerror=on_error):
            dirs[:] = [name for name in dirs if not name.startswith('.') and not (Path(current) / name).is_symlink()]
            for name in files:
                if name.startswith('.') or name.lower().endswith(('.tmp', '.part', '.partial', '.lock', '.crdownload')):
                    continue
                source = Path(current) / name
                if source.is_symlink():
                    continue
                try:
                    relative = source.relative_to(root).as_posix()
                    if _safe_file(root, relative) != source.resolve() or not source.is_file():
                        continue
                    version = _file_version(source)
                    previous = old.get(relative)
                    if previous and previous.get('file_version') == list(version) and isinstance(previous.get('sha256'), str):
                        discovered[relative] = previous
                        continue
                    digest = _hash_version(str(source), *version)
                    discovered[relative] = {'id': 'auto:' + hashlib.sha256(relative.encode('utf-8')).hexdigest(), 'kind': 'asset', 'title': name, 'path': relative, 'sha256': digest, 'media_type': _MEDIA_TYPES.get(source.suffix.lower(), 'document'), 'associations': {}, 'automatically_discovered': True, 'file_version': list(version)}
                except OSError:
                    # Preserve a previous registration while a producer writes.
                    if previous := old.get(source.relative_to(root).as_posix()):
                        discovered[previous['path']] = previous
    if failed:
        return False
    with (root / '.resource-index.lock').open('a+') as lock, _lock(lock):
        try:
            data = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'version': 1, 'items': []}
            if not isinstance(data, dict) or data.get('version') != 1 or not isinstance(data.get('items'), list):
                return False
        except (OSError, ValueError, UnicodeError):
            return False
        existing = data['items']
        manual = [item for item in existing if not (isinstance(item, dict) and item.get('automatically_discovered') is True)]
        current = [item for item in existing if isinstance(item, dict) and item.get('automatically_discovered') is True]
        # If another scan wrote a newer file version meanwhile, don't roll it back.
        for item in current:
            relative = item.get('path')
            if relative in discovered:
                try:
                    if discovered[relative].get('file_version') != list(_file_version(root / relative)):
                        discovered[relative] = item
                except OSError:
                    discovered[relative] = item
            elif isinstance(relative, str):
                candidate = _safe_file(root, relative)
                # A new file can appear after our directory walk. Keep a record
                # created concurrently by another scanner until the next pass.
                if candidate is not None and candidate.is_file() and not (root / relative).is_symlink():
                    discovered[relative] = item
        automatic = sorted(discovered.values(), key=lambda item: item['path'])
        if current == automatic:
            return False
        from lib.project_resource_archive import archive_resource_index
        from lib.shared_resource_catalog import SharedResourceCatalog
        catalog = SharedResourceCatalog(root.parent)
        archive_resource_index(root, catalog, data)
        data['items'] = manual + automatic
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=root, delete=False) as stream:
                temporary = stream.name
                json.dump(data, stream, ensure_ascii=False, indent=2)
                stream.write('\n')
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
            archive_resource_index(root, catalog, data)
        finally:
            if temporary and os.path.exists(temporary):
                os.unlink(temporary)
    return True


def upsert_resource(project_dir: Path, record: dict) -> None:
    root = Path(project_dir)
    if not isinstance(record, dict) or not isinstance(record.get('id'), str) or not record['id']:
        raise ValueError('resource id is required')
    root.mkdir(parents=True, exist_ok=True)
    with (root / '.resource-index.lock').open('a+') as lock, _lock(lock):
        path = root / INDEX
        data = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'version': 1, 'items': []}
        if not isinstance(data, dict) or data.get('version') != 1 or not isinstance(data.get('items'), list):
            raise ValueError('unsupported resource index')
        from lib.project_resource_archive import archive_resource_index
        from lib.shared_resource_catalog import SharedResourceCatalog
        catalog = SharedResourceCatalog(root.parent)
        archive_resource_index(root, catalog, data)
        items = data['items']
        for i, old in enumerate(items):
            if isinstance(old, dict) and old.get('id') == record['id']:
                items[i] = record
                break
        else:
            items.append(record)
        temp = None
        try:
            with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=root, delete=False) as stream:
                temp = stream.name
                json.dump(data, stream, ensure_ascii=False, indent=2)
                stream.write('\n')
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp, path)
            archive_resource_index(root, catalog, data)
        finally:
            if temp and os.path.exists(temp):
                os.unlink(temp)
