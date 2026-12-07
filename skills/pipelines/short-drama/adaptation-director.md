# Adaptation Director — Short Drama Pipeline

## Purpose

Turn the approved source and short-drama brief into a five-part episodic adaptation outline.

## Inputs and Output

- Inputs: brief and source text or source paths.
- Output: short_drama_outline, preserving the native outline.json structure.

## Process

1. Read skills/short-drama/upstream/novel-outline/SKILL.md and follow its intake, evidence, adaptation, and quality-gate instructions. Carry forward the episode count already confirmed in the approved brief; do not ask for it again unless the user wants to change it.
2. Read the source material itself. If it is long, follow the upstream chunking instructions; never invent story details from the title.
3. Use the upstream script through Node from its vendored directory. Seed the outline skeleton from existing approved data where the skill permits it.
4. Fill the source-grounded adaptation, characters, scenes, props, beats, and episode synopses. Preserve Cxx/Sxx/Pxx/Bxx IDs across downstream artifacts.
5. After the outline content is final, the orchestrating language model must review the complete actual outline for (a) whether material generation risks are recorded in the relevant episode warnings and (b) whether synopses contain spoken dialogue rather than narrative prose. Record its own real model identifier, judgment, and specific evidence in `outline.semantic_review`: `{method:"llm", model:"<actual model or session-llm>", source:"<exact semanticReviewSource(outline)>", checks:{"risk-flag":{ok:<boolean>,detail:"<evidence>"},"no-dialogue":{ok:<boolean>,detail:"<evidence>"}}}`. Obtain `source` by calling the exported JavaScript `semanticReviewSource` on the finished outline; do not construct a verdict using regex, keyword lists, or deterministic language heuristics. Re-review whenever the source changes. Never invent a model verdict if no language model can perform the review.
   Also classify the actual distinct episode warning texts by meaning for the dashboard. Record the classification independently at `semantic_review.risk_categories` as `{method:"llm", model:"<actual model or session-llm>", source:JSON.stringify(Object.keys(computeAssets(outline).warnings)), groups:[{name:"<category>", warnings:["<exact warning text>"]}]}`. Assign each warning text to one category, preserving it exactly; the category names should fit this outline, and unclassified warnings must not be guessed by code. Reclassify whenever the warning texts change. If no model can classify them, omit the classification and leave them unclassified.
6. Validate the complete outline with the vendored validator and render its report into the project artifact directory. Missing, stale or incomplete semantic review leaves the semantic gates pending and blocks full validation.
7. Submit the native outline JSON as short_drama_outline. Summarize the major adaptation decisions and stop for approval.

## Boundaries

- No screenplay dialogue, shot prompts, generated images, voice audio, or video in this stage.
- Preserve evidence fields where the upstream skill requires them.
- Do not silently revise source text or approved brief parameters.

## Review

Check episode count and target duration against brief.metadata.short_drama. If the story does not fit the confirmed count, explain the tradeoff and seek user confirmation before changing it. Review all upstream outline gates and source references before requesting approval.
