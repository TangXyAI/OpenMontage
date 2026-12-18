"""Connect structured project objects without inferring relationships."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from lib.shared_resource_bindings import edit_links
from lib.shared_resource_catalog import InvalidMedia, RevisionConflict, SharedResourceCatalog


def _read(path: Path) -> dict:
    try:
        value = json.loads(path.read_text('utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _digest(data: dict) -> str:
    return hashlib.sha256(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def project_objects(project_dir: Path, artifacts: dict | None = None) -> list[tuple[dict, dict]]:
    root = Path(project_dir) / 'artifacts'
    artifacts = artifacts or {}
    outline = artifacts.get('short_drama_outline') or _read(root / 'short_drama_outline.json')
    art = artifacts.get('short_drama_art') or _read(root / 'short_drama_art.json')
    characters = artifacts.get('short_drama_characters') or _read(root / 'short_drama_characters.json')
    items = []
    # Prefer the more complete scene record when the same explicit ID occurs in art.
    art_scenes = {x['id']: x for x in art.get('scenes', []) if isinstance(x, dict) and isinstance(x.get('id'), str)}
    seen = set()
    for scene in [*outline.get('scenes', []), *art.get('scenes', [])]:
        if isinstance(scene, dict) and isinstance(scene.get('id'), str) and scene['id'] not in seen:
            seen.add(scene['id'])
            items.append(({'kind': 'scene', 'id': scene['id']}, art_scenes.get(scene['id'], scene)))
    for prop in outline.get('props', []):
        if isinstance(prop, dict) and isinstance(prop.get('id'), str):
            items.append(({'kind': 'prop', 'id': prop['id']}, prop))
    for character in characters.get('characters', []):
        if not isinstance(character, dict) or not isinstance(character.get('id'), str):
            continue
        for outfit in character.get('outfits', []):
            if isinstance(outfit, dict) and isinstance(outfit.get('outfit_id'), str):
                items.append(({'kind': 'wardrobe', 'character_id': character['id'], 'id': outfit['outfit_id']}, outfit))
    return items


def _media_for(project_dir: Path, ref: dict, catalog: SharedResourceCatalog, artifacts: dict | None = None) -> list[dict]:
    inventory = (artifacts or {}).get('short_drama_reference_assets') or _read(project_dir / 'artifacts' / 'short_drama_reference_assets.json')
    candidates = []
    if ref['kind'] == 'scene':
        candidates = [x for x in inventory.get('scene_images', []) if isinstance(x, dict) and x.get('scene_id') == ref['id']]
    elif ref['kind'] == 'wardrobe':
        for person in inventory.get('character_references', []):
            if not isinstance(person, dict) or person.get('character_id') != ref['character_id'] or person.get('reference_layout') != 'shared_identity_ghost_v1':
                continue
            for group in person.get('outfits', []):
                if isinstance(group, dict) and group.get('outfit_id') == ref['id'] and len(group.get('variants', [])) == 1:
                    variant = group['variants'][0]
                    if isinstance(variant, dict):
                        candidates.append({'path': variant.get('anchor_path'), 'sha256': variant.get('anchor_sha256'), 'role': 'garment_anchor'})
    media = []
    for image in candidates:
        try:
            digest = catalog.store_media(project_dir, image.get('path'), image.get('sha256'))
        except (InvalidMedia, TypeError):
            continue
        media.append({key: image[key] for key in ('view_id','location_id','role') if isinstance(image.get(key), str)} | {'digest': digest})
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
            media = _media_for(project_dir, ref, catalog, artifacts)
            digest = _digest({'data':data, 'media':media})
            if matches:
                link = matches[0]
                if link.get('source_digest') != digest:
                    # Only a change in this project's own structured source may update the catalog.
                    try:
                        updated = catalog.put_current({'id': link['shared_id'], 'kind': ref['kind'], 'data': data, 'media': media}, link['revision'])
                    except (RevisionConflict, ValueError):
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
