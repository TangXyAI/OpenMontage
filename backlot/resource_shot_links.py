"""Derive shot links solely from explicit, structured production records."""
from __future__ import annotations

from pathlib import Path
from typing import Any
from collections import Counter
import hashlib


def _relative_file(root: Path, value: Any) -> str | None:
    if not isinstance(value, str) or not value or Path(value).is_absolute():
        return None
    try:
        return (root / value).resolve().relative_to(root.resolve()).as_posix()
    except (OSError, ValueError, RuntimeError):
        return None


def derive_shot_links(root: Path, items: list[dict], artifacts: dict) -> None:
    """Annotate current display records; never alter project source records."""
    claims: dict[str, list[dict]] = {}

    def add(path: Any, shot: Any, source: Any, report: Any = None, kind: str = 'planned_output', expected_sha256: str | None = None) -> None:
        relative = _relative_file(root, path)
        if not relative or not isinstance(shot, str) or not shot.strip() or not isinstance(source, str):
            return
        claims.setdefault(relative, []).append({'shot_id': shot, 'source': source, 'report_id': report if isinstance(report, (str, int)) and not isinstance(report, bool) else None, 'type': kind, 'expected_sha256':expected_sha256})

    def add_planned_output(entry: dict, shot: Any, source: Any, report: Any) -> None:
        output = _relative_file(root, entry.get('output_path'))
        expected = entry.get('output_sha256')
        if 'output_sha256' in entry and (not isinstance(expected, str) or len(expected) != 64 or any(char not in '0123456789abcdef' for char in expected)):
            return
        inputs = entry.get('inputs') if isinstance(entry.get('inputs'), list) else []
        singular = entry.get('input')
        if isinstance(singular, dict):
            inputs = [*inputs, singular]
        input_paths = {_relative_file(root, reference.get('path')) for reference in inputs if isinstance(reference, dict)}
        input_paths.add(_relative_file(root, entry.get('reference_path')))
        if output and output not in input_paths:
            add(entry.get('output_path'), shot, source, report, expected_sha256=expected)

    for item in items:
        if item.get('availability') == 'unavailable':
            continue
        details = item.get('details')
        if not isinstance(details, dict):
            continue
        associations = item.get('associations') if isinstance(item.get('associations'), dict) else {}
        parent_shot = associations.get('shot_id')
        declared = details.get('associations') if isinstance(details.get('associations'), dict) else {}
        stated = [value for value in (details.get('shot_id'), declared.get('shot_id')) if isinstance(value, str) and value.strip()]
        if len(set(stated)) > 1:
            item['associations'] = {key: value for key, value in associations.items() if key not in ('shot_id', 'report_id')}
            item['association_origin'] = {'type':'conflict', 'sources':[item.get('id')]}
            item['association_note'] = '镜头关联记录有冲突，未自动关联。'
            continue
        explicit_shot = stated[0] if stated else None
        # A contradictory record cannot be used as evidence for any output.
        if isinstance(parent_shot, str) and isinstance(explicit_shot, str) and parent_shot != explicit_shot:
            item['associations'] = {key: value for key, value in associations.items() if key not in ('shot_id', 'report_id')}
            item['association_origin'] = {'type':'conflict', 'sources':[item.get('id')]}
            item['association_note'] = '镜头关联记录有冲突，未自动关联。'
            continue
        if explicit_shot and not (isinstance(parent_shot, str) and parent_shot.strip()):
            item['associations'] = {**associations, 'shot_id': explicit_shot}
            item['association_origin'] = {'type':'recorded_shot', 'sources':[item.get('id')]}
            item['association_note'] = '依据结构化记录关联镜头；关联不代表资源已批准。'
            if 'report_id' not in item['associations'] and isinstance(declared.get('report_id'), (str, int)) and not isinstance(declared.get('report_id'), bool):
                item['associations']['report_id'] = declared['report_id']
            associations = item['associations']
            parent_shot = explicit_shot
        shot = parent_shot if isinstance(parent_shot, str) else explicit_shot
        report = associations.get('report_id')
        source = item.get('id')
        if item.get('availability') == 'available' and isinstance(explicit_shot, str):
            add(item.get('path'), explicit_shot, source, report, 'recorded_shot')
        first = details.get('first_sample')
        if isinstance(first, dict):
            add_planned_output(first, shot, source, report)
        batch = details.get('items')
        if isinstance(batch, list):
            for entry in batch:
                if not isinstance(entry, dict):
                    continue
                child_shot = entry.get('shot_id')
                if isinstance(shot, str) and isinstance(child_shot, str) and shot != child_shot:
                    continue
                add_planned_output(entry, child_shot if isinstance(child_shot, str) else shot, source, report)

    manifest = artifacts.get('asset_manifest') if isinstance(artifacts, dict) else None
    if isinstance(manifest, dict):
        projected = {item.get('id'): item for item in items if isinstance(item.get('id'), str)}
        metadata = manifest.get('metadata') if isinstance(manifest.get('metadata'), dict) else {}
        provenance = metadata.get('short_drama_raw_assets') if isinstance(metadata.get('short_drama_raw_assets'), dict) else {}
        assets = manifest.get('assets') if isinstance(manifest.get('assets'), list) else []
        ids = Counter(asset.get('id') for asset in assets if isinstance(asset, dict) and isinstance(asset.get('id'), str))
        for asset in assets:
            if not isinstance(asset, dict) or not isinstance(asset.get('id'), str):
                continue
            if ids[asset['id']] != 1:
                continue
            current = projected.get('manifest:' + asset['id'])
            if not isinstance(current, dict) or current.get('availability') != 'available':
                continue
            entry = provenance.get(asset['id'])
            if isinstance(entry, dict):
                add(asset.get('path'), entry.get('shot_id'), 'manifest:' + asset['id'], kind='manifest')

    edits = artifacts.get('short_drama_edit_decisions') if isinstance(artifacts, dict) else None
    if isinstance(edits, dict):
        for episode in edits.get('episodes', []) if isinstance(edits.get('episodes'), list) else []:
            if not isinstance(episode, dict):
                continue
            for entry in episode.get('shot_outputs', []) if isinstance(episode.get('shot_outputs'), list) else []:
                if isinstance(entry, dict):
                    add(entry.get('raw_path'), entry.get('shot_id'), 'artifact:short_drama_edit_decisions', kind='edit_mapping')
                    add(entry.get('output_path'), entry.get('shot_id'), 'artifact:short_drama_edit_decisions', kind='edit_mapping')

    for item in items:
        if item.get('availability') != 'available':
            continue
        relative = _relative_file(root, item.get('path'))
        candidates = claims.get(relative, []) if relative else []
        if any(claim['expected_sha256'] is not None for claim in candidates):
            actual = item.get('sha256')
            if not isinstance(actual, str) and relative:
                try:
                    target = root / relative
                    before = target.stat()
                    hashed = hashlib.sha256()
                    with target.open('rb') as stream:
                        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                            hashed.update(chunk)
                    actual = hashed.hexdigest()
                    after = target.stat()
                    if (before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                        actual = None
                except OSError:
                    actual = None
            candidates = [claim for claim in candidates if claim['expected_sha256'] is None or claim['expected_sha256'] == actual]
        if not candidates:
            continue
        associations = item.get('associations') if isinstance(item.get('associations'), dict) else {}
        stored = associations.get('shot_id')
        shot_ids = {claim['shot_id'] for claim in candidates}
        if isinstance(stored, str) and stored.strip():
            shot_ids.add(stored)
        if len(shot_ids) != 1:
            item['associations'] = {key: value for key, value in associations.items() if key not in ('shot_id', 'report_id')}
            item['association_origin'] = {'type':'conflict', 'sources':sorted({claim['source'] for claim in candidates})}
            item['association_note'] = '镜头关联记录有冲突，未自动关联。'
            continue
        shot_id = next(iter(shot_ids))
        report_ids = {claim['report_id'] for claim in candidates if claim['report_id'] is not None}
        existing_report = associations.get('report_id')
        if isinstance(existing_report, (str, int)) and not isinstance(existing_report, bool):
            report_ids.add(existing_report)
        report_conflict = len(report_ids) > 1
        item['associations'] = {**associations, 'shot_id': shot_id}
        if report_conflict:
            item['associations'].pop('report_id', None)
        elif len(report_ids) == 1 and 'report_id' not in item['associations']:
            item['associations']['report_id'] = next(iter(report_ids))
        if isinstance(stored, str) and stored.strip() and not report_conflict:
            continue
        kinds = {claim['type'] for claim in candidates}
        kind = next(iter(kinds)) if len(kinds) == 1 else 'structured_records'
        item['association_origin'] = {'type':kind, 'sources':sorted({claim['source'] for claim in candidates})}
        item['association_note'] = '依据结构化记录关联镜头；关联不代表资源已批准。' if kind != 'planned_output' else '依据计划中记录的目标输出路径关联；不代表已核实生成来源或批准。'
        if report_conflict:
            item['association_origin']['report_conflict'] = True
            item['association_note'] += ' 报告关联存在冲突，未选择报告。'

    reports: dict[str, set] = {}
    for item in items:
        if item.get('kind') != 'shot_review' or item.get('availability') == 'unavailable':
            continue
        details = item.get('details')
        associations = item.get('associations')
        if not isinstance(details, dict) or not isinstance(associations, dict):
            continue
        shots = details.get('shots') if isinstance(details.get('shots'), list) else []
        references = details.get('reference_assets') if isinstance(details.get('reference_assets'), list) else []
        projected = []
        for shot in shots:
            if not isinstance(shot, dict) or not isinstance(shot.get('shot_id'), str) or not isinstance(shot.get('asset_ids'), list) or sum(isinstance(row, dict) and row.get('shot_id') == shot['shot_id'] for row in shots) != 1:
                continue
            for ref in references:
                if isinstance(ref, dict) and isinstance(ref.get('id'), str) and ref['id'] in shot['asset_ids'] and isinstance(ref.get('path'), str) and isinstance(ref.get('sha256'), str):
                    projected.append({'shot_id': shot['shot_id'], 'id': ref['id'], 'path': ref['path'], 'sha256': ref['sha256']})
        if projected:
            item['shot_scene_references'] = projected
        report = associations.get('report_id')
        if not isinstance(report, (str, int)) or isinstance(report, bool):
            continue
        for shot in details.get('shots', []) if isinstance(details.get('shots'), list) else []:
            if isinstance(shot, dict) and isinstance(shot.get('shot_id'), str) and shot['shot_id'].strip():
                reports.setdefault(shot['shot_id'], set()).add(report)
    for item in items:
        associations = item.get('associations')
        origin = item.get('association_origin')
        if not isinstance(associations, dict) or 'report_id' in associations or (isinstance(origin, dict) and origin.get('report_conflict')):
            continue
        shot = associations.get('shot_id')
        candidates = reports.get(shot, set()) if isinstance(shot, str) else set()
        if len(candidates) == 1:
            item['associations'] = {**associations, 'report_id': next(iter(candidates))}
