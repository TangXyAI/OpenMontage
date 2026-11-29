# Characters Director — Short Drama Pipeline

## Purpose

Build the approved character bible and stable character identity prompts from the adaptation outline and source material.

## Inputs and Output

- Inputs: short_drama_outline, source material, and the approved brief.
- Output: short_drama_characters, preserving the native cast.json structure.

## Process

1. Read skills/short-drama/upstream/novel-characters/SKILL.md.
2. Seed the roster from the approved outline so character membership and Cxx identity remain stable.
3. Read source evidence for aliases, relationships, appearance, and character arcs. Keep original-language evidence verbatim.
4. Produce profiles, image prompts, voice prompts, and character-sheet instructions according to the upstream language contract.
5. Run the vendored character validator and render its report under the project workspace.
6. Save the native payload as short_drama_characters and request approval.

## Boundary

This is a text-design stage. It does not generate images or audio. The later reference_assets stage may turn approved image prompts into optional character-reference images, but it cannot change this bible.

## Review

Confirm each Cxx ID maps to the outline, image prompts omit character names as required, voice prompts preserve approved dialogue/performance intent, and source evidence is traceable.
