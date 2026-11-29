# Adaptation Director — Short Drama Pipeline

## Purpose

Turn the approved source and short-drama brief into a five-part episodic adaptation outline.

## Inputs and Output

- Inputs: brief and source text or source paths.
- Output: short_drama_outline, preserving the native outline.json structure.

## Process

1. Read skills/short-drama/upstream/novel-outline/SKILL.md and follow its intake, evidence, adaptation, and quality-gate instructions.
2. Read the source material itself. If it is long, follow the upstream chunking instructions; never invent story details from the title.
3. Use the upstream script through Node from its vendored directory. Seed the outline skeleton from existing approved data where the skill permits it.
4. Fill the source-grounded adaptation, characters, scenes, props, beats, and episode synopses. Preserve Cxx/Sxx/Pxx/Bxx IDs across downstream artifacts.
5. Validate the complete outline with the vendored validator and render its report into the project artifact directory.
6. Submit the native outline JSON as short_drama_outline. Summarize the major adaptation decisions and stop for approval.

## Boundaries

- No screenplay dialogue, shot prompts, generated images, voice audio, or video in this stage.
- Preserve evidence fields where the upstream skill requires them.
- Do not silently revise source text or approved brief parameters.

## Review

Check episode count and target duration against brief.metadata.short_drama, then review all upstream outline gates and source references before requesting approval.
