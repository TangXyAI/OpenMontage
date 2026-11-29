# Art Director — Short Drama Pipeline

## Purpose

Create the AI art bible for recurring locations and narrative props. The output is prompt design and continuity data; image generation occurs later.

## Inputs and Output

- Inputs: approved short_drama_outline and short_drama_characters.
- Output: short_drama_art, preserving the native art.json structure.

## Process

1. Read skills/short-drama/upstream/novel-art/SKILL.md and its scene/prop references.
2. Seed locations and narrative props from the outline; preserve Sxx/Pxx IDs and episode usage.
3. Write drawable, checkable location anchors and lighting-state prompts. Keep people out of environment sheets.
4. Write prop identity, scale, state variants, and isolated-asset prompts. Do not turn ordinary set dressing into narrative props.
5. Run the vendored art validator and render its report inside the project.
6. Save short_drama_art and request approval before any image generation.

## Boundary

This stage produces no images. The reference_assets stage generates approved location sheets from these prompts and must preserve the approved art bible.

## Review

Check all IDs against the outline, distinguish locations from narrative props, and ensure prompt language, no-people/no-hands requirements, anchors, light states and scale constraints satisfy the upstream gates.
