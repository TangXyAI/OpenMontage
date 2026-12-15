# Visual Design Director — Short Drama Pipeline

## Purpose

Own the pipeline's single design stage. `visual_design` is one human-gated
stage that turns the approved outline, screenplay, shot outline and proposal
into five design artifacts. It is **storyboard-first**: the visual 分镜
(storyboard) is written before any image exists, then the stage lists exactly
which characters, outfits, scenes and camera views the storyboard needs and
fills only those gaps.

There are **no sub-stages**（不设子阶段）and no per-phase checkpoints. The
four operational guides are internal phase references inside this one stage:

- `characters-director.md` — character bible, outfits, anchors and packs
- `art-director.md` — locations, lighting states and narrative props
- `staging-director.md` — image-grounded scene geometry and blocking
- `storyboard-director.md` — the three-layer storyboard and its review gates

`reference-assets-director.md` is a reference note, not a stage: its inventory,
catalog and wardrobe-generation gates are executed by the character and scene
phases described below.

## Inputs and Outputs

- Inputs: approved `brief`, `short_drama_outline`, `short_drama_script`,
  `short_drama_shot_outline`, `proposal_packet`, and the cumulative project
  `decision_log`.
- Tools: `image_selector` for approved image work.
- Outputs: `short_drama_characters`, `short_drama_art`,
  `short_drama_reference_assets`, `short_drama_staging`,
  `short_drama_storyboard`, and the updated `decision_log`. A completed or
  awaiting-human `visual_design` checkpoint carries all five design artifacts.

The proposal is authoritative for both reference styles
(`character_reference_style`, `scene_reference_style`), the character
conditioning strategy (`identity_refmod` or `text_only`), and — for
`identity_refmod` — the selected character IDs. Do not invent styles or IDs
here; stable `Cxx`/`Sxx`/`Pxx` IDs come from the outline.

## The demand loop (one stage, no sub-stages)

Follow the loop in this order, but return to any step whenever the storyboard
or an approved image changes. The order is a dependency order, not a gate.

1. **Write the storyboard first draft (分镜第一稿).** From the approved
   outline, script, shot outline and proposal, write every episode → segment →
   cut: size and `sizeDetail`, camera, `cameraPosition`, `composition`,
   `eyeline`, `focus`, `stability`, `cameraTrigger`, `ambientMotion`, dialogue,
   soundscape and music. Record a `locationViewId` on every cut and declare
   the scene's `locationViews`. Record each cut's `outfit_context` — the
   clothing/state intent — without binding an outfit ID yet. The first
   draft's blocking uses the screenplay, outline and art description; it does
   not wait for generated images. Read `storyboard-director.md` for the full
   prompt and review contract.

2. **Build the demand/gap list.** Collect the demand set from the storyboard
   itself: characters (`cut.characters`), outfits (`cut.outfit_context`),
   scenes (`segment.sceneId`), and camera views (`cut.locationViewId`).
   Compare it with the assets already approved in the current project and
   write the result to `artifacts/visual_design_demand.json` (the
   `visual_design_demand` artifact) with an explicit `reuse` and `missing`
   entry for each demand. Reviewers and the dashboard read this file. Recompute
   it whenever the storyboard changes; assets dropped by the final storyboard
   keep their history but are not used.

3. **Fill only the gaps.** Reuse every approved, current asset. For a missing
   item:
   - missing character bible or outfit definition → write it with
     `characters-director.md`;
   - missing character reference pack → follow the proposal strategy and the
     anchor/pack process in `characters-director.md`;
   - missing scene art entry → write locations, lighting states and props with
     `art-director.md`;
   - missing scene anchor → generate the approved anchor described in
     `reference-assets-director.md`;
   - missing derived view → wait until step 5.

   Do not pre-generate assets the storyboard does not reference. The
   dependency order is character bible → character pack; scene art → anchor →
   grounding → views.

4. **Ground the storyboard on approved anchors.** After each anchor image is
   approved, read the actual image and record `locations[].items`, each
   character's opening position, extras, `ambientBaseline`, `soundBaseline`
   and `lightingDetail` following `staging-director.md`. Use the grounded
   geometry to revise the storyboard's blocking, positions and — when the
   image proves it necessary — its cuts. This revision loop stays inside
   `visual_design`.

5. **Derive only the demanded camera views.** From the final storyboard's
   `locationViews` demand, derive the missing views from that scene's approved
   anchor and reuse existing views. A cut whose lighting overrides the anchor
   gets a view keyed by `(role, facing, lighting_state)`. A `connection` view
   may carry a second approved anchor as `secondary_inputs`; never merge the
   two spaces' inventories.

6. **Close the consistency gate.** Before requesting the stage approval:
   the five artifacts validate against their schemas; the shot-outline,
   reference-assets, staging, storyboard and wardrobe checks pass; every
   narrative segment is covered by at least one visual segment; every cut's
   `locationViewId` exists; blocking and inventory match the approved anchors;
   the `visual_design_demand.json` list has no unresolved gaps; and every
   asset referenced by the final storyboard is approved.
   Run `node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs script-art --project-root "<project_root>" --script "<approved_script.json>" --art "<art.json>"`. Save its complete JSON output as `script_art` inside `artifacts/reviews/visual_design-checks.json` (or as the whole file), then bind that file's project-relative path and byte SHA-256 as `metadata.review_artifacts.quality_checks`. The checkpoint writer recomputes the report against the current approved script and submitted art; missing, failed, or stale evidence blocks `awaiting_human` and `completed`. Resolve missing scene/prop or lighting references before closing the gate.

## Outfit binding is two-stage

The first storyboard draft writes only `outfit_context`. After the outfit
definitions exist and their packs are approved, backfill each cut's
`character_outfits` with the exact `{character_id, outfit_id, variant_id,
version}` tuple. Use a special variant only for its intended shot. Before the
stage completes, every wardrobe-enabled cut must carry an approved outfit
binding; missing or ambiguous bindings stay unresolved and are never guessed
from keywords. The same two-stage rule applies to the reference inventory: the
character phase owns the outfit definition, the scene phase owns the anchor
and view rows.

## Per-image approval

Every generated character image, scene anchor and camera view is approved in
conversation. Record the approval on the row itself (`status`, `approved`,
`is_sample`, anchor status) and in the checkpoint `metadata` (the approved
plan reference and its SHA-256, review snapshots, and the per-image approval).
These are approval records, not sub-stage gates. An explicit skip means zero
image calls. The only human gate the manifest sets is the final
`visual_design` gate; keep the stage open until the user approves every
generated image and all five artifacts are complete.

## Validation commands

Run these from the repository root with the actual project paths. If an
approved payload exists only inside a checkpoint, export its exact artifact
value to a project-local JSON file first.

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs shot-outline --project-root "<project_root>" --shot-outline "<shot_outline.json>" --script "<script.json>" --outline "<outline.json>" --storyboard "<storyboard.json>"

node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs reference-assets --project-root "<project_root>" --reference-assets "<merged_inventory_json>" --art "<approved_art_json>" --characters "<approved_characters_json>" --proposal "<approved_proposal_json>" --decision-log "<project_root>/decision_log.json" --storyboard "<storyboard.json>"

node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs staging --project-root "<project_root>" --reference-assets "<merged_inventory_json>" --staging-json "<staging.json>"

node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs storyboard --project-root "<project_root>" --storyboard "<storyboard.json>" --staging "<staging.json>" --script "<script.json>" --scene-map "<scene_map.json>" --art "<art.json>" --reference-assets "<merged_inventory_json>"
```

The `storyboard` command above is the mid-stage check: it uses explicit inputs
because `--visual-design-checkpoint` requires a completed, human-approved
checkpoint. After the stage's final approval, re-run the same command with
`--visual-design-checkpoint "<checkpoint_visual_design.json>"` as the final
consistency re-check bound to the completed checkpoint.

The wardrobe gate runs before **every** image call. It accepts explicit
`--characters` / `--reference-assets` / `--checkpoint` inputs plus
`--characters-checkpoint <approved characters checkpoint>`, or a single
`--visual-design-checkpoint` that contains the character bible and reference
inventory:

```text
node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs wardrobe-generation --project-root "<project_root>" --visual-design-checkpoint "<checkpoint_visual_design.json>" --request "<exact_item.json>"

node skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs wardrobe-generation --project-root "<project_root>" --characters "<characters.json>" --reference-assets "<reference_assets.json>" --checkpoint "<checkpoint.json>" --characters-checkpoint "<approved characters checkpoint>" --request "<exact_item.json>"
```

## Review

- Stable `Cxx`/`Sxx`/`Pxx` IDs match the outline; the storyboard covers every
  narrative segment.
- Every cut has a registered `locationViewId`; every derived view traces to an
  approved anchor; `connection` views name their second approved anchor.
- Character packs keep the anchor/pack/shared-identity gates in
  `characters-director.md`; scene art keeps the no-people gate in
  `art-director.md`; staging keeps the one-to-one image hash gate in
  `staging-director.md`.
- `outfit_context` exists on the first draft and `character_outfits` is filled
  only after approved outfit definitions.
- The demand list has no unresolved gap and every referenced asset is
  approved. Old assets dropped by the final storyboard remain in history and
  do not enter H3.

### 场景生图前设计评审

按 `art-director.md` 的 OpenPlan3D 流程，为每个需要新场景锚点的 Sxx 取得项目、2D/3D 视图和图文评审页的明确批准，并在同一 checkpoint 记录批准与文件摘要。每次生图前运行 `scene-design-review.mjs` 检查当前文件；任何缺失或过期记录阻止该场景的新锚点生成。已有有效批准的历史锚点可按原规则复用，无需伪造新设计批准。场景设计视图仅作为待生成锚点的空间参考，不能用于取代该锚点或 staging 的图像溯源。
