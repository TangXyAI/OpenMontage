"""Presentation projection of registered resources and explicit bindings."""
from __future__ import annotations
import hashlib
from pathlib import Path
from lib.shared_resource_bindings import read_links, links_at
from lib.shared_resource_catalog import SharedResourceCatalog

ROLES = ('portrait_front', 'portrait_side', 'full_body_front_headless', 'full_body_side_headless', 'full_body_back_headed')


def _image(root: Path, item: object, character_id: str | None = None) -> str | None:
    if not isinstance(item, dict) or not isinstance(item.get('path'), str):
        return None
    relative = Path(item['path'])
    if relative.is_absolute() or '..' in relative.parts:
        return None
    target = root / relative
    try:
        boundary = root.resolve()
        if character_id is not None:
            prefix = ('assets', 'images', 'characters', character_id)
            if relative.parts[:4] != prefix:
                return None
            boundary = root.resolve().joinpath(*prefix)
            if boundary.resolve() != boundary:
                return None
        if not target.resolve().is_relative_to(boundary) or not target.is_file():
            return None
        digest = item.get('sha256')
        if digest and hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            return None
        return relative.as_posix()
    except OSError:
        return None


def build_resource_view(project_dir: Path, project_state: dict, catalog: SharedResourceCatalog, at: str | None = None) -> dict:
    artifacts = project_state.get('artifacts') or {}
    characters = (artifacts.get('short_drama_characters') or {}).get('characters', [])
    references = (artifacts.get('short_drama_reference_assets') or {}).get('character_references', [])
    refs = {}
    duplicates = set()
    for record in references:
        if not isinstance(record, dict) or not isinstance(record.get('character_id'), str):
            continue
        cid = record['character_id']
        if cid in refs:
            duplicates.add(cid)
        refs[cid] = record
    for cid in duplicates:
        refs.pop(cid, None)
    links = links_at(project_dir, at) if at else read_links(project_dir)
    history_items = catalog.list_at(at) if at else None
    historical_unverified = bool(at and (links is None or history_items is None))
    links = links or []
    by_local = {tuple(sorted(x['local_ref'].items())): x for x in links if isinstance(x.get('local_ref'), dict)}
    output = {'characters': [], 'scenes': [], 'props': [], 'wardrobe': [], 'other': list((project_state.get('resources') or {}).get('items', [])), 'diagnostics': []}
    output['diagnostics'].extend({'reason':f'人物 {cid} 的参考记录冲突，待确认'} for cid in sorted(duplicates))
    for person in characters:
        if not isinstance(person, dict) or not person.get('id'):
            continue
        cid = person['id']; ref = refs.get(cid, {}); portraits = dict(ref.get('shared_portraits') or {})
        for view in ref.get('views', []):
            if isinstance(view, dict) and view.get('role') in ROLES[:2]:
                portraits.setdefault(view['role'], view)
        result = {'id': cid, 'name': person.get('name', cid), 'type': person.get('importance', ''), 'portrait': _image(project_dir, portraits.get('portrait_front'), cid), 'baseline': _image(project_dir, ref.get('identity_baseline'), cid), 'outfits': []}
        groups = {x.get('outfit_id'):x for x in ref.get('outfits', []) if isinstance(x, dict)}
        for outfit in person.get('outfits', []):
            if not isinstance(outfit, dict) or not outfit.get('outfit_id'):
                continue
            oid = outfit['outfit_id']; group = groups.get(oid, {}); variants = group.get('variants', [])
            variant = variants[0] if len(variants) == 1 and isinstance(variants[0], dict) else {}
            views = variant.get('views') or []
            role_map = {v.get('role'): v for v in views if isinstance(v,dict) and v.get('role') in ROLES}
            if ref.get('reference_layout') == 'shared_identity_ghost_v1':
                role_map.update({r: portraits[r] for r in ROLES[:2] if r in portraits})
            local = {'kind':'wardrobe','character_id':cid,'id':oid}
            link = by_local.get(tuple(sorted(local.items())))
            try:
                current = catalog.get_current(link['shared_id']) if link else None
            except (OSError, ValueError, KeyError, TypeError):
                current = None
            result['outfits'].append({'id':oid, 'name':(current or {}).get('data',outfit).get('label',oid), 'shared_id':link.get('shared_id') if link else None, 'stale':bool(link and (not current or current['revision'] != link.get('approved_revision'))), 'ambiguous':len(variants)>1, 'states':[{'name':state if isinstance(state,str) else state.get('name') or state.get('state') or '状态资料', 'path':None if isinstance(state,str) else _image(project_dir,state.get('image'),cid)} for state in (outfit.get('states') if isinstance(outfit.get('states'),list) else []) if isinstance(state,(str,dict))], 'views':[{'role':role,'path':_image(project_dir,role_map.get(role),cid)} for role in ROLES]})
        output['characters'].append(result)
    # Unreferenced predecessors remain addressable by revision for history,
    # but are archived from the live library rather than shown as duplicates.
    referenced = set()
    references_known = True
    try:
        for project in catalog.root.parent.iterdir():
            if not project.is_dir() or project.is_symlink() or project.name.startswith(('.', '_')):
                continue
            project_links = links_at(project, at) if at else read_links(project)
            if project_links is None:
                if at:
                    historical_unverified = True
                continue
            referenced.update(link.get('shared_id') for link in project_links)
    except (OSError, ValueError):
        references_known = False
        historical_unverified = True
        if not at:
            output['diagnostics'].append('部分资源关联不可读取')
    current_items = []
    if not at:
        try:
            for resource_id, revision in catalog._index().items():
                if references_known and resource_id not in referenced:
                    continue
                try:
                    item = catalog.get_revision(resource_id, revision)
                    if item is None:
                        raise ValueError('missing revision')
                    current_items.append(item)
                except (OSError, ValueError, KeyError, TypeError):
                    output['other'].append({'id':f'unavailable:{resource_id}', 'title':f'资源 {resource_id}', 'status':'资源不可用', 'availability':'unavailable', 'unavailable_reason':'资源记录无法核验'})
                    output['diagnostics'].append({'reason':f'资源 {resource_id} 不可用'})
        except (OSError, ValueError, AttributeError):
            output['diagnostics'].append({'reason':'资源目录不可用'})
    for item in (history_items or [] if at else current_items):
        if references_known and item['id'] not in referenced:
            continue
        if item['kind'] not in ('scene','prop','wardrobe'):
            continue
        matching = [x for x in links if x.get('shared_id') == item['id']]
        data = item.get('data') or {}
        entry = {'id':item['id'], 'name':data.get('name') or data.get('label') or '未命名资源', 'data':data, 'revision':item['revision'], 'media':item.get('media', []), 'linked':bool(matching), 'stale':any(x.get('approved_revision') != item['revision'] for x in matching)}
        output[{'scene':'scenes','prop':'props','wardrobe':'wardrobe'}[item['kind']]].append(entry)
    output['binding_options'] = [dict(local_ref=x['local_ref'], revision=x['revision'], shared_id=x['shared_id']) for x in links if isinstance(x.get('local_ref'), dict)]
    if at:
        output['characters'] = []; output['other'] = []; output['binding_options'] = []
        if historical_unverified:
            output['scenes'] = []; output['props'] = []; output['wardrobe'] = []
            output['diagnostics'].append('历史资源不可核验')
    return output
