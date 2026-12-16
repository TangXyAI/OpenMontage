# Staging Phase — `visual_design` Internal Reference

> **Internal phase.** This file documents the image-grounding phase inside the
> single `visual_design` stage. It is not an independent stage, has no sub-stage
> gate, and writes no separate checkpoint.

## Purpose

Plan every scene's opening positions from the approved screenplay and the actual approved location image, inside `visual_design`. Never infer scene geometry from a prompt.

## Inputs and Output

- Inputs: `short_drama_outline`, `short_drama_art`, `short_drama_script`, and approved `short_drama_reference_assets`.
- Output: `short_drama_staging` in the native staging JSON structure, with a verifiable image path and digest on each location.

## Process

1. Read the vendored `novel-staging` skill and its `read-pass.md`, `staging-pass.md`, and `schema.md` references.
2. For each screenplay scene location, join to exactly one `short_drama_reference_assets.scene_images` record where `status="approved"` and `approved=true`. Reject missing, duplicate, or non-approved matches.
3. Re-resolve the project-relative image path inside `projects/<project_id>/`, require the file to exist, and recompute SHA-256. It must equal the approved record's `sha256`. A path or byte mismatch blocks staging and sends the image back for approval.
4. Seed the staging artifact from the approved screenplay, art bible, and outline using the vendored helper under `projects/<project_id>/artifacts/staging/`. For every location record, set `readFrom="picture"`, `referenceImagePath` to the exact approved relative path, and `referenceImageSha256` to the digest just verified.
5. Read each actual image. Identify only objects visible in the image that people can stand beside or sit on, their bounding boxes, usable floor/seat areas, and top-view layout. Do not invent objects absent from the image.
6. Record every scene's visible inventory, each character's opening presence/item/side/along/posture/facing, extras and their location. Keep scene and character IDs aligned to the screenplay and outline.
7. For every scene, author `ambientBaseline` and `soundBaseline` as one sentence each. `ambientBaseline` describes continuous, visible background motion drawn only from the approved location image and art bible. `soundBaseline` describes the continuous ambient bed drawn from the scene's location and script action sounds, never restating dialogue. These are scene-level and written once; storyboard consumes them and does not write back. Also author `lightingDetail`: one Chinese sentence describing the light's direction, quality/colour temperature, lit surfaces and background contrast, drawn from the approved art lighting state; do not invent light effects.
8. Run the vendored staging validator with screenplay, art bible and outline inputs. Then run `validate-short-drama-artifacts.mjs staging` with the project root, approved reference artifact and staging JSON. Any hash, path, or one-to-one join mismatch blocks the stage.
9. Render the interactive Chinese staging report with `validate-short-drama-artifacts.mjs render-staging`. This wrapper passes the exact approved image paths to the vendored `renderHtml` function, so supplied PNG/JPG/WebP files appear in the report under their actual names and extensions.
10. Produce the exact opening blocking sentence for every scene with the vendored blocking command. Store each sentence in `short_drama_staging` for automatic insertion into the first storyboard segment/cut.
11. Record the grounded blocking and its reviewed image hashes in the current `visual_design` checkpoint metadata. This is not a sub-stage gate: continue the demand loop or proceed to the final stage gate.

## Review

Every staging location matches exactly one approved image record; its current bytes match the recorded hash, and the report points to that actual image file. Every screenplay scene appears exactly once; cast, extras and positions match the image. Upstream staging quality gates pass before storyboard can proceed.
## Multiple physical locations under a narrative scene

For an art scene with `locations`, create one image-grounded `locations[]` entry for each physical location using the same `sceneId` plus its explicit `locationId`, matching exactly one approved anchor path and SHA-256. Set the opening `locationId` explicitly on each staging scene; do not infer it from text. Each physical location records its own `ambientBaseline`, `soundBaseline`, and `lightingDetail` so a later segment cannot silently reuse a different room's baseline. When seeding via `seedFromScript`, an explicit `locationMap` can supply the opening `ep:scene` bindings; unresolved choices stay unresolved. Preserve the original screenplay scene IDs.
