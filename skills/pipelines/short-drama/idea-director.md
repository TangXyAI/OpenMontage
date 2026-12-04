# Idea Director — Short Drama Pipeline

## Purpose

Create the approved short-drama brief that defines the source, series scope, audience and delivery format. Do not adapt the source in this stage.

## Inputs

- User-provided novel, short story, premise, or source path.
- Required short-drama inputs: genre and minutes per episode. The episode count is recommended after analyzing the story and then confirmed by the user.
- Target audience, platform/aspect ratio, language, and adaptation preferences.

Preserve every supplied source under the project before writing the brief. Run `python -m lib.short_drama_sources --project projects/<project-id> --file <source-path>` (repeat `--file` for multiple files); for directly supplied text use `--text-stdin` and provide the exact text on standard input. The command returns project-relative paths. Record them in both `brief.reference_material` and `brief.metadata.short_drama.source_paths`, preserving original files and text without summarizing or converting them. Keep any original external path separately if useful for provenance. Never infer story content from a title alone.

## Process

1. Read skills/meta/onboarding.md only if this is the user's first vague exploratory interaction; otherwise use the specific production request.
2. Confirm the source type, per-episode duration, and other required parameters in one concise intake. Treat any user-provided episode count as a preference or constraint to consider, not a substitute for the recommendation and confirmation.
3. Read the actual story or supplied premise, using a language model to assess its main conflicts, story arcs, turning points, and natural episode breaks against the target per-episode duration. For long sources, read in manageable portions and synthesize the evidence. Do not infer narrative meaning or episode count using regex, keyword lists, or fixed heuristics. If the available material is insufficient, state what is missing and request enough source material before recommending a count; never infer content from the title alone.
4. Prepare a recommended total episode count with a concise story-grounded rationale and the resulting approximate total runtime. Identify any material uncertainty or tension with a user-specified constraint.
5. If the adaptation direction is still open, present 4-5 genuinely different directions with distinct protagonist focus, conflict, or episode arc. Let the user choose before adaptation.
6. Build the existing brief artifact. Set target_duration_seconds to the intended per-episode runtime; place the proposed total episode count, per-episode minutes, genre, aspect ratio, source type, and language in brief.metadata.short_drama. Clearly label the count as proposed while approval is pending. Keep concepts and preferences separate from facts in the source.
7. Write the draft brief and decision_log under projects/<project_id>/artifacts/, present the recommendation and rationale, and request approval of the brief and count together. End the turn at the idea checkpoint. The user may confirm the recommended count or choose another.
8. After approval, record the confirmed count in brief.metadata.short_drama and the recommendation, rationale, and final choice in the decision_log. Do not proceed to adaptation until the count and brief are approved.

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

The brief is ready when the source and paths are explicit, the episode recommendation is grounded in the story and target duration, the user has confirmed the final count, all required production parameters are present, per-episode duration matches the user's answer, and the selected direction is recorded.
