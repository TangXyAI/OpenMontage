# Drama Script Director — Short Drama Pipeline

## Purpose

Turn the approved outline into a scene-based screenplay with alternating action and dialogue beats. The character and art bibles do not exist yet; the screenplay uses the stable IDs the outline allocates.

## Inputs and Output

- Inputs: brief and short_drama_outline.
- Output: short_drama_script, preserving the native script.json structure.
- Companion output: short_drama_shot_outline — the narrative cut breakdown. New work partitions each script scene's flow using zero-based `sceneIndex` and inclusive `flowRange`; every script flow beat appears exactly once in script order. Outline `Bxx` identifiers denote major story events, not individual script beats. Record their narrative realization in the script review rather than manufacturing IDs. No camera, lens, or view data belongs here.

## Process

1. Read skills/short-drama/upstream/novel-script/SKILL.md and its script-pass/schema references.
2. Seed episode and scene structure from the approved outline. Consume the stable Cxx/Sxx/Pxx IDs it allocates and never renumber them; the character and art bibles are built later in `visual_design` from these same IDs.
3. Write in batches of at most three episodes, preserving the approved adaptation, locations, lighting states and props.
   Save each in-progress episode as `artifacts/script-work/episode-NN-draft.json`, a JSON object with `source` and exactly one matching episode in `episodes`. The Dashboard previews these files live while `drama_script` is `in_progress`; they are drafts, not approval evidence. Continue to checkpoint the completed canonical screenplay and review normally.
4. Keep actions and dialogue as separate flow beats. Dialogue must retain its speaker ID and delivery; do not convert the screenplay into narration paragraphs.
5. The orchestrating language model reviews the finished script for `duration`, `hook-open`, and `action-prose`, using the actual actions, dialogue, dramatic context and requested duration. Record `semantic_review` with `method: "llm"`, the actual `model` identifier, `source` from `semanticSource(script)` in `skills/short-drama/upstream/semantic-review.mjs`, and `checks` mapping each id to `{ok: boolean, detail: "<specific evidence>"}`. Do not infer action duration, causality, or dialogue semantics from fixed seconds, keywords, or regex. Re-review after any script change; unavailable or stale results remain pending.
6. Run `node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs script-stage --project-root "<project_root>" --script "<script.json>"`. This checks the current approved adaptation checkpoint and combines the vendored structure/semantic checks with outline character, scene and prop checks; missing semantic reviews remain pending. Save its structured checks for the Dashboard; do not embed HTML or report the later art check here.
7. Derive short_drama_shot_outline from the script as its companion artifact: one segment per narrative cut, with `id` (`E01-NS01`), `sceneId`, zero-based `sceneIndex`, inclusive `flowRange` into that exact scene, `characters`, `props`, `summary`, `approxSeconds`, and `dialogueRefs` (indices into the same scene's `flow`). Preserve legacy `beatRange` only when resuming existing artifacts. Do not add camera, lens, shot size, or view fields.
8. Save short_drama_script and short_drama_shot_outline and request approval.

## Boundaries

- No storyboard, shot IDs, camera prompts, reference images, TTS audio, or video in this stage.
- short_drama_shot_outline stays narrative-only. Do not put camera positions, shot sizes, lenses, or view assignments into it; visual_design owns those decisions.
- Do not create character or art bibles here. If a character, location or prop cannot be expressed with the IDs allocated by the outline, send a revision request back to `adaptation` instead of inventing new IDs.

## Review

Check every episode against the brief's target duration, verify source and ID references, and confirm the upstream screenplay quality gates pass before approval. Confirm the shot outline covers every script flow beat exactly once, in order, with no orphan dialogue references; independently review the realization of each applicable outline event.
