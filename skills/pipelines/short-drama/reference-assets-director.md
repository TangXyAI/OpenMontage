# Reference Assets Director — Short Drama Pipeline

## Purpose

Create and approve the image files that ground staging. Merge the early character inventory with one approved, project-scoped reference image for each art scene.

## Inputs and Output

- Inputs are `short_drama_outline`, the current approved `short_drama_characters`, `short_drama_art`, the approved `proposal_packet`, and the cumulative `decision_log`. Load any early `short_drama_reference_assets` from `characters` as an optional input.
- Output: `short_drama_reference_assets`, plus the existing project `NarrativeAssets` catalog sidecar used by local RefMod tooling.

## Process

1. Read the vendored `novel-art` skill. Load the existing inventory on entry and preserve approved character records, including their paths, digests, style provenance and catalog IDs. On rework, merge the changed character rows by `character_id` and retain unaffected rows. Reconcile scene records by `scene_id`, retaining unaffected approved locations.

   Copy the exact approved style object from `proposal_packet.metadata.character_reference_style` into the merged `short_drama_reference_assets.metadata.character_reference_style` on every merge, including reuse-only runs. Refresh this field from the current approved proposal before validation if the stage resumed after a revision. Keep the style field absent for legacy inventories whose proposal has no approved style. If any provenance-bearing pack lacks an approved proposal style, send the proposal back for review. Review any stale or incomplete character row before planning its use.
2. Plan one location-image record for each scene in `short_drama_art` that lacks a current approved image. Use its approved prompt or the user's image for that exact location. Each new record starts as planned and unapproved.
3. For `identity_refmod`, reuse complete, current approved packs for the character IDs selected in the proposal. If some required packs were deferred, include only those in the image batch, using the approved character bible and style. Read the vendored `character-refs` skill and follow the anchor-first process and provenance rules in `characters-director.md`. For `text_only`, preserve early character records and plan only location images.
4. Copy any supplied image into the project, preserving its extension and leaving the user's source untouched. Use a new project-relative versioned path for every regenerated or replacement image, such as `assets/images/scenes/<scene_id>/v<N>/location.png` or `assets/images/characters/<character_id>/v<N>/<role>.png`. Check the path is unused before writing and never overwrite a prior version. Hash the actual project copy for review and downstream use.
5. Present the exact image batch, generation count, providers/models, aspect ratio, cost and output paths. Save the structured plan to `artifacts/image_batch_plan.json` and bind its project-relative path under checkpoint `metadata.review_artifacts.image_batch_plan` as `{path, sha256}`, using the file’s project-relative path and SHA-256 of its exact bytes. Checkpoint the planned artifact and wait for approval before any image-generation call. Bind subsequent sample review data and its project-relative image path under `metadata.review_artifacts.location_sheet_sample` as a `{path, sha256}` reference to a project-local JSON snapshot, marking it unapproved until confirmed.
6. If at least one location image must be generated, use the approved image tool/model and its declared Layer 3 skill to generate one representative sample. Record its digest and request separate sample approval before generating the remaining batch.
7. If all pending locations are supplied, present one supplied location as the sample and obtain review of its actual project-copy bytes before accepting the rest. Supplied locations need zero generation calls. On a rerun with no pending locations, carry forward the existing sample approval evidence.
8. For newly requested character references, generate a representative front full-body anchor first and pause at `character_anchor_confirmation`. After sample approval, obtain approval of each remaining anchor and confirm their hashes before producing their five derived views. Follow the version and provenance rules in `characters-director.md`. Use `image_selector` with the approved route and each character's own approved anchor as input for its derived views.
9. Checkpoint the merged inventory as `awaiting_human`, present the actual location and character images for final image approval, and end the turn. After approval, set accepted records to `status="approved"` and `approved=true`. Rejected or incomplete references cannot enter staging or RefMod extraction.
10. Run `validateReferenceAssets` on the merged, approved inventory as described below. Resolve any missing scene, hash or style error and recheck before registration or completion.
11. Register approved, current project copies with `lib.narrative_assets.NarrativeAssets.put_asset()` so `comfyui_refmod` has the required catalog. Use stable source IDs that distinguish approved versions, `kind="location"` or `kind="character"`, the scene or character ID as `entity_id`, and the project-relative path with source-tool/hash metadata. A location ID can include the approved image hash and version, for example `S01-loc-<hash12>-v<N>`. For a character, pass all five `{role, path}` records in order, set `path` to `portrait_front`, and include the ordered role/path/hash set digest in the ID, for example `C01-ref-<hash12>`. Store the `catalog_asset_id` on the inventory record. Reuse an early or legacy catalog ID after verifying the same approved paths and hashes. Leave old catalog entries in place for history and link only current approved records.
12. Call `record_refmod_usage()` with `project_refmod` for `identity_refmod` or `native_ref2va` for `text_only`. Record the selected local variant route ID and the matching conditioning decision-log ID.
13. Save the merged `short_drama_reference_assets` and its source report under `projects/<project_id>/artifacts/`. Checkpoint the stage as completed with `human_approved=True` after validator success, catalog registration and final image approval.

## Reference Inventory Validation

From the repository root, use the actual project root and JSON paths for the merged inventory, current approved art, character bible and proposal, and cumulative project decision log. If the approved payloads only exist in checkpoints, export their exact artifact values to project-local JSON for the check. Run before completing `reference_assets`.

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs reference-assets --project-root "<project_root>" --reference-assets "<merged_inventory_json>" --art "<approved_art_json>" --characters "<approved_characters_json>" --proposal "<approved_proposal_json>" --decision-log "<project_root>/decision_log.json"
```

The validator requires exactly one approved, hash-matching image per art scene. Inspect `stale_character_ids` even when the process exits successfully. Keep those IDs out of catalog registration and downstream bindings. For `identity_refmod`, match each selected ID to a complete, approved, current pack. For legacy proposals without an explicit ID list, retain every current approved canonical pack for per-cut resolution in `assets`, including packs reused from before this batch. The batch lists planned image work. If any required pack is stale or incomplete, send it back to the applicable character image approval gate. For `text_only`, continue with the validated locations and omit identity references from H3.

## Gates

- Staging requires exactly one approved location image per scene, with a project-relative path and lowercase SHA-256 digest.
- An image's current bytes must match its approved digest at staging time. If they differ, send the reference back for approval; do not trust the old approval.
- A character RefMod requires an approved pack with all five ordered views. Provenance-bearing packs also require their separate approved anchor. Legacy approved five-view packs retain their existing contract. A `text_only` proposal binds the approved scene image only.
- `NarrativeAssets` registration happens only after final image approval. The canonical `short_drama_reference_assets` remains the source of approval; the catalog is the integration record required by the existing RefMod tool.
- RefMod extraction itself stays in the later assets stage, so staging does not require a running H3 server.

## Review

Confirm every art-scene ID has exactly one approved image, each project's image bytes match its digest, the sample was separately reviewed, character views trace to the approved character bible, and the catalog points at the same approved project copies.
