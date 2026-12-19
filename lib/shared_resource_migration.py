"""Connect structured project objects without inferring relationships."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from lib.shared_resource_bindings import edit_links, materialize_for_project
from lib.shared_resource_catalog import InvalidMedia, RevisionConflict, SharedResourceCatalog


def _read(path: Path) -> dict:
    try:
        value = json.loads(path.read_text('utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _rows(data: dict, key: str) -> list:
    value = data.get(key)
    return value if isinstance(value, list) else []


def _digest(data: dict) -> str:
    return hashlib.sha256(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def project_objects(project_dir: Path, artifacts: dict | None = None, *, fallback: bool = True) -> list[tuple[dict, dict]]:
    root = Path(project_dir) / 'artifacts'
    artifacts = artifacts or {}
    def source(name):
        return artifacts.get(name) or (_read(root / (name + '.json')) if fallback else {})
    outline = source('short_drama_outline')
    art = source('short_drama_art')
    characters = source('short_drama_characters')
    items = []
    # The art bible refines an outline object with the same explicit ID.
    # Duplicate IDs inside either source are conflicts, never a choice of last.
    for kind, field in (('scene','scenes'), ('prop','props')):
        grouped = {}
        for rank, source in enumerate((outline, art)):
            for obj in _rows(source, field):
                if isinstance(obj, dict) and isinstance(obj.get('id'), str):
                    grouped.setdefault(obj['id'], [[], []])[rank].append(obj)
        for object_id, (base, detail) in grouped.items():
            candidates = (base + detail) if len(base) > 1 or len(detail) > 1 else (detail or base)
            for obj in candidates:
                items.append(({'kind':kind, 'id':object_id}, obj))
    for character in _rows(characters, 'characters'):
        if not isinstance(character, dict) or not isinstance(character.get('id'), str):
            continue
        for outfit in _rows(character, 'outfits'):
            if isinstance(outfit, dict) and isinstance(outfit.get('outfit_id'), str):
                items.append(({'kind': 'wardrobe', 'character_id': character['id'], 'id': outfit['outfit_id']}, outfit))
    return items


def _media_for(project_dir: Path, ref: dict, catalog: SharedResourceCatalog, artifacts: dict | None = None, data: dict | None = None) -> list[dict]:
    inventory = artifacts['short_drama_reference_assets'] if artifacts and 'short_drama_reference_assets' in artifacts else _read(project_dir / 'artifacts' / 'short_drama_reference_assets.json')
    if not isinstance(inventory, dict):
        inventory = {}
    candidates = []
    if ref['kind'] == 'scene':
        candidates = [x for x in _rows(inventory, 'scene_images') if isinstance(x, dict) and x.get('scene_id') == ref['id']]
    elif ref['kind'] == 'prop':
        data = data or {}
        if isinstance(data.get('image'), dict):
            candidates.append(data['image'])
        for state in _rows(data, 'states'):
            if isinstance(state, dict) and isinstance(state.get('image'), dict):
                candidates.append({**state['image'], 'state_label':state.get('name') or state.get('state') or '状态资料'})
    elif ref['kind'] == 'wardrobe':
        for person in _rows(inventory, 'character_references'):
            if not isinstance(person, dict) or person.get('character_id') != ref['character_id'] or person.get('reference_layout') != 'shared_identity_ghost_v1':
                continue
            for group in _rows(person, 'outfits'):
                if isinstance(group, dict) and group.get('outfit_id') == ref['id'] and len(group.get('variants', [])) == 1:
                    variant = group['variants'][0]
                    if isinstance(variant, dict):
                        if variant.get('status') != 'approved' or variant.get('approved') is not True or variant.get('anchor_status') != 'approved' or (person.get('identity_baseline') or {}).get('status') != 'approved':
                            continue
                        try:
                            from lib.shared_wardrobe import validate_shared_wardrobe_lineage
                            validate_shared_wardrobe_lineage(project_dir, person, variant)
                        except (ValueError, OSError, KeyError, TypeError):
                            continue
                        candidates.append({'path': variant.get('anchor_path'), 'sha256': variant.get('anchor_sha256'), 'role': 'garment_anchor'})
    media = []
    for image in candidates:
        try:
            digest = catalog.store_media(project_dir, image.get('path'), image.get('sha256'))
        except (InvalidMedia, TypeError):
            continue
        media.append({key: image[key] for key in ('view_id','location_id','role','state_label') if isinstance(image.get(key), str)} | {'digest': digest})
    return media


def migrate_project(project_dir: Path, catalog: SharedResourceCatalog, project_state: dict | None = None) -> dict:
    project_dir = Path(project_dir)
    diagnostics = []
    artifacts = (project_state or {}).get('artifacts') or {}
    objects = project_objects(project_dir, artifacts)
    keys = [json.dumps(ref, sort_keys=True) for ref, _ in objects]
    with edit_links(project_dir) as links:
        for ref, data in objects:
            if keys.count(json.dumps(ref, sort_keys=True)) != 1:
                diagnostics.append({'local_ref':ref, 'reason':'资源登记冲突，待确认'})
                continue
            matches = [x for x in links if x.get('local_ref') == ref]
            if len(matches) > 1:
                diagnostics.append({'local_ref': ref, 'reason': '关联不唯一'})
                continue
            media = _media_for(project_dir, ref, catalog, artifacts, data)
            digest = _digest({'data':data, 'media':media})
            if matches:
                link = matches[0]
                if link.get('source_digest') != digest:
                    # Only a change in this project's own structured source may update the catalog.
                    try:
                        updated = catalog.put_current({'id': link['shared_id'], 'kind': ref['kind'], 'data': data, 'media': media}, link['revision'])
                    except (RevisionConflict, ValueError, OSError):
                        diagnostics.append({'local_ref': ref, 'reason': '资源更新冲突，待确认'})
                    else:
                        link.update(revision=updated['revision'], source_digest=digest)
                continue
            key = json.dumps([str(project_dir.resolve()), ref], ensure_ascii=False, sort_keys=True)
            shared_id = str(uuid5(NAMESPACE_URL, key))
            current = catalog.get_current(shared_id)
            if current is None:
                try:
                    current = catalog.put_current({'id': shared_id, 'kind': ref['kind'], 'data': data, 'media': media}, None)
                except RevisionConflict:
                    current = catalog.get_current(shared_id)
            if current is None or current['kind'] != ref['kind']:
                diagnostics.append({'local_ref': ref, 'reason': '资源不可用'})
                continue
            links.append({'local_ref': ref, 'shared_id': shared_id, 'revision': current['revision'], 'approved_revision': current['revision'], 'source_digest': digest})
    return {'diagnostics': diagnostics}


def approve_project_bindings(project_dir: Path, catalog: SharedResourceCatalog, checkpoint: dict) -> int:
    """Bind explicit new human approval only to exact approved source bytes."""
    if checkpoint.get('status') != 'completed' or checkpoint.get('human_approved') is not True:
        return 0
    artifacts = checkpoint.get('artifacts')
    if not isinstance(artifacts, dict):
        return 0
    objects = project_objects(project_dir, artifacts, fallback=False)
    keys = [json.dumps(ref, sort_keys=True) for ref, _ in objects]
    approved = 0
    with edit_links(project_dir) as links:
        for ref, data in objects:
            if keys.count(json.dumps(ref, sort_keys=True)) != 1:
                continue
            matches = [x for x in links if x.get('local_ref') == ref]
            if len(matches) != 1:
                continue
            link = matches[0]
            current = catalog.get_current(link['shared_id'])
            if not current or current.get('data') != data:
                continue
            # A media-bearing revision also needs reference inventory in the
            # newly approved checkpoint, never inferred from an older file.
            if current.get('media') and ref['kind'] != 'prop' and 'short_drama_reference_assets' not in artifacts:
                continue
            if current.get('media', []) != _media_for(project_dir, ref, catalog, artifacts, data):
                continue
            if link.get('approved_revision') != current['revision']:
                link['materialized'] = [materialize_for_project(project_dir, catalog, link['shared_id'], m['digest']) for m in current.get('media', [])]
                link['approved_revision'] = current['revision']
                link['revision'] = current['revision']
                link['source_digest'] = _digest({'data':data, 'media':current.get('media', [])})
                approved += 1
    return approved
