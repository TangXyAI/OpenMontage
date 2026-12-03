# Reference Assets Director — Short Drama Pipeline

## Purpose

Create and approve the image files that ground staging. Every scene location needs one approved, project-scoped reference image. Character-reference images remain optional and derive only from the approved character bible.

## Inputs and Output

- Inputs: `short_drama_outline`, `short_drama_characters`, `short_drama_art`, and the approved `proposal_packet`.
- Output: `short_drama_reference_assets`, plus the existing project `NarrativeAssets` catalog sidecar used by local RefMod tooling.

## Process

1. Read the vendored `novel-art` skill. If character-reference images are requested, also read the vendored `character-refs` skill and its intake/model references.
2. Create one location-image record for every scene in `short_drama_art`. Use its approved image prompt, or an image supplied by the user for that exact location. Each new record starts as planned and unapproved.
3. If the proposal approved `identity_refmod`, create the five-view pack from the approved text-only character bible in this order: `portrait_front`, `portrait_side`, `full_body_front_headless`, `full_body_side_headless`, `full_body_back_headed`. Do not rewrite the character bible.
4. Copy any supplied image into the project workspace, preserving its original extension and leaving the user's source untouched. Store the copied file under `assets/images/scenes/` or `assets/images/characters/<character_id>/`; hash the project copy that will be reviewed and used downstream.
5. Present the exact image batch, generation count, providers/models, aspect ratio, cost and output paths. Save the structured plan to `artifacts/image_batch_plan.json` and bind its project-relative path under checkpoint `metadata.review_artifacts.image_batch_plan` as `{path, sha256}`, using the file’s project-relative path and SHA-256 of its exact bytes. Checkpoint the planned artifact and wait for approval before any image-generation call. Bind subsequent sample review data and its project-relative image path under `metadata.review_artifacts.location_sheet_sample` as a `{path, sha256}` reference to a project-local JSON snapshot, marking it unapproved until confirmed.
6. If at least one location image must be generated, use the selected image tool and its declared Layer 3 skill to generate one representative sample. Save it under the project image directory, record its digest and request a separate sample approval before generating the remaining batch.
7. If every location image is supplied, do not call an image-generation tool. Present one supplied location as the sample and obtain review of its actual project-copy bytes before accepting the rest of the supplied batch.
8. For requested character references, use the anchor-first flow. Wait for approval of the front full-body anchor before producing derived views. Record all five roles, project-relative paths and SHA-256 digests. Do not use upstream direct Codex/API/custom-command backends.
9. After final image approval, set accepted records to `status="approved"` and `approved=true`. Rejected or incomplete references cannot enter staging or RefMod extraction.
10. Register the approved project copies with `lib.narrative_assets.NarrativeAssets.put_asset()` so `comfyui_refmod` has the catalog it requires. Use stable source IDs that include the approved image hash (for example `S01-loc-<hash12>` and `C01-ref-<hash12>`), `kind="location"` / `kind="character"`, an entity ID of the scene/character, the project-relative path, and source-tool/hash metadata. For a character, pass all five `{role, path}` records in the required order and set `path` to the `portrait_front` file. If the same catalog ID already exists, verify that its paths and hashes still match; never replace a prior approved source in place.
11. Call `record_refmod_usage()` with the approved strategy: `project_refmod` for `identity_refmod`, or `native_ref2va` for `text_only`. Record the selected local variant route ID and the matching decision-log ID. This is catalog metadata, not a change to the selected H3 provider.
12. Save `short_drama_reference_assets` and its source report under `projects/<project_id>/artifacts/`. Keep image files and the catalog under the same project workspace.

## Gates

- Staging requires exactly one approved location image per scene, with a project-relative path and lowercase SHA-256 digest.
- An image's current bytes must match its approved digest at staging time. If they differ, send the reference back for approval; do not trust the old approval.
- A character RefMod requires an approved complete five-view bundle. A `text_only` proposal must not create identity RefMods.
- `NarrativeAssets` registration happens only after final image approval. The canonical `short_drama_reference_assets` remains the source of approval; the catalog is the integration record required by the existing RefMod tool.
- RefMod extraction itself stays in the later assets stage, so staging does not require a running H3 server.

## Review

Confirm every art-scene ID has exactly one approved image, each project's image bytes match its digest, the sample was separately reviewed, character views trace to the approved character bible, and the catalog points at the same approved project copies.
