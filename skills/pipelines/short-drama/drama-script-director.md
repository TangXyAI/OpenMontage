# Drama Script Director — Short Drama Pipeline

## Purpose

Turn the approved outline into a scene-based screenplay with alternating action and dialogue beats.

## Inputs and Output

- Inputs: brief, short_drama_outline, short_drama_characters, and short_drama_art.
- Output: short_drama_script, preserving the native script.json structure.

## Process

1. Read skills/short-drama/upstream/novel-script/SKILL.md and its script-pass/schema references.
2. Seed episode and scene structure from the approved outline. Reconcile Cxx/Sxx/Pxx IDs against the character and art bibles.
3. Write in batches of at most three episodes, preserving the approved adaptation, locations, lighting states and props.
4. Keep actions and dialogue as separate flow beats. Dialogue must retain its speaker ID and delivery; do not convert the screenplay into narration paragraphs.
5. Use the vendored script validator to check episode duration, line length, hooks, speaker IDs and upstream references. Render the script report under the project workspace.
6. Save short_drama_script and request approval.

## Boundaries

- No storyboard, shot IDs, camera prompts, reference images, TTS audio, or video in this stage.
- Preserve approved character and art bibles. Send a revision request to the appropriate earlier stage if a mismatch cannot be resolved within the screenplay.

## Review

Check every episode against the brief's target duration, verify source and ID references, and confirm the upstream screenplay quality gates pass before approval.
