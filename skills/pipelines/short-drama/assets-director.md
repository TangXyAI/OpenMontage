# Assets Director — Short Drama Pipeline

## Purpose

Generate the approved short-drama media assets. Singularity V2 Ref2VA makes one take per storyboard cut; every cut receives its own raw MP4. H3 native audio carries in-scene dialogue. TTS is reserved for voiceover.

## Inputs and Output

- Inputs: approved `proposal_packet`, `short_drama_storyboard`, `short_drama_reference_assets`, `short_drama_staging`, `short_drama_script`, and the project `NarrativeAssets` catalog.
- Output: `asset_manifest` with one raw video asset per cut plus any approved voiceover and music assets.

## Before Generation

1. Read `skills/creative/video-model-selection.md`, `.agents/skills/minimax-h3/SKILL.md`, `.agents/skills/comfyui/SKILL.md`, `skills/creative/minimax-h3-prompt-authoring.md`, and `skills/creative/minimax-h3-prompt-review.md`. Read selected TTS/music Layer 3 skills only when those routes are used.
2. Re-query route readiness. Confirm the approved Singularity V2 variant, API workflow, server, nodes, selected checkpoint/model stack, license, and current resource fit. If the route is unavailable, stop; do not start ComfyUI, download weights, or switch model/provider.
3. Verify every approved scene image again against its path and SHA-256 in `short_drama_reference_assets`. Any byte change invalidates staging and the image approval; send the project back to `reference_assets`/`staging`.
4. Read the approved `character_reference_strategy`. `identity_refmod` means `NarrativeAssets.refmod_usage.mode="project_refmod"` and requires a complete five-view pack plus available `comfyui_refmod`. `text_only` means `native_ref2va` and explicitly records that no identity RefMod will be used. A missing RefMod tool in the identity route blocks before generation; it is never an automatic change to text-only.
5. Load `NarrativeAssets(project_dir)`. For each storyboard cut, assign the stable ID `<segment.id>-C<two-digit cut ordinal>` (for example `E01-01-C01`). Resolve `scene_id` from the unique `short_drama_staging.scenes` row matching the episode and segment sceneIndex; resolve location/character `catalog_asset_id` values from approved `short_drama_reference_assets` records. Register the shot and link only those approved catalog assets. Never link a text description as an image asset. Store the approved episode-to-scene/cast mapping in the catalog.
6. Run `prepare-singularity-workflow.mjs` once per project. It validates the exact image, duration, H3-conditioning, sampler/model, video/audio decode, output, MP4-save, LoRA, and upscaler chain, then writes two atomic project copies. Select `workflow_variants.project_refmod` for `identity_refmod`, or `workflow_variants.native_ref2va` for `text_only`. The copies do not alter the source graph.
7. For `identity_refmod`, extract each unique approved image asset linked to the actual cuts using `comfyui_refmod` and only the tool's declared inputs: project IDs/paths, one explicit `server_url`, `asset_id`, approved `video_vae_name`, `concept_type`, and exactly one of `reference_path` or ordered `reference_images`. Use `background` for a location and `identity` for the five-view character. The tool applies and validates its fixed RefMod node settings internally; do not pass those internal node fields as tool arguments. The approved catalog paths must match exactly. After extraction, get each shot's ordered bindings through `NarrativeAssets.refmods_for_shot(shot_id, comfyui_workspace)`; stale/missing source or loader hashes block submission. `text_only` does not extract or claim identity Mods.
8. For `identity_refmod`, use the project-RefMod workflow copy and do not bind a native `reference_images.location` image at the same time: the existing injector rejects native Ref2VA images together with project RefMods. The location itself is represented by its approved location RefMod. For `text_only`, use the native Ref2VA copy, bind exactly the approved location image at `reference_images.location`, and send no `refmod_assets`.
9. Derive the exact shot batch plan by episode. Include shot count, approved workflow variant/hash, checkpoint, full model stack including LoRA and upscaler, ordered RefMod sources/labels when used, image hashes, integer H3 request durations, storyboard trim targets, output paths, native-dialogue/VO/music plan, cost, and compute assumptions. Write the empty `asset_manifest` and plan, checkpoint `assets` as `awaiting_human`, present the plan, and end the turn.

## RefMods and Per-Shot Video

After batch approval:

1. Before each shot review/submission, re-resolve the currently approved image bytes and ordered RefMod bindings. Rebuild the prompt labels and reference digest from those exact bindings. If a character image changed, re-extract the stale RefMod and create a fresh H3 prompt review; never reuse the old review.
2. Request an integer H3 duration of `max(3, ceil(storyboard_cut.seconds))` because the local tool accepts integer seconds and requires at least three. Retain the storyboard's original fractional target as `target_seconds`; the edit stage trims the generated take to that target. Place the required action and dialogue inside the retained target interval.
3. Build one provider-bound prompt per cut from the approved segment, assigned script beats, and references actually bound to the chosen graph. The native-image path uses the location image label. The project-RefMod path uses the ordered `<Picture N>` labels returned by `NarrativeAssets.refmods_for_shot`. Preserve the upstream segment prompt in `short_drama_storyboard`.
4. Include only in-scene dialogue assigned to this cut, preserving approved words and speaker identity. Exclude VO from H3 so TTS does not duplicate it. Leave audience-only score to the approved music track.
5. Run H3 prompt authoring and semantic review against the exact prompt, operation, submitted integer duration, actual graph variant, loaded references, and current reference hashes. Build `h3_prompt_review` with `lib.h3_prompt_review.build_h3_prompt_review()` and `reference_context_sha256()`. Pass it unchanged to `comfyui_video`.
6. Call `comfyui_video` directly with `model_family="minimax_h3_local"`, `operation="reference_to_video"`, the selected workflow copy, output node, matching workflow bindings, project paths, checkpoint, seed, and current `h3_prompt_review`. Supply `reference_images.location` only for native mode; supply ordered `refmod_assets` only for project-RefMod mode. Use one selected route for the whole project.
7. Generate one sample shot first. Save it to `projects/<project_id>/assets/video/<episode_id>/raw/<shot_id>.mp4`. Review the actual video and audio with the user before the remaining batch. For approved batches, create the raw output directory before generation and process cuts in bounded batches.
8. Keep asset rows schema-valid: raw row ID is `<shot_id>-raw`; use only fields permitted by `asset_manifest.schema.json` for each row, including `prompt`, `h3_prompt_review`, `model`, `provider`, `duration_seconds`, `refmod_asset_ids`, and `refmod_assets` where applicable. Put episode/segment/cut IDs, requested-vs-target duration, workflow path/hash, full stack, reference mode, and gate approval under `asset_manifest.metadata.short_drama_raw_assets[<raw_asset_id>]`. Do not add unrecognized per-asset fields.
9. Record separate approved TTS only for VO, and approved music according to `proposal_packet.production_plan.music_source`. Keep dialogue in H3-native shot audio. Record audio assets as standard manifest rows.

## Final Asset Gate

- Confirm exactly one raw video asset and MP4 file for every storyboard cut. Keep episode, scene, segment and cut provenance in the `metadata.short_drama_raw_assets` map.
- Inspect the whole shot batch and audio. Reconcile all output paths, prompt-review hashes, source/RefMod hashes and costs.
- Mark accepted assets approved and checkpoint `assets` as `awaiting_human` before edit. Do not start edit until this gate is approved.

## Review

Every storyboard cut maps to exactly one raw H3 MP4. The selected graph matches the approved route and reaches the selected output through the expected sampler and decoders. Actual prompt/reference hashes match the H3 review. Project RefMods use catalog-approved source paths, and the native image path is never combined with project RefMods. H3 audio carries only in-scene dialogue; TTS contains only VO. No unapproved provider, model, workflow, LoRA, or music change occurred.