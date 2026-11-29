# Edit Director — Short Drama Pipeline

## Purpose

Create one delivered MP4 for each approved storyboard cut and one isolated edit timeline per episode. Keep each original H3 take available for provenance and later re-edits.

## Inputs and Outputs

- Inputs: approved `asset_manifest`, `short_drama_storyboard`, `short_drama_script`, and `proposal_packet`.
- Outputs: canonical `short_drama_edit_decisions` plus the updated `asset_manifest` containing raw and delivered trimmed shots.

## Process

1. Read the `video_trimmer` and `audio_mixer` tool contracts and their declared Layer 3 skills before calling either tool. Make no new video, image, voice, or music generation calls.
2. Walk each episode's storyboard in order. Resolve exactly one raw H3 asset per cut by stable `shot_id`; confirm its episode, scene, segment, prompt-review evidence and path. Stop on missing or cross-episode media.
3. Before trimming, create `projects/<project_id>/assets/video/<episode_id>/shots/` for every episode. For each shot, call `video_trimmer` with `operation="cut"`, `start_seconds=0`, `end_seconds=target_seconds`, and explicit output path `assets/video/<episode_id>/shots/<shot_id>.mp4`. Preserve the original under `assets/video/<episode_id>/raw/<shot_id>.mp4`.
4. Append exactly one derived `video` asset per delivered shot. Use only fields allowed by `asset_manifest.schema.json`: `id=<shot_id>`, `type="video"`, project-relative `path`, `source_tool="video_trimmer"`, `scene_id`, `subtype="trimmed_shot"`, duration, and a `generation_summary` naming the `raw_asset_id`. Preserve all raw asset rows and `asset_manifest.metadata.short_drama_raw_assets` unchanged.
5. Produce one `short_drama_edit_decisions.episodes[]` row per episode. `shot_outputs[]` maps shot ID, raw/final IDs, paths, source duration and target duration. The nested standard EDL has one cut per shot, in storyboard order, with `id=shot_id`, `source=final_asset_id`, `in_seconds=0`, and `out_seconds=target_seconds`. Copy approved `renderer_family`, `render_runtime`, `composition_mode`, and any `bespoke` contract unchanged from the completed proposal.
6. Copy the approved output profile from `proposal_packet.metadata.short_drama.output_profile` into each EDL's metadata as `compose_target` with its width, height and fit. Set the EDL fps to the approved profile fps. Never infer a landscape default for a portrait project.
7. Preserve each shot's H3-native audio. Place approved voiceover, subtitles and music on the episode timeline according to `proposal_packet.production_plan.music_source`. H3 remains the source for in-scene dialogue; never synthesize duplicate dialogue. If a separate mix is required, use approved assets and `audio_mixer`, and store its project-relative output path in the EDL metadata.
8. Keep timelines isolated. IDs are unique across the project; each EDL source resolves only to a shot under its own episode; all targets reconcile with the approved episode runtime. Store provenance only in schema-allowed row fields or top-level `asset_manifest.metadata`.
9. Run `validate-short-drama-artifacts.mjs edit` against the storyboard, updated manifest and edit artifact before checkpointing. It rejects missing, duplicate, cross-episode or reordered shots and checks the actual project files.
10. Write both artifacts in the `drama_edit` checkpoint. This stage has no separate human approval gate.

## Review

Every cut has one preserved raw source and exactly one delivered trimmed MP4. Every EDL source resolves through the updated manifest in exact storyboard order, episode paths remain isolated, and render/profile/audio decisions match the approved proposal.