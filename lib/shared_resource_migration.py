"""Connect structured project objects without inferring relationships."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from lib.shared_resource_bindings import edit_links
from lib.shared_resource_catalog import RevisionConflict, SharedResourceCatalog


def _read(path: Path) -> dict:
    try:
        value = json.loads(path.read_text('utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _digest(data: dict) -> str:
    return hashlib.sha256(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def project_objects(project_dir: Path) -> list[tuple[dict, dict]]:
    root = Path(project_dir) / 'artifacts'
    outline = _read(root / 'short_drama_outline.json')
    art = _read(root / 'short_drama_art.json')
    characters = _read(root / 'short_drama_characters.json')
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


def migrate_project(project_dir: Path, catalog: SharedResourceCatalog) -> dict:
    project_dir = Path(project_dir)
    diagnostics = []
    with edit_links(project_dir) as links:
        for ref, data in project_objects(project_dir):
            matches = [x for x in links if x.get('local_ref') == ref]
            if len(matches) > 1:
                diagnostics.append({'local_ref': ref, 'reason': '关联不唯一'})
                continue
            digest = _digest(data)
            if matches:
                link = matches[0]
                if link.get('source_digest') != digest:
                    # Only a change in this project's own structured source may update the catalog.
                    try:
                        updated = catalog.put_current({'id': link['shared_id'], 'kind': ref['kind'], 'data': data}, link['revision'])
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
                    current = catalog.put_current({'id': shared_id, 'kind': ref['kind'], 'data': data}, None)
                except RevisionConflict:
                    current = catalog.get_current(shared_id)
            if current is None or current['kind'] != ref['kind']:
                diagnostics.append({'local_ref': ref, 'reason': '资源不可用'})
                continue
            links.append({'local_ref': ref, 'shared_id': shared_id, 'revision': current['revision'], 'source_digest': digest})
    return {'diagnostics': diagnostics}
