export const EARLY_PACK_DIGESTS = ["source_character_sha256", "visual_style_sha256"];
const EARLY_PACK_MARKERS = [...EARLY_PACK_DIGESTS, "anchor_status", "anchor_stale", "anchor_stale_reason"];

function isNonemptyString(value) {
  return typeof value === "string" && value.length > 0;
}

export function isSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export const IMAGE_PROVENANCE = {
  source_prompt: isNonemptyString,
  source_prompt_sha256: isSha256,
  visual_style_sha256: isSha256,
  summary: isNonemptyString,
  version: (value) => isNonemptyString(value) || (Number.isInteger(value) && value > 0),
  source_tool: isNonemptyString,
  provider: isNonemptyString,
  model: isNonemptyString,
};

const anchorFields = Object.keys(IMAGE_PROVENANCE).map((field) => `anchor_${field}`);
const viewFields = [...Object.keys(IMAGE_PROVENANCE), "source_anchor_sha256"];

export function hasEarlyProvenance(record, views) {
  return EARLY_PACK_MARKERS.some((field) => Object.hasOwn(record, field)) ||
    anchorFields.some((field) => Object.hasOwn(record, field)) ||
    Object.keys(record).some((field) => /^anchor_(?:.*_)?prompt/.test(field)) ||
    views.some((view) => viewFields.some((field) => Object.hasOwn(view, field)));
}
