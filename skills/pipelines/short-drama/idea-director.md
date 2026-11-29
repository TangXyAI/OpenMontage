# Idea Director — Short Drama Pipeline

## Purpose

Create the approved short-drama brief that defines the source, series scope, audience and delivery format. Do not adapt the source in this stage.

## Inputs

- User-provided novel, short story, premise, or source path.
- Required short-drama choices: genre, total episode count, and minutes per episode.
- Target audience, platform/aspect ratio, language, and adaptation preferences.

If the source is a file, preserve its exact path in brief reference_material and keep the source available to later stages. Do not infer story content from a title alone.

## Process

1. Read skills/meta/onboarding.md only if this is the user's first vague exploratory interaction; otherwise use the specific production request.
2. Confirm the source type and required parameters in one concise intake.
3. If the adaptation direction is still open, present 4-5 genuinely different directions with distinct protagonist focus, conflict, or episode arc. Let the user choose before adaptation.
4. Build the existing brief artifact. Set target_duration_seconds to the intended per-episode runtime; place total episode count, per-episode minutes, genre, aspect ratio, source type, and language in brief.metadata.short_drama.
5. Keep concepts and preferences separate from facts in the source. The adaptation stage will ground changes with source evidence.
6. Write the brief and decision_log under projects/<project_id>/artifacts/ and request approval.

## Required short_drama metadata

- total_episodes
- minutes_per_episode
- genre
- aspect_ratio
- source_kind
- source_paths
- language
- adaptation_preferences

## Review

The brief is ready when the source and paths are explicit, all required production parameters are present, per-episode duration matches the user's answer, and the selected direction is recorded.
