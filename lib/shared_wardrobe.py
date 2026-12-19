"""Resolve and verify shared-identity wardrobe images without editing them."""
from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any

PORTRAIT_ROLES = ('portrait_front', 'portrait_side')
GARMENT_ROLES = ('full_body_front_headless', 'full_body_side_headless', 'full_body_back_headed')
SHARED_LAYOUT = 'shared_identity_ghost_v1'


def validate_pack_style_compatibility(root: Path, record: Mapping[str, Any], variant: Mapping[str, Any]) -> bool:
    """Check a visual review and user approval bound to this exact seven-image pack."""
    ref = variant.get('style_compatibility_review')
    if not isinstance(ref, Mapping):
        return False
    def read_bound(reference: Mapping[str, Any]) -> dict:
        path, digest = reference.get('path'), reference.get('sha256')
        if not isinstance(path, str) or not isinstance(digest, str) or Path(path).is_absolute():
            raise ValueError('Compatibility evidence reference invalid')
        file = (root / path).resolve()
        if not file.is_relative_to(root.resolve()) or not file.is_file():
            raise ValueError('Compatibility evidence path invalid')
        data = file.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Compatibility evidence hash differs')
        value = json.loads(data)
        if not isinstance(value, dict):
            raise ValueError('Compatibility evidence invalid')
        return value
    review = read_bound(ref)
    approval = read_bound(review.get('user_approval') or {})
    baseline = record['identity_baseline']
    expected = [{'role':'identity_baseline','path':baseline['path'],'sha256':baseline['sha256']},
                {'role':'garment_anchor','path':variant['anchor_path'],'sha256':variant['anchor_sha256']}]
    expected += [{key: view[key] for key in ('role','path','sha256')} for view in resolve_shared_wardrobe_views(record, variant)]
    visual = review.get('visual_review') or {}
    if not (review.get('scope') == 'shared_wardrobe_pack_compatibility' and review.get('character_id') == record.get('character_id')
            and review.get('variant_id') == variant.get('variant_id') and review.get('version') == variant.get('version')
            and review.get('source_style_sha256') == baseline.get('visual_style_sha256')
            and review.get('target_style_sha256') == variant.get('visual_style_sha256') and review.get('images') == expected
            and visual.get('method') == 'llm' and isinstance(visual.get('model'), str) and visual['model']
            and visual.get('compatible') is True and isinstance(visual.get('detail'), str) and visual['detail']
            and approval.get('user_approved') is True and approval.get('character_id') == record.get('character_id')
            and approval.get('outfit_id') == review.get('outfit_id') and approval.get('variant_id') == variant.get('variant_id')
            and approval.get('version') == variant.get('version') and approval.get('images') == expected[1:]):
        raise ValueError('Compatibility evidence does not match this approved pack')
    groups = [group for group in record.get('outfits', []) if group.get('outfit_id') == review.get('outfit_id') and variant in group.get('variants', [])]
    if len(groups) != 1:
        raise ValueError('Compatibility outfit differs')
    return True


def resolve_shared_wardrobe_views(record: Mapping[str, Any], variant: Mapping[str, Any]) -> list[dict]:
    """Resolve exact five roles, retaining shared portraits and their own provenance."""
    portraits = record.get('shared_portraits')
    views = variant.get('views')
    if not isinstance(portraits, Mapping) or not isinstance(views, list) or len(views) != 3:
        raise ValueError('Shared wardrobe requires two portraits and three garment views')
    result = []
    for role in PORTRAIT_ROLES:
        item = portraits.get(role)
        if not isinstance(item, Mapping) or item.get('role') != role or not item.get('path'):
            raise ValueError(f'Shared wardrobe missing portrait {role}')
        result.append(dict(item))
    for role in GARMENT_ROLES:
        matches = [item for item in views if isinstance(item, Mapping) and item.get('role') == role]
        if len(matches) != 1 or not matches[0].get('path'):
            raise ValueError(f'Shared wardrobe missing or duplicate garment view {role}')
        result.append(dict(matches[0]))
    if len({v['path'] for v in result}) != 5:
        raise ValueError('Shared wardrobe requires five distinct image paths')
    hashes = [view.get('sha256') for view in result]
    if None in hashes or len(set(hashes)) != 5:
        raise ValueError('Shared wardrobe contains duplicate or missing image hashes')
    return result


def validate_shared_wardrobe_lineage(root: Path, record: Mapping[str, Any], variant: Mapping[str, Any]) -> None:
    """Verify current source bytes, image ancestry, approvals and edit depth."""
    character_id = record.get('character_id')
    if not isinstance(character_id, str) or not re.fullmatch(r'C[0-9]{2}', character_id):
        raise ValueError('Shared wardrobe character ID is invalid')
    root = root.resolve()
    directory = root / 'assets' / 'images' / 'characters' / character_id
    if directory.resolve() != directory:
        raise ValueError('Shared wardrobe character directory must not be a symlink')
    baseline = record.get('identity_baseline')
    lineage = record.get('generation_lineage')
    if not isinstance(baseline, Mapping) or not isinstance(lineage, Mapping) or not isinstance(lineage.get('nodes'), list):
        raise ValueError('Shared wardrobe identity or lineage is missing')
    nodes = {}
    paths = set()
    for node in lineage['nodes']:
        if not isinstance(node, Mapping) or not isinstance(node.get('id'), str) or not node['id'] or node['id'] in nodes:
            raise ValueError('Duplicate or invalid lineage node')
        rel = node.get('path')
        if not isinstance(rel, str) or not rel.startswith(f'assets/images/characters/{character_id}/') or rel in paths:
            raise ValueError('Duplicate or invalid lineage path')
        if any(part in ('', '.', '..') for part in rel.split('/')) or '\\' in rel:
            raise ValueError('Invalid lineage path')
        nodes[node['id']] = node
        paths.add(rel)
    visiting: set[str] = set()
    depths: dict[str, int] = {}
    def walk(node_id: str) -> int:
        if node_id in depths:
            return depths[node_id]
        if node_id in visiting:
            raise ValueError('Lineage cycle')
        node = nodes.get(node_id)
        if node is None:
            raise ValueError('Missing lineage node')
        visiting.add(node_id)
        inputs = node.get('inputs')
        if not isinstance(inputs, list):
            raise ValueError('Missing lineage inputs')
        if node.get('operation') == 'origin':
            evidence = node.get('origin_evidence', {})
            valid_generated = evidence.get('kind') == 'text_generation' and bool(evidence.get('source_tool')) and bool(re.fullmatch(r'[a-f0-9]{64}', str(evidence.get('prompt_sha256', ''))))
            valid_supplied = evidence.get('kind') == 'supplied_original' and evidence.get('user_confirmed') is True
            if any(other.get('id') != node_id and other.get('operation') == 'edit' and other.get('sha256') == node.get('sha256') for other in nodes.values()):
                raise ValueError('Lineage origin conflicts with a known edited image')
            if inputs or not (valid_generated or valid_supplied):
                raise ValueError('Unproven lineage origin')
            depth = 0
        elif node.get('operation') == 'edit':
            roles = [item.get('role') for item in inputs if isinstance(item, Mapping)]
            if roles not in (['edit_target'], ['edit_target', 'garment_reference']):
                raise ValueError('Invalid lineage input roles')
            ids = [item.get('node_id') for item in inputs]
            if len(set(ids)) != len(ids):
                raise ValueError('Duplicate lineage input')
            depth = 1 + max(walk(item) for item in ids)
        else:
            raise ValueError('Invalid lineage operation')
        if depth > 2:
            raise ValueError('Lineage edit depth exceeds two')
        file = (root / node['path']).resolve()
        if not file.is_relative_to(directory) or not file.is_file():
            raise ValueError('Lineage image path is invalid')
        if hashlib.sha256(file.read_bytes()).hexdigest() != node.get('sha256'):
            raise ValueError('Lineage image hash differs from approved bytes')
        visiting.remove(node_id)
        depths[node_id] = depth
        return depth
    def check(image: Mapping[str, Any], node_id: str) -> Mapping[str, Any]:
        node = nodes.get(node_id)
        if not node or node.get('path') != image.get('path') or node.get('sha256') != image.get('sha256'):
            raise ValueError('Image lineage binding differs')
        walk(node_id)
        return node
    if baseline.get('stale') or variant.get('stale') or variant.get('anchor_stale'):
        raise ValueError('Shared wardrobe identity or anchor is stale')
    if baseline.get('status') != 'approved' or baseline.get('identity_sha256') != variant.get('identity_sha256'):
        raise ValueError('Shared wardrobe identity digest differs')
    if baseline.get('visual_style_sha256') != variant.get('visual_style_sha256') and not validate_pack_style_compatibility(root, record, variant):
        raise ValueError('Shared wardrobe visual style differs')
    base_id = baseline.get('lineage_node_id')
    base_node = check(baseline, base_id)
    if base_node.get('operation') == 'origin':
        evidence = base_node.get('origin_evidence', {})
        if any(baseline.get(key) for key in ('source_image_path', 'source_anchor_sha256', 'source_baseline_sha256')):
            raise ValueError('Edited identity cannot be an origin')
        if evidence.get('kind') == 'text_generation' and (evidence.get('source_tool') != baseline.get('source_tool') or evidence.get('prompt_sha256') != baseline.get('source_prompt_sha256')):
            raise ValueError('Identity origin provenance differs')
    anchor_id = variant.get('anchor_lineage_node_id')
    anchor = {'path':variant.get('anchor_path'), 'sha256':variant.get('anchor_sha256')}
    anchor_node = check(anchor, anchor_id)
    if anchor_node.get('inputs') != [{'role':'edit_target','node_id':base_id}]:
        raise ValueError('Garment anchor identity source differs')
    review = variant.get('anchor_semantic_review', {})
    if not (review.get('approved') is True and review.get('image_sha256') == anchor['sha256'] and
            (review.get('method') == 'human' or (review.get('method') == 'llm' and review.get('model')))):
        raise ValueError('Garment image review is missing')
    for view in resolve_shared_wardrobe_views(record, variant):
        if view.get('stale') is True:
            raise ValueError('Shared wardrobe view is stale')
        if view.get('status') != 'approved' or view.get('approved') is not True:
            raise ValueError('Shared wardrobe view is not approved')
        if view.get('source_identity_baseline_sha256') != baseline.get('sha256'):
            raise ValueError('Shared wardrobe view identity hash differs')
        node = check(view, view.get('lineage_node_id'))
        portrait = view['role'] in PORTRAIT_ROLES
        expected = [{'role':'edit_target','node_id':base_id}]
        if not portrait:
            expected.append({'role':'garment_reference','node_id':anchor_id})
            if view.get('source_anchor_sha256') != variant.get('anchor_sha256'):
                raise ValueError('Shared wardrobe view garment hash differs')
        if node.get('inputs') != expected:
            raise ValueError('Shared wardrobe view inputs differ')
