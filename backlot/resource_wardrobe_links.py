"""Project explicit review lineage into non-persistent wardrobe group metadata."""
from __future__ import annotations
import hashlib
from pathlib import Path, PurePosixPath


def _image_in_character(path, character_id):
    if not isinstance(path,str) or '\\' in path or not isinstance(character_id,str): return False
    parts=PurePosixPath(path).parts
    return len(parts)>4 and parts[:4]==('assets','images','characters',character_id) and '..' not in parts


def _ref(value, role):
    rows=[x for x in value if isinstance(x,dict) and x.get('role')==role] if isinstance(value,list) else []
    if len(rows)!=1: return None
    path,sha=rows[0].get('path'),rows[0].get('sha256')
    return (path,sha) if isinstance(path,str) and isinstance(sha,str) and len(sha)==64 else None


def _verified_identity(root, identity, character_id):
    if not identity or not _image_in_character(identity[0],character_id): return False
    boundary=Path(root).resolve()/'assets'/'images'/'characters'/character_id
    try:
        if boundary.resolve()!=boundary: return False
        path=(Path(root)/identity[0]).resolve()
        if not path.is_relative_to(boundary) or not path.is_file(): return False
        return hashlib.sha256(path.read_bytes()).hexdigest()==identity[1]
    except OSError:
        return False


def derive_wardrobe_groups(items, root):
    """Group only explicit (character,outfit) and exact input lineage for the same shot."""
    anchors={}
    for item in items:
        item.pop('wardrobe_group',None)
        item.pop('wardrobe_group_role',None)
    for item in items:
        detail=item.get('details'); assoc=item.get('associations') or {}
        if not isinstance(item.get('review_ref'),dict) or not isinstance(detail,dict) or item.get('availability')!='available': continue
        cid,oid=detail.get('character_id'),detail.get('outfit_id')
        path,sha=item.get('path'),item.get('sha256'); shot=assoc.get('shot_id')
        if not all(isinstance(x,str) and x for x in (cid,oid,path,sha,shot)): continue
        if detail.get('path')!=path or detail.get('sha256')!=sha or not _image_in_character(path,cid): continue
        if assoc.get('character_id') not in (None,cid) or assoc.get('outfit_id') not in (None,oid): continue
        identity=detail.get('input'); identity=_ref([identity], 'edit_target')
        group={'character_id':cid,'outfit_id':oid}
        key=(shot,path,sha)
        anchors.setdefault(key,[]).append((group,identity,item))
    for candidates in anchors.values():
        groups={(x[0]['character_id'],x[0]['outfit_id']) for x in candidates}
        if len(groups)!=1: continue
        for group,_,item in candidates:
            item['wardrobe_group']=group
            item['wardrobe_group_role']='anchor'
    identities={}
    for item in items:
        detail=item.get('details'); assoc=item.get('associations') or {}
        if not isinstance(item.get('review_ref'),dict) or not isinstance(detail,dict) or item.get('availability')!='available': continue
        shot=assoc.get('shot_id'); garment=_ref(detail.get('inputs'),'garment_reference'); identity=_ref(detail.get('inputs'),'edit_target')
        if not isinstance(shot,str) or garment is None or identity is None: continue
        candidates=anchors.get((shot,*garment),[])
        eligible=[]
        for group,source_identity,anchor in candidates:
            if source_identity!=identity or anchor.get('wardrobe_group')!=group: continue
            key=(group['character_id'],identity)
            if key not in identities: identities[key]=_verified_identity(root,identity,group['character_id'])
            if identities[key]: eligible.append((group,anchor))
        groups={(x[0]['character_id'],x[0]['outfit_id']) for x in eligible}
        if len(groups)!=1: continue
        group=eligible[0][0]; cid=group['character_id']
        if not _image_in_character(item.get('path'),cid): continue
        if assoc.get('character_id') not in (None,cid) or assoc.get('outfit_id') not in (None,group['outfit_id']): continue
        item['wardrobe_group']=group.copy()
        item['wardrobe_group_role']='view'
        item['associations']={**assoc,'character_id':cid}
