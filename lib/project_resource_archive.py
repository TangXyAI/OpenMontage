"""Copy project-scoped resource history into the common immutable archive."""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
from lib.shared_resource_catalog import SharedResourceCatalog, _atomic, _digest

RESOURCE_ARTIFACTS={'short_drama_characters','short_drama_reference_assets','short_drama_art','short_drama_outline','asset_manifest'}


def _project_dir(project:Path,catalog:SharedResourceCatalog)->Path:
    root=Path(project).resolve(); base=catalog.root.parent.resolve()
    if root.parent != base or not root.is_dir():
        raise ValueError('invalid project boundary')
    return catalog.root/'archive'/'projects'/root.name


def _write_once(target:Path,data:bytes)->None:
    digest=hashlib.sha256(data).hexdigest()
    if target.is_symlink() or target.name != digest+'.json':
        raise ValueError('invalid archive path')
    if target.exists():
        if target.read_bytes()!=data: raise ValueError('archive conflict')
    else: _atomic(target,data)


def _media_records(value):
    if isinstance(value,dict):
        if isinstance(value.get('path'),str) and isinstance(value.get('sha256'),str): yield {'path':value['path'],'sha256':value['sha256']}
        if isinstance(value.get('anchor_path'),str) and isinstance(value.get('anchor_sha256'),str): yield {'path':value['anchor_path'],'sha256':value['anchor_sha256']}
        for child in value.values(): yield from _media_records(child)
    elif isinstance(value,list):
        for child in value: yield from _media_records(child)


def _resolved_checkpoint(snapshot:dict,catalog:SharedResourceCatalog)->dict:
    artifacts=snapshot.get('artifacts')
    if not isinstance(artifacts,dict): return snapshot
    resolved=dict(artifacts)
    for key in RESOURCE_ARTIFACTS:
        value=artifacts.get(key)
        if not isinstance(value,dict) or not isinstance(value.get('path'),str) or not isinstance(value.get('sha256'),str): continue
        try:
            digest=_digest(value['sha256']); source=catalog.root/'archive'/'media'/digest
            if source.is_symlink(): continue
            data=source.read_bytes()
            if hashlib.sha256(data).hexdigest()!=digest: continue
            payload=json.loads(data)
            if isinstance(payload,dict): resolved[key]=payload
        except (OSError,ValueError,TypeError): continue
    return {**snapshot,'artifacts':resolved}


def archive_project_history(project:Path,catalog:SharedResourceCatalog)->list[dict]:
    project=Path(project); dest=_project_dir(project,catalog)/'checkpoints'; diagnostics=[]
    folder=project/'history'
    if not folder.is_dir() or folder.is_symlink(): return diagnostics
    processed=set(); missing={}
    def capture(value):
        for record in _media_records(value):
            try:
                _digest(record['sha256'])
                if record['sha256'] in processed: continue
                existing=catalog.root/'archive'/'media'/record['sha256']
                if existing.is_file() and not existing.is_symlink() and hashlib.sha256(existing.read_bytes()).hexdigest()==record['sha256']:
                    processed.add(record['sha256']); missing.pop(record['sha256'],None); continue
                shared=catalog.root/'media'/record['sha256']
                if shared.is_file() and not shared.is_symlink() and hashlib.sha256(shared.read_bytes()).hexdigest()==record['sha256']:
                    digest=record['sha256']
                else:
                    digest=catalog.store_media(project,record['path'],record['sha256'])
                media=catalog.root/'media'/digest; target=catalog.root/'archive'/'media'/digest
                raw=media.read_bytes()
                if target.is_symlink() or hashlib.sha256(raw).hexdigest()!=digest: raise ValueError('invalid historical media')
                if target.exists() and target.read_bytes()!=raw: raise ValueError('archive conflict')
                if not target.exists(): _atomic(target,raw)
                processed.add(record['sha256']); missing.pop(record['sha256'],None)
            except (OSError,ValueError,TypeError):
                missing.setdefault(record.get('sha256',''),set()).add(record.get('path',''))
    for source in folder.glob('*.json'):
        try:
            if source.is_symlink(): continue
            data=source.read_bytes(); snapshot=json.loads(data)
            artifacts=snapshot.get('artifacts') if isinstance(snapshot,dict) else None
            if not isinstance(artifacts,dict) or not RESOURCE_ARTIFACTS.intersection(artifacts): continue
            digest=hashlib.sha256(data).hexdigest(); _write_once(dest/(digest+'.json'),data)
            capture(artifacts)
            capture(_resolved_checkpoint(snapshot,catalog).get('artifacts',{}))
        except (OSError,ValueError,TypeError):
            diagnostics.append({'reason':'历史记录不可核验'})
    diagnostics.extend({'reason':'部分历史素材不可核验','sha256':digest,'paths':sorted(paths)} for digest,paths in missing.items())
    return diagnostics


def archive_resource_index(project:Path,catalog:SharedResourceCatalog,index:dict)->None:
    data=json.dumps(index,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
    digest=hashlib.sha256(data).hexdigest()
    target_index=_project_dir(project,catalog)/'indexes'/(digest+'.json')
    if target_index.exists() and not target_index.is_symlink() and target_index.read_bytes()==data:
        return
    _write_once(target_index,data)
    for record in _media_records(index):
        try:
            media_digest=catalog.store_media(project,record['path'],record['sha256'])
            target=catalog.root/'archive'/'media'/media_digest
            source=catalog.root/'media'/media_digest
            if target.is_symlink(): raise ValueError('invalid archive media')
            if not target.exists(): _atomic(target,source.read_bytes())
        except (OSError,ValueError,TypeError):
            continue


def _select(snapshot:dict,kind:str,entity_id:str,character_id:str|None):
    if kind=='other':
        return next((x for x in snapshot.get('items',[]) if isinstance(x,dict) and x.get('id')==entity_id),None), None
    artifacts=snapshot.get('artifacts') or {}
    if kind in ('scene','prop'):
        field='scenes' if kind=='scene' else 'props'
        art=artifacts.get('short_drama_art') or {}; outline=artifacts.get('short_drama_outline') or {}
        rows=[x for x in art.get(field,[]) if isinstance(x,dict) and x.get('id')==entity_id]
        if not rows: rows=[x for x in outline.get(field,[]) if isinstance(x,dict) and x.get('id')==entity_id]
        refs=artifacts.get('short_drama_reference_assets') or {}
        images=[x for x in refs.get('scene_images',[]) if isinstance(x,dict) and x.get('scene_id')==entity_id] if kind=='scene' else []
        if len(rows)>1 or (not rows and not images): return None,None
        return (rows[0] if rows else {'id':entity_id,'name':entity_id}),images
    cast=artifacts.get('short_drama_characters') or {}
    cid=character_id if kind=='outfit' else entity_id
    person=next((x for x in cast.get('characters',[]) if isinstance(x,dict) and x.get('id')==cid),None)
    if not person: return None, None
    data=person if kind=='character' else next((x for x in person.get('outfits',[]) if isinstance(x,dict) and x.get('outfit_id')==entity_id),None)
    refs=artifacts.get('short_drama_reference_assets') or {}
    references=[x for x in refs.get('character_references',[]) if isinstance(x,dict) and x.get('character_id')==cid]
    if len(references)!=1: return data, None
    ref=references[0]
    if kind=='outfit':
        groups=[x for x in ref.get('outfits',[]) if isinstance(x,dict) and x.get('outfit_id')==entity_id]
        ref=groups[0] if len(groups)==1 else None
    return data,ref


def _visible_media_records(data, refs, kind, entity_id, character_id):
    expected = character_id if kind == 'outfit' else entity_id if kind == 'character' else (data.get('associations') or {}).get('character_id') if kind == 'other' and isinstance(data, dict) else None
    for record in _media_records([data, refs]):
        path=Path(record['path'])
        parts=path.parts
        if path.is_absolute() or '..' in parts or any(part in ('', '.') for part in parts): continue
        if parts[:3] == ('assets','images','characters'):
            if not isinstance(expected,str) or len(parts)<5 or parts[3]!=expected: continue
        elif expected and kind in ('character','outfit'):
            continue
        if path.suffix.lower() not in ('.png','.jpg','.jpeg','.webp','.gif'):
            continue
        yield record


def project_resource_history(project:Path,catalog:SharedResourceCatalog,kind:str,entity_id:str,character_id:str|None=None,current:dict|None=None)->list[dict]:
    if kind not in ('character','outfit','scene','prop','other') or not isinstance(entity_id,str) or not entity_id:
        raise ValueError('invalid history query')
    folder=_project_dir(project,catalog)/('indexes' if kind=='other' else 'checkpoints')
    current_value,current_refs=_select(current or {},kind,entity_id,character_id)
    current_hash=hashlib.sha256(json.dumps([current_value,current_refs],ensure_ascii=False,sort_keys=True).encode()).hexdigest() if current_value else None
    seen=set(); result=[]
    for path in folder.glob('*.json') if folder.is_dir() else []:
        try:
            if path.is_symlink(): continue
            raw=path.read_bytes(); digest=hashlib.sha256(raw).hexdigest()
            if path.name!=digest+'.json': continue
            snapshot=json.loads(raw); snapshot=_resolved_checkpoint(snapshot,catalog); data,refs=_select(snapshot,kind,entity_id,character_id)
            if not isinstance(data,dict): continue
            fingerprint=hashlib.sha256(json.dumps([data,refs],ensure_ascii=False,sort_keys=True).encode()).hexdigest()
            if fingerprint in seen or fingerprint==current_hash: continue
            seen.add(fingerprint)
            candidates=[record for record in _media_records([data,refs]) if Path(record['path']).suffix.lower() in ('.png','.jpg','.jpeg','.webp','.gif')]
            allowed=list(_visible_media_records(data,refs,kind,entity_id,character_id))
            media=[]; media_seen=set(); media_unavailable=len(allowed)<len(candidates)
            for record in allowed:
                sha=record['sha256']; source=catalog.root/'archive'/'media'/sha
                if sha in media_seen or len(sha)!=64 or any(c not in '0123456789abcdef' for c in sha): continue
                media_seen.add(sha)
                try:
                    if source.is_symlink() or hashlib.sha256(source.read_bytes()).hexdigest()!=sha:
                        media_unavailable=True
                        continue
                    media.append({'digest':sha})
                except OSError:
                    media_unavailable=True
                    continue
            result.append({'revision':fingerprint,'snapshot':digest,'at':snapshot.get('timestamp'),'available':True,'mediaUnavailable':media_unavailable,'data':data,'media':media})
        except (OSError,ValueError,TypeError,AttributeError): continue
    return sorted(result,key=lambda x:x.get('at') or '',reverse=True)


def project_history_media(project:Path,catalog:SharedResourceCatalog,kind:str,entity_id:str,character_id:str|None,snapshot_id:str,media_digest:str)->bytes:
    from lib.shared_resource_catalog import _digest
    if kind not in ('character','outfit','scene','prop','other') or not entity_id: raise ValueError('invalid history query')
    snapshot_id=_digest(snapshot_id); media_digest=_digest(media_digest)
    folder=_project_dir(project,catalog)/('indexes' if kind=='other' else 'checkpoints')
    path=folder/(snapshot_id+'.json')
    if path.is_symlink(): raise ValueError('invalid snapshot')
    raw=path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=snapshot_id: raise ValueError('invalid snapshot')
    data,refs=_select(_resolved_checkpoint(json.loads(raw),catalog),kind,entity_id,character_id)
    if not data or not any(x['sha256']==media_digest for x in _visible_media_records(data,refs,kind,entity_id,character_id)): raise ValueError('media not associated')
    file=catalog.root/'archive'/'media'/media_digest
    if file.is_symlink(): raise ValueError('invalid media')
    content=file.read_bytes()
    if hashlib.sha256(content).hexdigest()!=media_digest: raise ValueError('invalid media')
    return content


def archive_all_projects(projects_root: Path) -> list[dict]:
    """Backfill every existing project's recorded history without moving it."""
    root=Path(projects_root); catalog=SharedResourceCatalog(root); issues=[]
    if not root.is_dir(): return issues
    try:
        issues.extend(catalog.archive_existing_history())
    except (OSError,ValueError,TypeError):
        issues.append({'reason':'公共资源历史归档不可用'})
    for project in root.iterdir():
        if project.is_symlink() or not project.is_dir() or project.name.startswith(('.', '_')): continue
        try:
            issues.extend({'project_id':project.name,**issue} for issue in archive_project_history(project,catalog))
            index=project/'resource-index.json'
            if index.is_symlink(): raise ValueError('invalid resource index')
            if index.is_file():
                data=json.loads(index.read_text(encoding='utf-8'))
                if isinstance(data,dict): archive_resource_index(project,catalog,data)
        except (OSError,ValueError,TypeError):
            issues.append({'reason':'项目历史归档不可用'})
    report=catalog.root/'archive'/'diagnostics.json'
    _atomic(report,json.dumps({'issues':issues},ensure_ascii=False,indent=2).encode('utf-8'))
    return issues
