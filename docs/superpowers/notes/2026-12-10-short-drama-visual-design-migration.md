# 短剧视觉设计合流：迁移说明

- 日期：2026-12-10
- 适用管线：`short-drama`
- 相关设计：[2026-12-10-short-drama-scene-views-design](../specs/2026-12-10-short-drama-scene-views-design.md)

## 1. 阶段顺序变化

旧顺序是 12 个阶段：

```text
idea, adaptation, characters, art, drama_script, proposal,
reference_assets, staging, storyboard, assets, drama_edit, drama_compose
```

新顺序是 8 个阶段：

```text
idea, adaptation, drama_script, proposal, visual_design,
assets, drama_edit, drama_compose
```

映射关系：

| 旧阶段 | 新归属 |
|--------|--------|
| `characters` | 并入 `visual_design` |
| `art` | 并入 `visual_design` |
| `reference_assets` | 并入 `visual_design` |
| `staging` | 并入 `visual_design` |
| `storyboard` | 并入 `visual_design` |
| `drama_script` | 保留，且前移到 `proposal` 之前 |
| `proposal` | 保留，且前移到设计与生成之前 |

`characters`、`art`、`reference_assets`、`staging`、`storyboard` 不再是独立阶段。`visual_design` 是唯一的视觉设计阶段，拥有五份产物：

- `short_drama_characters`
- `short_drama_art`
- `short_drama_reference_assets`
- `short_drama_staging`
- `short_drama_storyboard`

`visual_design` 内部**不设固定子阶段**，只有最终一致性门。内部按对话推进：先写视觉分镜，由分镜推导需求与缺口；已有且已批准的资产直接复用，缺什么补什么；逐张图片分别批准；锚图落地后回改分镜 blocking；最后生成分镜点名的机位视图。完成的 `visual_design` checkpoint 必须同时包含上述五份产物。

## 2. 旧 checkpoint 不可续跑

以下旧阶段 checkpoint 与当前 manifest 的阶段不再对应，**不能在 `assets` 前直接续跑**：

- `checkpoint_characters.json`
- `checkpoint_reference_assets.json`
- `checkpoint_staging.json`
- `checkpoint_storyboard.json`

同一次重排中 `art` 阶段也已并入 `visual_design`。旧阶段 checkpoint 的历史证据应保留，但不再作为新流程的批准来源。旧 storyboard 若缺少 `locationViews` / `locationViewId` 等视图字段，按 `legacy: implicit anchor` 处理，仅在结构校验中兼容，不代表自动迁移。

## 3. 在制项目的处理方式

二选一：

1. **在旧版本上完成在制项目。** 已进入或越过旧 `characters` / `reference_assets` / `staging` / `storyboard` 的项目，继续用旧版本跑到交付，不中途切到新 manifest。
2. **按新流程重跑。** 从 `drama_script` 或 `proposal` 起重新执行。已经生成的人物图、场景图和分镜可以作为“用户提供”的输入重新提交并重新批准；系统不做自动迁移，也不把旧图自动视为已批准资产。

无论选哪种，都不要手工改写旧 checkpoint 来伪装成 `visual_design` checkpoint；旧审批记录与旧图片路径保留作历史。

## 4. H3 评审版本 1.3

H3 prompt review 的版本从 `1.2` 升到 `1.3`，`REQUIRED_CHECKS` 新增 `scene_view_binding`。

- 旧版本 `1.2` 的评审报告会被拒绝，必须在提交前用新版本重建。
- 新检查要求提示词写明锚图与机位图的角色、按顺序指向两张已批准的参考、只描述这些视图可见的元素，并与切的空间事实一致。
- 不适用该检查的其他管线填写 `not_applicable` 并写明原因，不得留空。
- `schemas/tools/h3_prompt_review.schema.json` 与 `schemas/artifacts/asset_manifest.schema.json` 的版本枚举已同步。

## 5. 原生 Singularity 的双位置槽

原生 Singularity 图包含两条位置图链，对应两个绑定键：

- `reference_images.location`：锚图（establishing view）
- `reference_images.location_view`：该切的机位视图

规则：

- **单图切**（机位视图就是锚图本身）必须把同一张已批准锚图同时绑定到 `reference_images.location` 和 `reference_images.location_view`；第二链不能留空。提示词只点名一个位置角色，并说明第二个槽位是锚图的重复。
- **多视图切**分别绑定锚图与不同的机位视图，提示词按顺序点名两个位置角色。
- 两个位置键必须一起提供。项目 RefMod 路线不绑定原生位置图，改用有序 location Mod（锚图 Mod 在前、视图 Mod 在后）；视图就是锚图时只链接一个 location Mod。

## 6. `wardrobe-generation` / `wardrobe-shot` 的输入解析

两个校验命令不再依赖已删除的分阶段 checkpoint，改为从显式路径或当前 `visual_design` checkpoint 解析产物：

- `wardrobe-generation` 使用 `--visual-design-checkpoint` 读取 `short_drama_characters` 与 `short_drama_reference_assets`；也接受显式的 `--characters` / `--reference-assets` 路径。它不会读取 `checkpoint_characters.json` 或 `checkpoint_reference_assets.json`。
- `wardrobe-shot` 使用 `--visual-design-checkpoint` 加显式输入（`--storyboard`、`--characters`、`--reference-assets`、`--art`、`--script`、`--outline`、`--proposal`、`--decision-log`）解析并绑定已批准产物；不再使用 `checkpoint_storyboard.json`。
- 已存在旧 `checkpoint_*` 文件不会让命令回退到旧阶段；以显式输入和 `visual_design` checkpoint 为准。

## 7. 检查清单

- [ ] 确认项目是在旧版本完成，还是从 `drama_script` / `proposal` 重跑。
- [ ] 保留旧 checkpoint 与旧图片作为历史，不手工改写成新阶段。
- [ ] 已有图片按“用户提供”输入重新提交并逐张批准。
- [ ] 重建全部 H3 评审报告，版本必须为 `1.3` 且包含 `scene_view_binding`。
- [ ] 单图切把同一锚图绑到两个位置键，提示词只点名一个位置角色。
- [ ] 用 `--visual-design-checkpoint` 或显式路径运行 wardrobe 校验命令。
