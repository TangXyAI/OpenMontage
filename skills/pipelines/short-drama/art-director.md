# Art Phase — `visual_design` Internal Reference

> **Internal phase.** This file documents the art/scene-design phase inside the
> single `visual_design` stage. It is not an independent stage, has no sub-stage
> gate, and writes no separate checkpoint.

## Purpose

Create the AI art bible for recurring locations and narrative props inside `visual_design`. The output is prompt design and continuity data; image generation occurs later in the same stage's scene phase.

## Inputs and Output

- Inputs: approved short_drama_outline and short_drama_characters.
- Output: short_drama_art, preserving the native art.json structure.

## Process

1. Read skills/short-drama/upstream/novel-art/SKILL.md and its scene/prop references.
2. Seed locations and narrative props from the outline; preserve Sxx/Pxx IDs and episode usage.
3. Write drawable, checkable location anchors and lighting-state prompts. Keep people out of environment sheets.
4. Write prop identity, scale, state variants, and isolated-asset prompts. Do not turn ordinary set dressing into narrative props.
5. The orchestrating language model reviews the complete art artifact for `no-people`, `english`, `prop-scale`, `prop-hands`, and `prop-white`, considering the actual meaning of the prompts. Record a real model identifier and evidence for each check in `semantic_review` with `method: "llm"`, `model`, `source` from the exported `semanticSource(art)` helper in `skills/short-drama/upstream/semantic-review.mjs`, and `checks` mapping each id to `{ok: boolean, detail: "<specific evidence>"}`. Do not use keyword lists or regex to infer these meanings. When there are no props the three prop checks are not applicable. A missing or stale review stays pending; re-review after any artifact change.
6. Run the vendored art validator and render its report inside the project.
7. Save short_drama_art and record the approved art bible in the current `visual_design` checkpoint metadata before any image generation.

## Boundary

This phase produces no images. The scene phase inside `visual_design` generates the approved anchor and derived views from these prompts and must preserve the approved art bible. Keep people out of environment sheets and anchors.

## Review

Check all IDs against the outline, distinguish locations from narrative props, and ensure prompt language, no-people/no-hands requirements, anchors, light states and scale constraints satisfy the upstream gates.

## 生图前的 OpenPlan3D 场景设计

仅短剧新增或重新设计的场景使用此流程；已批准且仍有效的历史场景锚点继续复用。保留 `short_drama_art` 及其 `Sxx`、`Pxx`、英文提示词和 LLM 语义审核。不要把 Markdown 作为交付给用户的场景设计稿。

1. 为每个需要新锚点的 Sxx 复制 `skills/pipelines/short-drama/templates/openplan3d-scene.openplan.json`，按实际场景制作符合 OpenPlan3D Web 项目格式的 `<project_root>/artifacts/scene-design/<Sxx>/scene.openplan.json`。示例是 `openplan3d-scene-example.openplan.json`。厘米单位；模型从剧情和已确认材料设计空间，未知尺寸或布局作为假设明确呈现；户外或复杂地形不能准确表达的部分写明局限。
2. 在 https://app.openplan3d.com/ 选择「导入平面图」，导入该 JSON。在编辑器的「文件」菜单分别导出「2D PNG」和「3D PNG」，放入同一场景目录的 `plan-2d.png` 和 `view-3d.png`。修改布局后从「文件 → 下载 JSON」导出并替换项目，再重新导出两张图片。
3. 使用 `scripts/scene-design-report.mjs` 的 `renderSceneDesignReport(input)` 或命令行 `node skills/pipelines/short-drama/scripts/scene-design-report.mjs <input.json> <report.html>` 生成自包含图文页。输入包含 `sceneId`, `sceneName`, `projectPath`, `projectSha256`, `artSha256`, `plan2d`, `view3d`, `narrative`, `anchors`, `furnishings`, `lighting`, `assumptions`, `prompt`, `sources`；每个视图为 `{path, sha256, dataUrl, sceneId}`，dataUrl 是该 PNG 的 base64 数据。路径相对项目根目录，SHA-256 由文件原始字节计算。填写原文依据和需要人工确认的假设；HTML 明确显示这些图片是布局示意而非生图结果。
4. 向用户同时展示图文页和可编辑项目，取得本场景设计的明确批准后，将 `{sceneId, approved: true, art, project, report, plan2d, view3d}` 保存为 `<project_root>/artifacts/scene-design/<Sxx>/review.json`。五个文件字段均为项目相对 `{path, sha256}`；`art` 指向当前完整 art.json。将当前 art.json 的完整对象写入当前 `visual_design` checkpoint 的 `artifacts.short_drama_art`；将 review 文件引用写入 `metadata.review_artifacts.scene_design["<Sxx>"] = {path, sha256}`，并保留用户批准记录。未批准时写 `approved: false`，不得进入场景锚点生图。
5. 生图前运行 `node skills/pipelines/short-drama/scripts/scene-design-review.mjs <project_root> <review.json>`；任何文件或 art 变化都使旧确认失效，重新生成报告并请用户确认。评审设计不替代后续实际锚点图审批，staging 仍依据批准的实际生成图。
