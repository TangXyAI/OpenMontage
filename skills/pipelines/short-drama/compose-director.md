# Compose Director — Short Drama Pipeline

## Purpose

Render one final master MP4 for every episode from its own approved timeline. Preserve raw H3 takes and delivered per-shot MP4s inside the project workspace.

## Inputs and Outputs

- Inputs: `short_drama_edit_decisions`, the updated `asset_manifest`, and the approved `proposal_packet`.
- Outputs: canonical `short_drama_render_report`, one standard aggregate `final_review`, and one individual review record for every episode.

## Process

1. Read the cinematic compose guidance, `skills/meta/animation-runtime-selector.md`, and the Layer 3 skill for the runtime approved in the proposal. Confirm the selected runtime is available. Do not select another runtime if it is missing.
2. Verify every episode EDL preserves the approved `renderer_family`, `render_runtime`, `composition_mode`, and `bespoke` data. Read the approved output profile from `proposal_packet.metadata.short_drama.output_profile`; confirm the edit metadata has the matching dimensions/fps.
3. Before rendering, run `validate-short-drama-artifacts.mjs edit`. Make an in-memory copy of `asset_manifest` for the tool call only. Resolve every image/video/audio asset path against the absolute project root, reject paths outside it or missing files, and set the copied row paths to absolute paths. Keep the persisted artifact project-relative.
4. For each episode, call `video_compose` with `operation="render"`, that episode's nested standard EDL, the absolute-path render-manifest copy, the approved `proposal_packet`, explicit absolute `project_dir`, `profile=<approved output_profile.profile_id>`, and output path `projects/<project_id>/renders/<episode_id>.mp4`. Pass only approved subtitle and audio inputs. No other episode's cuts enter that EDL.
5. Capture the returned per-episode `final_review`. The renderer reuses the directory `renders/.final_review_frames` for every call. Immediately after each episode render, copy its frame files to `renders/reviews/<episode_id>/`, rewrite the individual review's `frame_paths` to those copies, then save the complete review at `artifacts/reviews/<episode_id>.final_review.json` before rendering the next episode.
6. Inspect each actual master and record its duration, resolution, fps, render time, shot paths, review status/issues and review file path in `short_drama_render_report`. The recorded resolution and fps must match the approved profile; any mismatch makes that episode revise/fail.
7. Build one aggregate standard `final_review`: status is `fail` if any episode fails, `revise` if none fail and any episode needs revision, and `pass` only if every episode passes. Combine issue lists; aggregate failure flags conservatively; include complete per-episode checks and paths in `metadata.episode_reviews[<episode_id>]` records containing `status`, `master_output`, `final_review_ref`, and `checks`; list all masters in storyboard order under `metadata.episode_outputs`, and use the first master as the standard top-level `output_path`.
8. Run `validate-short-drama-artifacts.mjs render` against the edit, render report and aggregate review before checkpointing. The validator requires one matching aggregate metadata entry per episode. Write both `short_drama_render_report` and `final_review` in the `drama_compose` checkpoint.
9. If any episode is revise/fail, do not present the series as complete. Return only affected episode IDs to `drama_edit` or `assets` with the exact issue and required correction; keep unaffected episode outputs and copied frame evidence intact.

## Review

Every episode has a separate master from its own approved timeline and all delivered shot files remain available. Each master matches the selected output profile. Episode review frames are unique and preserved under episode-specific paths. The report links all individual reviews; the aggregate passes only when every episode passes.