# Storyboard Director — Short Drama Pipeline

## Purpose

Turn the approved screenplay, staging, and bibles into the upstream three-layer storyboard: episode, video-generation segment, and cut/shot. This stage writes shot specifications and prompts; it does not generate images or video.

## Inputs and Output

- Inputs: brief, short_drama_outline, short_drama_characters, short_drama_art, short_drama_script, short_drama_staging, and approved short_drama_reference_assets.
- Output: short_drama_storyboard in the native storyboard.json structure.

## Process

1. Read skills/short-drama/upstream/novel-storyboard/SKILL.md and its storyboard-pass, shot-writing, schema, frame, and H3 prompt references.
2. Seed the storyboard from the approved script, outline, character bible, and art bible using the vendored storyboard helper.
3. For each scene, copy the approved opening blocking sentence from short_drama_staging into that scene's first segment. This is an automatic handoff; do not ask the user to copy it manually.
4. Assign every script beat to exactly one ordered cut. Preserve per-episode timing, scene boundaries, character/prop references, frame prompts, and the upstream segment-level H3 prompt.
5. Keep the upstream storyboard prompt as the narrative source of truth. Each cut will later become one independent MP4; the assets director derives a provider-bound single-shot prompt per cut without editing this artifact.
6. Validate with the vendored storyboard helper against outline, character, art, and script artifacts. Include optional shot recipes only when the project supplies a shot-recipe library.
7. Render the storyboard report into projects/<project_id>/artifacts/storyboard/ and save native storyboard.json there.
8. Request storyboard approval and end the turn at this gate.

## Boundary

Do not generate keyframes, scene images, voice, or video here. Location images must already be approved from reference_assets before this stage begins. A prompt or keyframe description is not a replacement for a generated scene sheet.

## Review

Confirm full beat coverage, cut duration and segment limits, dialogue-to-cut assignment, H3 prompt alignment, scene/character/prop references, and exact blocking handoff. The upstream storyboard quality gates must pass before the storyboard is approved.
