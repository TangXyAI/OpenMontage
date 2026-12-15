# Reference Assets Notes — `visual_design` Internal Reference

> **Reference note, not a stage.** This file keeps the operational detail for
> the reference inventory, `NarrativeAssets` registration and wardrobe
> generation that now execute inside the character and scene phases of
> `visual_design`. It declares no independent stage and no separate checkpoint.
> Its gates live in `characters-director.md` (character packs) and in the
> scene/anchor and storyboard phases of the same stage.

## Purpose

Create and approve the image files that ground staging inside `visual_design`. Merge the early character inventory with one approved, project-scoped reference image for each art scene and each demanded camera view.

## Inputs and Output

- Inputs are `short_drama_outline`, the current approved `short_drama_characters`, `short_drama_art`, the approved `proposal_packet`, and the cumulative `decision_log`. Load any early `short_drama_reference_assets` from the character phase as an optional input.
- Output: `short_drama_reference_assets`, plus the existing project `NarrativeAssets` catalog sidecar used by local RefMod tooling.

## Process

1. Read the vendored `novel-art` skill. Load the existing inventory on entry and preserve approved character records, including their paths, digests, style provenance and catalog IDs. On rework, merge the changed character rows by `character_id` and retain unaffected rows; within a wardrobe-enabled row merge only the explicit `(outfit_id, variant_id, version)` without replacing other variants. Reconcile scene records by `scene_id`, retaining unaffected approved locations.

   Copy the exact approved style object from `proposal_packet.metadata.character_reference_style` into the merged `short_drama_reference_assets.metadata.character_reference_style` on every merge, including reuse-only runs. Refresh this field from the current approved proposal before validation if the `visual_design` stage resumed after a revision. Keep the style field absent for legacy inventories whose proposal has no approved style. If any provenance-bearing pack lacks an approved proposal style, send the proposal back for review. Review any stale or incomplete character row before planning its use.
2. Plan one location-image record for each scene in `short_drama_art` that lacks a current approved image. Use its approved prompt or the user's image for that exact location. Each new record starts as planned and unapproved.
3. For `identity_refmod`, reuse complete, current approved packs for the character IDs selected in the proposal. If some required packs were deferred, include only those in the image batch, using the approved character bible and style. Read the vendored `character-refs` skill and follow the anchor-first process and provenance rules in `characters-director.md`. For `text_only`, preserve early character records and plan only location images.
4. Copy any supplied image into the project, preserving its extension and leaving the user's source untouched. Use a unique project-relative path for every regenerated or replacement image, using descriptive names and content or unique identifiers rather than filename-plus-version-number names; never overwrite an earlier image. Check the path is unused before writing and never overwrite a prior version. Hash the actual project copy for review and downstream use.
5. Present the exact image batch, generation count, providers/models, aspect ratio, cost and output paths. Save the structured plan to `artifacts/image_batch_plan.json` and bind its project-relative path under checkpoint `metadata.review_artifacts.image_batch_plan` as `{path, sha256}`, using the file’s project-relative path and SHA-256 of its exact bytes. Record the planned artifact in the `visual_design` checkpoint metadata and request approval in conversation before any image-generation call. Bind subsequent sample review data and its project-relative image path under `metadata.review_artifacts.location_sheet_sample` as a `{path, sha256}` reference to a project-local JSON snapshot, marking it unapproved until confirmed.
6. If at least one location image must be generated, use the approved image tool/model and its declared Layer 3 skill to generate one representative sample. Record its digest and request separate sample approval before generating the remaining batch.
7. If all pending locations are supplied, present one supplied location as the sample and obtain review of its actual project-copy bytes before accepting the rest. Supplied locations need zero generation calls. On a rerun with no pending locations, carry forward the existing sample approval evidence.
8. For legacy character references, generate and approve a representative front full-body anchor before deriving five views from that anchor. For `shared_identity_ghost_v1`, follow the shared-identity request section below: approve the shared identity portraits and person-free outfit anchors; generate only the three outfit views from the identity baseline plus the approved garment reference. Do not synthesize or re-label sources.
9. Record the merged inventory and the actual location and character images for final image approval in the current `visual_design` checkpoint metadata. After approval, set accepted records to `status="approved"` and `approved=true`. Rejected or incomplete references cannot enter staging or RefMod extraction.
10. Run `validateReferenceAssets` on the merged, approved inventory as described below. Resolve any missing scene, hash or style error and recheck before registration or completion.
11. Register approved, current project copies with `lib.narrative_assets.NarrativeAssets` so `comfyui_refmod` has the required catalog. For legacy wardrobe use `put_wardrobe_asset(character_id, outfit_id, variant, baseline, description=...)`; for `shared_identity_ghost_v1` add `reference_record=character_record`. Register every selected current wardrobe variant; store its returned `catalog_asset_id` on that exact variant, without replacing its siblings. For locations and legacy character packs use `put_asset()`: stable source IDs distinguish approved versions, the scene or character ID is `entity_id`, and paths retain source-tool/hash metadata. A location ID can include the approved image hash and version, for example `S01-loc-<hash12>-v<N>`. For a legacy character, pass all five `{role, path}` records in order, set `path` to `portrait_front`, and include the ordered role/path/hash set digest in the ID, for example `C01-ref-<hash12>`. Reuse an early or legacy catalog ID after verifying the same approved paths and hashes. Leave old catalog entries in place for history and link only current approved records.
12. Call `record_refmod_usage()` with `project_refmod` for `identity_refmod` or `native_ref2va` for `text_only`. Record the selected local variant route ID and the matching conditioning decision-log ID.
13. Save the merged `short_drama_reference_assets` and its source report under `projects/<project_id>/artifacts/`. Record the merged inventory and final image approval in the current `visual_design` checkpoint metadata; the stage completes at its final gate only after validator success, catalog registration and final image approval.

## Reference Inventory Validation

From the repository root, use the actual project root and JSON paths for the merged inventory, current approved art, character bible and proposal, and cumulative project decision log. If the approved payloads only exist in checkpoints, export their exact artifact values to project-local JSON for the check. Run before completing the `visual_design` stage.

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs reference-assets --project-root "<project_root>" --reference-assets "<merged_inventory_json>" --art "<approved_art_json>" --characters "<approved_characters_json>" --proposal "<approved_proposal_json>" --decision-log "<project_root>/decision_log.json" --storyboard "<storyboard.json>"
```

The validator requires exactly one approved, hash-matching image per art scene. Inspect `stale_character_ids`, `stale_wardrobe_keys` and `invalid_wardrobe_packs` even when the process exits successfully. Keep those exact IDs or combination keys out of catalog registration and downstream bindings. For `identity_refmod`, match each selected ID and outfit to a complete, approved, current pack. For legacy proposals without an explicit ID list, retain every current approved canonical pack for per-cut resolution in `assets`, including packs reused from before this batch. The batch lists planned image work. If any required pack is stale or incomplete, send it back to the applicable character image approval gate. For `text_only`, continue with the validated locations and omit identity references from H3.

## Gates

### Shared identity and ghost wardrobe requests

For `shared_identity_ghost_v1`, record `execution_tool` as `image_selector` or the user's explicitly selected `image_gen__imagegen` session tool. Do not represent the session tool as a Python provider. An identity origin has no image inputs. Each shared portrait and ghost anchor uses the approved original identity as the sole `edit_target`; each of the three garment views uses ordered inputs `[edit_target, garment_reference]`, both with exact path, SHA-256 and lineage node ID. The garment reference must have an image-specific human or model review confirming that it contains no person. Validate the exact approved request and its actual input bytes before any call; for `image_selector`, set `require_ordered_image_inputs=true` and use a provider only if its request-specific `supports_ordered_image_inputs` hook explicitly confirms both inputs and their order. Unverified routes are blocked. A missing input, unsigned review, cycle, unproven origin or edit depth over two blocks generation. User-supplied originals retain the user's declaration as provenance rather than a claim that prior edits are impossible.

After generation, copy the actual image into the project, record its output node and exact inputs, and validate the resulting lineage before review. Each shared portrait is reviewed once per identity; each outfit anchor and its three views have their own visual approvals. Keep old-format references under their existing rules. Never feed failed or previously edited face outputs back into generation. Skin-color prompts and hashes do not prove pixel-identical faces; compare the actual baseline and portraits visually.

### On-demand wardrobe packs

The single-anchor instructions in this section apply to legacy wardrobe packs. Use `image_selector`, or the explicitly user-selected `image_gen__imagegen` session tool; never represent the latter as a Python provider. For `shared_identity_ghost_v1`, use the shared-identity request section above; keep the same explicit per-plan and per-image approvals without substituting a provider.

When an approved storyboard requires a confirmed outfit whose current pack is missing, return to the character phase without dropping approved scene images or unrelated character packs. Keep the approved inventory and prior image approvals in the `visual_design` checkpoint metadata and preserve unavailable history; keep downstream work blocked until the new pack has passed its explicit plan, identity baseline (if not already approved), outfit anchor and full-pack approvals. The storyboard and later assets stages must revalidate their own bindings and input hashes when resuming. Do not treat an unrelated stage approval as approval of a new batch.

Present the anticipated total cost and counts up front, then obtain **separate exact plans** as source images become available: the identity plan first; after the identity image is approved and hashed, an anchor plan; after that anchor is approved and hashed, a derived-view plan. Never invent a hash for an image that has not been produced. Reuse a previously approved current baseline or anchor when available. Each plan is project-local JSON with `visual_style_sha256`, `estimated_cost`, and `items[]`. Cost is normally a nonnegative number; an all-built-in session plan may instead use `estimated_cost: null` with a nonempty `cost_note` when the tool does not disclose the charge. Each item contains `stage` (`identity`, `anchor`, or `view`), `character_id`, `outfit_id`, `variant_id`, positive `version`, exact new project-relative `output_path`, the exact `source_tool`, `preferred_tool`, `provider`, `model`, `aspect_ratio`, exact `source_prompt` and `source_prompt_sha256`, and the current `identity_sha256`, `outfit_sha256` and `variant_sha256`. For a built-in session call set `source_tool`, `execution_tool` and `preferred_tool` to `image_gen__imagegen`. Its edit request must declare exactly one `inputs[]` item with `role="edit_target"`, path, SHA-256 and `lineage_node_id`; the character's `generation_lineage.nodes` must prove the input bytes and a maximum resulting edit depth of two. An identity generated from text instead declares an empty `inputs[]`. Anchor items additionally bind `identity_baseline_sha256` and the baseline as `reference_path`/`reference_sha256`; view items bind `identity_baseline_sha256`, `anchor_sha256`, and the anchor as `reference_path`/`reference_sha256`. Include exact counts, visual style, aspect ratios and budget in each human-facing plan. Bind each plan's project-relative path and SHA-256 under `metadata.review_artifacts.wardrobe_image_batch_plan` and request approval in conversation. On explicit approval, record `metadata.wardrobe_image_batch_approval={user_approved:true,plan_sha256:<exact approved plan hash>}` in the current checkpoint before generation. Retain old decisions and history; every revised or subsequent plan requires its own approval.

Create the unused project-contained output directory, without creating or overwriting the planned output file. Save the exact item to a project-local request JSON. Before **every** image call run:

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs wardrobe-generation --project-root "<project_root>" --visual-design-checkpoint "<checkpoint_visual_design.json>" --request "<exact_item.json>"
```

The command also accepts explicit inputs. Bind the exact approved character source with `--characters-checkpoint`; it never requires the removed `checkpoint_characters.json` or `checkpoint_reference_assets.json`:

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs wardrobe-generation --project-root "<project_root>" --characters "<characters.json>" --reference-assets "<reference_assets.json>" --checkpoint "<checkpoint.json>" --characters-checkpoint "<approved characters checkpoint>" --request "<exact_item.json>"
```

Use the exact tool, provider, model, prompt, reference path and output path from the validated item. For `image_selector` anchor and view calls, set `generation_mode="edit"` and pass `image_path` as the project-root-resolved `reference_path`; pin `preferred_tool`, `allowed_providers`, and the approved model. For a built-in edit, pass only the validated edit-target image to the session tool; do not silently add face references. Do not fall back to text-only generation or add unapproved reference images. A failed check blocks the call. `identity` needs an approved visual identity and outfit; `anchor` additionally requires the approved current identity baseline; `view` additionally requires the approved current outfit anchor. Separately obtain user approval of the actual image bytes for each image. Metadata flags are `wardrobe_image_batch_plan_ready`, `wardrobe_identity_baseline_ready`, `wardrobe_outfit_anchor_ready`, and `wardrobe_outfit_pack_ready`; leave them false when no corresponding work is pending. Do not auto-generate the next outfit or variant. `text_only` does not require identity images.

When the user has required each outfit to be edited directly from its own earlier image and the approved identity image has already reached two edits, an explicitly approved built-in **anchor** plan may set `source_policy="individual_source_revision"` and `source_variant_version` to the earlier version of that same outfit. Bind the actual earlier anchor as the sole edit target, keep the approved identity baseline as the visual standard rather than an input, and record both lineages. The validator requires the prior outfit image and the approved identity to share the same proven origin, checks their bytes, and refuses any third edit. The resulting image is a new unapproved anchor, not an approval of the old source or of the complete pack.

For a previously generated, individually approved built-in identity sample whose original approved session plan was recorded in the earlier single-sample format, bind the original plan, result, visual approval and actual lineage as `metadata.review_artifacts.wardrobe_session_{plan,result,approval,lineage}` and record `metadata.wardrobe_session_plan_approval` with the approved plan SHA-256. Bind its earlier approved style plan as `wardrobe_session_style_plan` before replacing the current batch plan. The lineage includes the exact historical character checkpoint proving the original identity. Validate the existing sample without rewriting history or pretending that its output did not exist:

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs wardrobe-session-result --project-root "<project_root>" --visual-design-checkpoint "<checkpoint_visual_design.json>"
```

The result check verifies the approved plan and visual approval, style, actual input/output bytes, historical origin and edit depth. It does not approve a complete wardrobe pack or authorize another image.

- Staging requires exactly one approved location image per scene, with a project-relative path and lowercase SHA-256 digest.
- An image's current bytes must match its approved digest at staging time. If they differ, send the reference back for approval; do not trust the old approval.
- A character RefMod requires an approved pack with all five ordered views. Provenance-bearing packs also require their separate approved anchor. Legacy approved five-view packs retain their existing contract. A `text_only` proposal binds the approved scene image only.
- `NarrativeAssets` registration happens only after final image approval. The canonical `short_drama_reference_assets` remains the source of approval; the catalog is the integration record required by the existing RefMod tool.
- RefMod extraction itself stays in the later assets stage, so staging does not require a running H3 server.

## Review

Confirm every art-scene ID has exactly one approved image, each project's image bytes match its digest, the sample was separately reviewed, character views trace to the approved character bible, and the catalog points at the same approved project copies.

## Rejected image archival

When a user explicitly rejects an image, record a rejection snapshot with `status="rejected"`, `user_approved=false`, exact project-relative image path and SHA-256. Use `lib.rejected_assets.archive_rejected` to move that image under the project-local `rejected/` directory; do not archive pending or approved images. The archive index keeps original and current paths and checksums. Preserve prior approved plan and review snapshot bytes. Use `resolve_rejected_history` only for explicit historical review or a separately approved editing input; production approval must continue to validate approved paths and hashes directly. Historical consumers not integrated with the resolver must report the old path unavailable rather than silently substitute. Use descriptive names with unique identifiers, not filename-plus-version-number names, for new samples and review artifacts; structured version fields remain governed by their schemas.

## Scene-design references for new location anchors

Before a new scene anchor request, follow the OpenPlan3D review instructions in `art-director.md`. Record the approved scene ID, review JSON and SHA-256, selected approved 2D or 3D view and its SHA-256, and the exact tool and model in the image batch plan. Verify the batch plan and design separately; an approved spatial diagram does not approve a generated anchor.

For `image_selector`, supply `scene_design_project_root`, `scene_design_review_path`, `scene_design_scene_id`, the exact `preferred_tool`, `generation_mode: "edit"`, and `image_path` pointing to the selected approved view. The selector validates the review and rejects missing, stale, wrong-scene or wrong-image input before routing. Never remove the review parameters to work around failure. If the selected provider cannot accept the view, explain the constraint and obtain the user's decision before changing the provider or treatment. Existing approved anchors can be reused and derived views still use their approved anchor as before.
