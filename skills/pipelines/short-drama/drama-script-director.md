# Drama Script Director — Short Drama Pipeline

## Purpose

Turn the approved outline into a scene-based screenplay with alternating action and dialogue beats. The character and art bibles do not exist yet; the screenplay uses the stable IDs the outline allocates.

## Inputs and Output

- Inputs: brief and short_drama_outline.
- Output: short_drama_script, preserving the native script.json structure.
- Companion output: short_drama_shot_outline — the narrative cut breakdown. It records scenes, outline beat ranges, present characters and props, summaries, approximate durations, and dialogue references only; no camera, lens, or view data. Each episode covers every outline beat exactly once and segments never overlap.

## Process

1. Read skills/short-drama/upstream/novel-script/SKILL.md and its script-pass/schema references.
2. Seed episode and scene structure from the approved outline. Consume the stable Cxx/Sxx/Pxx IDs it allocates and never renumber them; the character and art bibles are built later in `visual_design` from these same IDs.
3. Write in batches of at most three episodes, preserving the approved adaptation, locations, lighting states and props.
4. Keep actions and dialogue as separate flow beats. Dialogue must retain its speaker ID and delivery; do not convert the screenplay into narration paragraphs.
5. The orchestrating language model reviews the finished script for `duration`, `hook-open`, and `action-prose`, using the actual actions, dialogue, dramatic context and requested duration. Record `semantic_review` with `method: "llm"`, the actual `model` identifier, `source` from `semanticSource(script)` in `skills/short-drama/upstream/semantic-review.mjs`, and `checks` mapping each id to `{ok: boolean, detail: "<specific evidence>"}`. Do not infer action duration, causality, or dialogue semantics from fixed seconds, keywords, or regex. Re-review after any script change; unavailable or stale results remain pending.
6. Use the vendored script validator to check the model verdicts, line length, hook location, speaker IDs and upstream references. Save structured checks for the Dashboard; do not embed HTML.
7. Derive short_drama_shot_outline from the approved script as its companion artifact: one segment per narrative cut, with `id` (`E01-NS01`), `sceneId`, `beatRange` over the outline's `Bxx` beats, `characters`, `props`, `summary`, `approxSeconds`, and `dialogueRefs` (indices into that scene's `flow`). Do not add camera, lens, shot size, or view fields.
8. Save short_drama_script and short_drama_shot_outline and request approval.

## Boundaries

- No storyboard, shot IDs, camera prompts, reference images, TTS audio, or video in this stage.
- short_drama_shot_outline stays narrative-only. Do not put camera positions, shot sizes, lenses, or view assignments into it; visual_design owns those decisions.
- Do not create character or art bibles here. If a character, location or prop cannot be expressed with the IDs allocated by the outline, send a revision request back to `adaptation` instead of inventing new IDs.

## Review

Check every episode against the brief's target duration, verify source and ID references, and confirm the upstream screenplay quality gates pass before approval. Confirm the shot outline covers every outline beat in each episode exactly once, with no overlapping beat ranges and no orphan dialogue references.
