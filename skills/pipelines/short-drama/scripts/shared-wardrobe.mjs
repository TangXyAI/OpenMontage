import { createHash } from 'node:crypto';

export const SHARED_WARDROBE_LAYOUT = 'shared_identity_ghost_v1';
export const SHARED_PORTRAIT_ROLES = ['portrait_front', 'portrait_side'];
export const GARMENT_VIEW_ROLES = ['full_body_front_headless', 'full_body_side_headless', 'full_body_back_headed'];
export const SHARED_VIEW_ROLES = [...SHARED_PORTRAIT_ROLES, ...GARMENT_VIEW_ROLES];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function validHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}
function byRole(rows, roles, label) {
  assert(Array.isArray(rows) && rows.length === roles.length, `${label} must have exactly ${roles.length} roles`);
  return roles.map(role => {
    const matches = rows.filter(row => row?.role === role);
    assert(matches.length === 1 && typeof matches[0].path === 'string' && matches[0].path, `${label} missing or duplicate ${role}`);
    return matches[0];
  });
}

/** Resolve the five legacy-facing roles without copying or inventing provenance. */
export function resolveSharedWardrobeViews(record, variant) {
  const portraits = record?.shared_portraits;
  assert(portraits && typeof portraits === 'object' && !Array.isArray(portraits), 'Shared portraits are missing');
  for (const role of SHARED_PORTRAIT_ROLES) assert(portraits[role]?.role === role, `Shared portrait key and role differ: ${role}`);
  const shared = byRole(SHARED_PORTRAIT_ROLES.map(role => portraits[role]), SHARED_PORTRAIT_ROLES, 'Shared portrait');
  const garment = byRole(variant?.views, GARMENT_VIEW_ROLES, 'Garment views');
  const resolved = [...shared, ...garment];
  assert(new Set(resolved.map(row => row.path)).size === resolved.length, 'Shared wardrobe contains duplicate view paths');
  const hashes = resolved.map(row => row.sha256).filter(validHash);
  assert(new Set(hashes).size === hashes.length, 'Shared wardrobe contains duplicate image hashes');
  return resolved;
}

/** Validate the actual ancestry, bytes and maximum edit depth of a recorded image. */
export function validateLineageGraph(nodes, requestedNodeId, options = {}) {
  assert(Array.isArray(nodes) && nodes.length > 0, 'Lineage nodes are missing');
  assert(typeof options.readBytes === 'function', 'Lineage readBytes is required');
  const nodesById = new Map();
  const paths = new Set();
  for (const node of nodes) {
    assert(node && typeof node.id === 'string' && node.id && !nodesById.has(node.id), 'Lineage node id is missing or duplicate');
    assert(typeof node.path === 'string' && node.path && !paths.has(node.path), 'Lineage image path is missing or duplicate');
    assert(validHash(node.sha256), 'Lineage image hash is invalid');
    nodesById.set(node.id, node);
    paths.add(node.path);
  }
  const depths = new Map();
  const visiting = new Set();
  function walk(id) {
    assert(nodesById.has(id), `Lineage input node missing: ${id}`);
    if (depths.has(id)) return depths.get(id);
    assert(!visiting.has(id), 'Lineage cycle detected');
    visiting.add(id);
    const node = nodesById.get(id);
    assert(Array.isArray(node.inputs), 'Lineage node inputs are missing');
    let depth;
    if (node.operation === 'origin') {
      assert(node.inputs.length === 0, 'Lineage origin cannot have inputs');
      assert(!nodes.some(other => other.id !== node.id && other.sha256 === node.sha256 && other.operation === 'edit'), 'Lineage origin conflicts with a known edited image');
      const e = node.origin_evidence;
      assert(e && ((e.kind === 'text_generation' && typeof e.source_tool === 'string' && e.source_tool && validHash(e.prompt_sha256)) ||
        (e.kind === 'supplied_original' && e.user_confirmed === true)), 'Lineage origin evidence is missing or unproven');
      depth = 0;
    } else {
      assert(node.operation === 'edit', 'Unknown lineage operation');
      const targets = node.inputs.filter(input => input?.role === 'edit_target');
      const garments = node.inputs.filter(input => input?.role === 'garment_reference');
      assert(targets.length === 1 && garments.length <= 1 && node.inputs.length === targets.length + garments.length, 'Invalid lineage input roles or edit target');
      assert(node.inputs[0]?.role === 'edit_target' && (node.inputs.length === 1 || node.inputs[1]?.role === 'garment_reference'), 'Invalid lineage input order');
      assert(new Set(node.inputs.map(input => input.node_id)).size === node.inputs.length, 'Duplicate lineage input');
      depth = 1 + Math.max(...node.inputs.map(input => walk(input.node_id)));
    }
    assert(depth <= 2, `Lineage edit depth exceeds two: ${id}`);
    const bytes = options.readBytes(node.path);
    assert(Buffer.isBuffer(bytes) || bytes instanceof Uint8Array || typeof bytes === 'string', `Lineage file unavailable: ${node.path}`);
    assert(createHash('sha256').update(bytes).digest('hex') === node.sha256, `Lineage file hash mismatch: ${node.path}`);
    visiting.delete(id);
    depths.set(id, depth);
    return depth;
  }
  return { depth: walk(requestedNodeId), nodesById };
}

/** Calculate the depth of an edit whose output does not yet exist. */
export function checkProposedEditDepth(nodes, inputNodeIds, options = {}) {
  assert(Array.isArray(inputNodeIds) && inputNodeIds.length >= 1 && inputNodeIds.length <= 2, 'Proposed edit needs one or two inputs');
  assert(new Set(inputNodeIds).size === inputNodeIds.length, 'Duplicate proposed input');
  const depth = 1 + Math.max(...inputNodeIds.map(id => validateLineageGraph(nodes, id, options).depth));
  assert(depth <= 2, 'Proposed edit depth exceeds two');
  return depth;
}
