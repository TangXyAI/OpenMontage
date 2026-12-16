# Characters Phase — `visual_design` Internal Reference

> **Internal phase.** This file documents the character phase inside the single
> `visual_design` stage. It is not an independent stage, has no sub-stage gate,
> and writes no `checkpoint_characters.json`. All approvals are recorded in the
> current `visual_design` checkpoint and on the artifact rows.

## Purpose

Build the character bible and identity prompts from the adaptation outline and source material inside `visual_design`. Once the text is approved in conversation, the user can choose to generate character reference packs.

## Inputs and Outputs

- Inputs are the approved `short_drama_outline`, source material and approved brief. On revision, load the current `visual_design` checkpoint and the cumulative project `decision_log`.
- Outputs are `short_drama_characters` with the native text-only `cast.json` structure, the early `short_drama_reference_assets` inventory, and the cumulative `decision_log`.

## Text Bible Approval

1. Read skills/short-drama/upstream/novel-characters/SKILL.md.
2. Seed the roster from the approved outline so character membership and Cxx identity remain stable.
3. Read source evidence for aliases, relationships, appearance, and character arcs. Keep original-language evidence verbatim.
4. Produce profiles, image prompts, voice prompts, and character-sheet instructions according to the upstream language contract.
   For each new wardrobe-enabled profile, use the language model's understanding of the actual source and approved outline to propose `visual_identity` (face, build, hair, parameters) and a list of distinct `outfits`. Record each identity field as `{text, source, evidence}` and each outfit with `outfit_id`, `label`, `top`, `bottom`, `details`, `context`, `source`, `evidence`, `revision`, and `approval`; mark inferences honestly. The user may request changes in conversation. Only change the relevant draft, increment its revision, preserve the checkpoint history, and keep it pending until expressly approved. Never infer narrative semantics through keywords or regular expressions.
5. Run the vendored character validator and render its report under the project workspace.
6. Save the native payload as `short_drama_characters`. Present the text and prompts and request the user's explicit approval of this exact bible in conversation, recording it in the current `visual_design` checkpoint metadata. Do not end the stage here: `visual_design` has no sub-stage gate. Open image planning only after the user approves this exact bible. Archive and re-review any text revision before using it for images.
7. Offer the user an exact character selection, with recurring leads as a starting option. An explicit skip or an empty selection means no image tool calls. Record the approved skip or selection in the decision log. On an initial skip, emit `short_drama_reference_assets` with `version="1.0"`, `scene_images=[]` and `character_references=[]`, then record the skip in the `visual_design` checkpoint. On a revisit, retain unaffected approved packs.

## Project-specific character reference policy

Before planning any character reference image, check for `artifacts/character-reference-style-policy.json` under the active project root. If present, read it and its linked approved prompt examples, preserve its scope, and apply its active instructions to the exact proposed prompts and image reviews. Record the policy path and byte SHA-256 in the batch plan; bind the plan to the current checkpoint. Review the resulting images against the policy before requesting user approval. A policy document is guidance for the model and reviewer: structural validation alone does not establish visual compliance, and a stale or changed policy requires the proposed plan to be reviewed again. Existing approved images remain approved unless the user requests their revision.

## Shared identity and ghost wardrobe layout

For `reference_layout="shared_identity_ghost_v1"`, obtain the user's approval of a full-body identity baseline: women wear underwear and men wear briefs. Generate one front and one side portrait directly from that original identity; reuse the same two approved image files for every outfit. Present each outfit's first anchor as a ghost garment and shoes with no visible person. Each outfit then has three clothing views: front headless, side headless and full back with hair. Keep the existing five-role downstream order by resolving the two shared portraits and these three outfit views.

Every new request records the exact ordered inputs and actual image hashes. The original identity is the sole `edit_target`; for a clothing view, the approved person-free garment anchor is a second `garment_reference`. Never use a previous face-containing derivative as an input or composite faces. Record all ancestry in `generation_lineage`; do not exceed two edits along the longest path and never reset an edited image to an origin. Preserve all legacy assets and approvals. Prompts asking for neutral skin and unchanged color do not guarantee identical pixels; show the identity and portraits together for human or model review.

## Image Batch Plan

For wardrobe-enabled characters, defer outfit images until the storyboard demand list confirms they are actually needed in the character phase and the character bible is approved. For `shared_identity_ghost_v1`, follow the shared-identity instructions above and the corresponding section in `reference-assets-director.md`; the single-anchor derived-view instructions below apply only to the legacy wardrobe layout. A confirmed face/body identity baseline is shared, but each `(character_id, outfit_id, variant_id, version)` has its own approved full-body anchor and five-view pack. Before each image call run the `wardrobe-generation` validator described in `reference-assets-director.md` against the exact approved plan, the current `visual_design` checkpoint, request, character bible and inventory; a passing structural check never substitutes for visual approval. Reuse the approved current pack for the same combination. A special shot may use a separately approved variant without replacing the base pack. Record the special visual changes in its `visual_overrides` and bind `variant_sha256` to those exact changes; `purpose` is explanatory, not a substitute for visual provenance. The existing early-image workflow remains available for legacy single-outfit packs.

1. Run the OpenMontage capability preflight. Read the vendored `skills/short-drama/upstream/character-refs/SKILL.md` and its intake/model references for image design. Use the registry to choose an available `image_selector` route that supports both text-to-image and deriving views from an image. Read the selected tool's declared Layer 3 skill before prompting or calling it. If unavailable, present the capability menu and wait for a revised choice or explicit skip.
2. Present the exact character IDs and names, the representative sample character, the style, the selected tool/provider/model, aspect ratio, one anchor and five views for each character, total image count, estimated cost and project-relative output path for every image. Show sample spend and the total budget, including any retries covered by the plan. State that a later `text_only` proposal will use native scene images for H3 and will bind no character references.
3. Save the structured plan and its exact style object to `artifacts/reviews/character_image_batch_plan-v<N>.json`. Bind its project-relative path and SHA-256 to `metadata.review_artifacts.character_image_batch_plan` as `{path, sha256}` in the current `visual_design` checkpoint. Request explicit approval in conversation and record it in the same checkpoint. Require explicit approval of the whole plan and style before any image-generation call.
4. Append an approved decision with category `style_selection`, subject `Character reference visual style`, `user_approved=true`, and the approved object in `style_details`. Copy that object verbatim into `short_drama_reference_assets.metadata.character_reference_style`. Assign a new decision ID for a changed choice and retain the superseded option in `options_considered` with `rejected_because`. Reuse the latest decision when the exact style was already approved for this revision. Persist the decision and plan approval in the current `visual_design` checkpoint before generation.
5. For each image call, announce the approved tool, provider, model and whether it is a sample or batch item. For `image_selector`, pin `preferred_tool`, restrict `allowed_providers` to the approved provider, and bind the approved model or workflow and explicit project `output_path`. For the explicitly selected `image_gen__imagegen` session tool, record it as the execution tool, pass only the validated image inputs and copy the output to the approved project path. Stop if the approved route becomes unavailable.

## Anchor and Pack Approval

For sample review, save a versioned JSON snapshot with `character_id`, `path` and `sha256` from the matching partial inventory row's `character_id`, `anchor_path` and `anchor_sha256`. The snapshot's `sha256` is the digest of the image bytes. Bind the snapshot to the same checkpoint under `metadata.review_artifacts.character_anchor_sample` with its JSON file path and the SHA-256 of the JSON bytes.

1. Generate only the selected sample first, a front full-body anchor. Record it with `anchor_status="generated"` pending review. Present the actual image for comparison with the approved bible, checking identity, age, face, clothing, full-body framing and style. Set `anchor_status="approved"` only after explicit approval of those exact image bytes. Only then generate the other selected anchors and obtain the same approval for each.
2. For a refused anchor, save `anchor_status="rejected"` and rerun only that anchor in the next approved version. For a stale anchor, preserve the prior approval in history, record `anchor_stale` and `anchor_stale_reason`, and get new approval. Any views of a replaced anchor must be regenerated and reviewed against the new one. If a retry falls outside the approved scope or budget, get approval of the revised image plan before making the retry call.
3. Wait until all selected anchors are approved and their SHA-256 digests still match. Derive each set from each character's own approved anchor as the sole image reference, using `image_selector` and the approved text prompts. Keep the five views ordered as follows.

   - `portrait_front`
   - `portrait_side`
   - `full_body_front_headless`
   - `full_body_side_headless`
   - `full_body_back_headed`

   Count six images per character, including the separately reviewed anchor.

4. Update the schema-valid inventory as files arrive. Use `status="planned"` and `approved=false` until a pack has all five views, then use `status="generated"` and `approved=false` while the full pack awaits review. After explicit pack approval, recheck the paths, digests and approved anchor, then set `status="approved"` and `approved=true`. Verify each view’s `source_anchor_sha256` equals the approved `anchor_sha256` before registration. If any differ, mark the affected views and pack stale, then regenerate and review them. Register its five ordered views with `NarrativeAssets`, following the registration contract in `reference-assets-director.md`. The anchor remains in the review inventory. Record the approved packs in the current `visual_design` checkpoint; the final stage gate completes `visual_design` only after all selected packs are approved or the user explicitly skips the image flow.

## File Provenance and Resume

- For each new image reserve a unique project-relative path under `assets/images/characters/<character_id>/v<N>/`. Check that it resolves inside that character directory and has no `.` or `..` path segments. Give the anchor and each view distinct paths and never overwrite a file, even on a failed or rejected take. Store the new version and retain old files with their checkpoint history.
- Store `source_character_sha256` for the full approved profile row and `visual_style_sha256` for the approved style object. Compute both from compact UTF-8 JSON with recursively sorted object keys and unchanged array order, matching `canonicalJson` in `validate-short-drama-artifacts.mjs`. Record the exact source prompt, SHA-256 of its UTF-8 bytes, style digest, summary, version, source tool, provider/model, image path and SHA-256 of the file bytes. Use the `anchor_` fields for the anchor and the view fields for each derived image. At derivation, store `source_anchor_sha256` on each view from the exact approved anchor bytes supplied to the tool. Preserve this digest with its view across anchor revisions.
- Use the current `visual_design` checkpoint for all approval metadata. Keep the canonical bible, partial reference inventory and decision log in `artifacts` and record the pending approvals and reviewed digests in `metadata.partial_progress`. Bind review snapshots under `metadata.review_artifacts` using project-relative `{path, sha256}` references. Request the text, plan, sample, remaining anchor and pack approvals in conversation and record each one in the checkpoint metadata; these are approval records, not sub-stage gates. Resume from the stored approvals and check their digests before moving on.
- Set the manifest condition `character_image_batch_plan_ready` only for a nonempty selection on an approved text bible when its plan is ready for review. Set `character_anchor_sample_ready` when that plan is approved and the sample is ready for review. Set `character_reference_pack_ready` when the sample and each selected anchor are approved and a full pack is ready for review. On a skip or empty selection all three conditions are false.
- A profile or prompt revision invalidates affected provenance-bearing packs and their anchors/views. Record `stale` and `stale_reason` for affected packs/views and the corresponding anchor fields, preserve prior approvals and files in history, and rerun the applicable plan, anchor and pack gates before reuse. Reconcile revised character references into the later reference inventory without dropping existing scene records.

## Review

Confirm each Cxx ID maps to the outline, image prompts omit character names as required, voice prompts preserve approved dialogue/performance intent, and source evidence is traceable. For generated packs, verify the approved style, the six project-contained paths, the previewed image digests and the separate text, plan, anchor and pack approvals.
