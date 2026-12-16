# Storyboard Phase — `visual_design` Internal Reference

> **Internal phase.** This file documents the storyboard phase inside the
> single `visual_design` stage. It is not an independent stage, has no sub-stage
> gate, and writes no separate checkpoint.

## Purpose

Turn the approved screenplay, staging, and bibles into the upstream three-layer storyboard inside `visual_design`: episode, video-generation segment, and cut/shot. This phase writes shot specifications and prompts; it does not generate images or video.

## Inputs and Output

- Inputs: brief, short_drama_outline, short_drama_characters, short_drama_art, short_drama_script, short_drama_staging, and approved short_drama_reference_assets.
- Output: short_drama_storyboard in the native storyboard.json structure.

## Process

1. Read skills/short-drama/upstream/novel-storyboard/SKILL.md and its storyboard-pass, shot-writing, schema, frame, and H3 prompt references.
2. Seed the storyboard from the approved script, outline, character bible, and art bible using the vendored storyboard helper.
3. For each scene, copy the approved opening blocking sentence from short_drama_staging into that scene's first segment. This is an automatic handoff; do not ask the user to copy it manually.
4. For every segment, author `ambientMotion`: one Chinese sentence of continuous, visible background motion drawn only from the approved location image and art bible. It must describe motion that is present at the first frame and continues through the segment; never invent people, props or story facts. For every cut whose `camera` is not `Static Shot` / `固定` / `静止`, author `cameraTrigger`: the in-frame action that starts the cut's single camera movement, plus where the camera settles. The trigger must be an action already present in that cut's beats. If a scene genuinely has no movable element (a locked-off detail insert), write `ambientMotion: "无（固定机位静物特写）"` and state the reason in review. Use `skills/creative/shot-camera-vocabulary.md` for `lens`, `cameraPosition`, `composition`, `eyeline`, `focus`, `lighting` and `camera` wording. For medium and close shots, set `cut.sizeDetail` to the 8-level term (中全景/中景/中近景 or 近景/特写); for other sizes it is optional. Cut lighting remains an override: leave it empty when the approved scene lighting governs, and set it only when this cut's light differs. When that override differs from the approved anchor, declare a `locationViewId` for a view keyed by `(role, facing, lighting_state)`; the view is derived from the same scene anchor but carries its own lighting state. A `connection` view may carry a second approved anchor in `secondary_inputs`; the main space validates against the primary anchor and the second space against the second anchor, without merging their inventories. Consume the scene's `ambientBaseline` and `soundBaseline` from approved staging; `soundBaseline` is carried by the H3 `overall_soundscape` and the Seedance `soundscape`; a deliberate deviation needs a segment `note`.
5. Assign every script beat to exactly one ordered cut. Preserve per-episode timing, scene boundaries, character/prop references, frame prompts, and the upstream segment-level H3 prompt.
   For wardrobe-enabled characters, the first draft records only `outfit_context`; after the character outfit definitions and packs are approved, backfill `character_outfits` for each cut from the actual approved script, continuity and confirmed outfit contexts. Record `{character_id, outfit_id, variant_id, version}` once per visible character in `cut.characters` order; exclude `VO`. Use an explicitly selected special variant only for its intended shot. Include the choices and evidence in storyboard review and allow the user to correct them in conversation. Missing or ambiguous choices remain unresolved; never select them through keywords or regular expressions. Legacy characters and storyboards retain their existing binding contract.
6. Keep the upstream storyboard prompt as the narrative source of truth. Each cut will later become one independent MP4; the assets director derives a provider-bound single-shot prompt per cut without editing this artifact.
7. The orchestrating language model reviews `dialogue-fit`, `h3-lang`, `frame-prompt`, `seedance-shot`, and `size-phrase` against the complete storyboard and actual script, outline, character and art context. Save its real model identifier, verdict and specific evidence under `semantic_review` with `method: "llm"`, `model`, `source: semanticSource(storyboard, {script, outline, cast, art})`, and `checks` mapping each id to `{ok: boolean, detail: "<evidence>"}`. The helper is in `skills/short-drama/upstream/semantic-review.mjs`; set missing context values to `null`. Do not infer meaning, language, timing or dialogue duration from regex, keywords or fixed action/character rates. Re-review after storyboard or context changes; missing/stale checks remain pending.
8. Validate with the vendored storyboard helper against outline, character, art, and script artifacts. Include optional shot recipes only when the project supplies a shot-recipe library.
9. Before checkpointing while `visual_design` is still open, run `node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs storyboard --project-root "<project_root>" --storyboard "<storyboard.json>" --staging "<staging.json>" --script "<script.json>" --scene-map "<scene_map.json>" --art "<art.json>" --reference-assets "<merged_inventory.json>"` and fix every missing `ambientMotion` / `cameraTrigger`. Warnings about `cameraTrigger` on a static shot must be removed. This mid-stage form uses explicit inputs. After the stage's final approval, re-run the same check with `--visual-design-checkpoint "<checkpoint_visual_design.json>"` as the final consistency re-check bound to the completed checkpoint. The command no longer auto-reads removed per-stage art/staging checkpoints.
10. Save the native storyboard.json and structured review data in the project for the Dashboard.
11. Record the approved storyboard in the current `visual_design` checkpoint metadata. This is not a sub-stage gate; the single `visual_design` final gate is the only human gate.

## Boundary

Do not generate keyframes, scene images, voice, or video here. Location anchors must already be approved before grounding, and every view this storyboard references must be approved before the `visual_design` final gate. A prompt or keyframe description is not a replacement for a generated scene sheet.

## Review

Confirm full beat coverage, cut duration and segment limits, dialogue-to-cut assignment, H3 prompt alignment, scene/character/prop references, and exact blocking handoff. Confirm every segment's `ambientMotion` is continuous, visible and drawn only from approved scene elements, and every non-static cut's `cameraTrigger` names an in-frame trigger with exactly one movement and a settle point. The upstream storyboard quality gates must pass before the storyboard is approved.

## Multiple physical locations in one narrative scene

A cut in a declared physical location carries `locationId` as well as `locationViewId`; the selected approved view must belong to that exact location and original narrative scene. Divide video-generation segments at physical-location changes: all cuts in a segment share `segment.locationId`, and `baselineLocationId` explicitly binds that location's staging baselines. Preserve the screenplay sceneIndex and narrativeSegmentId; several video segments may cover one narrative segment. Provide lighting per physical art location or explicitly per cut, and carry that location's own ambience and sound. Review natural-language fit with the required model semantic review rather than using keywords to infer scene or meaning.
