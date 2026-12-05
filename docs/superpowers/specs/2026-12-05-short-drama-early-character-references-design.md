# 短剧人物阶段提前生成角色参考图

**日期：** 2026-12-05
**状态：** 已批准

## 意图

让短剧项目可以在“人物设定”阶段先生成角色视觉参考，尽早确认角色长相与服装，减少后续场景和镜头制作中的身份偏差。用户选择方案 1：人物参考图提前生成；场景图和逐镜素材留在现有阶段。

## 当前流程与约束

- `characters` 只产出文字角色圣经和提示词，且在 `art`、`drama_script`、`proposal` 之前。
- 当前流水线要求制作方案获批后才能生成图像或视频。提前生成人物图需要一个窄范围例外，以及独立的出图计划审批。
- `reference_assets` 目前生成场景图和可选角色参考图；每个场景图在进入场面调度前都必须获批并校验 SHA-256。
- `assets` 依赖已批准的制作方案、分镜、调度和参考素材；它继续负责逐镜视频及计划内音频。
- `short_drama_characters` 保持文本角色圣经。`short_drama_reference_assets` 是已批准参考素材与 `NarrativeAssets` 的权威来源；角色身份 RefMod 需要完整的五视图包。
- Dashboard 是只读审阅面板。它可以展示图片、路径和审核状态，不直接发起生成或审批。

## 目标

1. 在人物文字档案通过人工审阅后，允许用户选择是否提前生成角色参考图。
2. 每张角色参考组都先生成一张正面全身锚点图。用户批准锚点后，才从该图生成派生视图。
3. 出图之前展示精确角色名单、图片数量、工具、提供方、模型、画幅、估算费用和项目内保存路径，并等待批准。
4. 在人物阶段出图计划中确认并批准角色参考图的视觉风格；后续制作方案必须沿用该风格。
5. 每个生成文件记录项目相对路径、提示词与摘要、模型来源、版本和 SHA-256；拒绝或修订时保留历史文件并标记旧图过期。
6. 让 `reference_assets` 从早期素材清单继续补入场景图，不重复生成已完成的角色图。
7. Dashboard 在人物阶段展示锚点、派生图和审批状态，维持只读行为。

## 不在范围内

- 不把场景、道具、分镜图片、逐镜视频、配音或音乐移入人物阶段。
- 不改变角色文字圣经的内容结构或审批语义。
- 不在 Dashboard 中加入生成、确认或修改项目文件的操作。
- 不替换已批准的图像提供方、模型、工作流或视频路线。
- 不在未获批的图片计划或锚点上生成后续视图，也不把待审图用于 staging 或 RefMod。

## 设计方案

### 考虑过的方式

1. **人物阶段提前生成角色参考图（选定）。** 人物档案先审阅；用户另行批准图片计划；逐角色审阅正面全身锚点；锚点通过后生成派生视图。场景图和逐镜素材仍在原阶段生成。它能提前稳定角色外观，同时保留各阶段所需上下文和人工关卡。
2. **保持所有参考图到 `reference_assets` 阶段。** 改动最小，但角色外观仍需等到美术、剧本和制作方案完成后才可看到，不满足提前确认的目标。
3. **将所有图片都提前到人物阶段。** 会把场景与道具图片放在美术设定之前，也会把依赖分镜的镜头素材提前，缺少可靠生成依据，因此不采用。

### 选定流程

1. `characters` 先产出并审阅文本角色圣经。只有用户批准文本和提示词后，才开放图像子流程。
2. 用户可跳过出图，或在批次计划中明确选择要做图的角色。默认建议从主角开始；计划中不默认为全员生成。
3. 运行图像能力预检，读取工具注册表中的当前可用提供方、模型、成本和 Layer 3 指引。把准确计划写入项目目录并绑定 SHA-256；等待用户批准后才调用图像工具。
4. 同一计划还需明确用户批准的角色视觉风格。后续 `proposal_packet` 沿用该风格；若制作方案要换风格，先退回人物阶段重新生成并审阅受影响的角色图，再继续后续制作。不能保留旧图并假设它与新风格兼容。
5. 先生成一张代表性角色的正面全身锚点作为样张。用户审阅锚点的身份、年龄、面貌、服装、整体造型与已批准风格；拒绝时只重做该锚点。样张获批后再生成其他所选角色的锚点，并逐张审阅。
6. 所选锚点均获批后，使用每张角色自己的锚点生成身份包派生图。派生图按 `NarrativeAssets` 当前要求保留五个稳定角色：`portrait_front`、`portrait_side`、`full_body_front_headless`、`full_body_side_headless`、`full_body_back_headed`。每个新生成的角色包包含六张图：一张单独审阅的锚点，加五张身份包视图。已有旧项目的完整五视图素材继续按现有契约使用，无需追补锚点。全包经过人工审阅后才标记批准并注册到 `NarrativeAssets`。
7. 将角色素材生成视为一个限域的提前生成例外：计划明确提示这些图在稍后的制作方案选择 `text_only` 时不会作为 H3 身份 RefMod 输入；若选择 `identity_refmod`，则可复用已批准且完整的五视图包。不得暗中更改该策略。
8. `reference_assets` 读取并保留已批准的角色记录，只为美术中的场景补齐场景图。现有场景图样张、批次计划、用户审批和哈希校验继续生效。`staging` 与 `assets` 的依赖及质量门不变。

### 产物与审批记录

- `short_drama_characters` 仍只承载人物文字与提示词。
- 扩展 `short_drama_reference_assets` 以支持人物阶段的中间状态：人物阶段可先输出空 `scene_images` 与角色锚点；参考素材阶段再补齐所有场景图。完整角色包仍必须恰好包含现有五个角色视图。
- 新角色参考记录应能区分锚点待审、锚点已批、派生图待审、角色包已批等状态。对未完成的新角色包，不允许通过现有“完整五视图”验证或进入 `NarrativeAssets`；旧项目完整五视图记录继续遵循旧验证规则。
- 每张新派生视图记录它所依据的锚点 SHA-256；锚点重出后，旧派生视图自动视为过期，不能继续进入 RefMod。
- 扩展 manifest：`characters` 声明图像工具和子阶段审批；`reference_assets` 接收先前的部分参考素材并合并而非覆盖。阶段整体仅在所选出图流程完成或用户明确跳过后才能结束。
- 每次重做保存新版本。对带有新来源哈希的角色图片，角色档案、提示词或画风变化时标为过期；用户重新批准之前不得继续下游引用。只有角色包、锚点和所有视图都没有本次新增的来源哈希/提示词字段的历史五视图包才按旧契约读取和使用；若只出现部分新字段，就必须满足新契约。旧版 `stale` 标记按原语义处理，并始终阻止下游使用。
- 图像生成仍须遵循决策日志、工具预检、工具专属 Layer 3 指引、成本展示和每关人工审批。生产治理规则只为人物参考图增加此限域例外。
- 把提前选定的新角色图画风作为 `style_selection` 决策记录，subject 固定为 `Character reference visual style`。只使用 `user_approved=true` 的最新选择；如最后一条是待审修订，等待批准后再验证或生成。制作方案后续若变更它，追加同一 category/subject 的修订记录，保留被替换的选项，并使带有该风格来源哈希的早期角色图过期。旧项目没有这些来源记录时，仍按其既有参考素材契约处理。

### Dashboard 展示

人物阶段的角色工作台按角色 ID 展示该角色当前锚点/视图、待审或已批准状态，以及版本和来源。角色已有 `sheetImage` 且出现新锚点时，两张图并列显示，旧图的查看与复制操作保留。待审图片必须醒目标记，不能显示成正式获批素材，也不能同时显示“尚未出图”。不可用的锚点或派生图要说明原因。显示角色阶段的早期图不会代替后续“参考素材”阶段报告。Dashboard 继续不写项目文件、不批准关卡、不调用生成工具。

`image_batch_plan` 和 `character_image_batch_plan` 里的输出路径表示将来的文件位置，只以文本展示。实际样图或已生成图片通过对应的媒体记录预览。

新版角色包中，派生视图的 `source_anchor_sha256` 与当前锚点的 `anchor_sha256` 不一致时，该视图和整组参考图均显示“已过期”。锚点按自身的批准与过期状态显示，旧版五视图包继续按显式 `stale` 标记显示。已有记录但格式不支持预览的图片保留审核状态，并显示“此格式不支持图片预览”。仅当角色既没有可用的旧设定图，也没有锚点或派生视图的图片路径记录时，角色工作台才显示“尚未出图”。

## 约束与实现判断

- 早期人物图是可选的，出图名单和预算必须先逐项展示；没有已配置图像工具时按完整 capability menu 报告，不自动改用其他提供方。
- 新角色锚点的人工审阅是强制关卡；不能沿用自动确认选项。
- 新生成的参考图存放在 `projects/<project-id>/assets/images/characters/<character-id>/`，路径项目相对，历史版本不覆盖。旧项目沿用已记录的项目内路径。
- 新图的所有记录路径必须匹配自身 `character_id`，不含 `.` 或 `..` 路径段，并且实际文件解析后仍位于该角色目录中；旧项目记录按旧的项目内路径规则读取。
- Provenance-bearing character previews use a character-scoped media request; Backlot checks the resolved file remains in the requested character's directory. Legacy previews continue using the project-scoped media route.
- Backlot 对项目级 `short_drama_reference_assets` 聚合优先读取 `artifacts/short_drama_reference_assets.json`；仍保留每个阶段 checkpoint 自己的素材快照。
- 参考素材 schema 的 `scene_images` 当前至少要求一条，且角色包要求五个视图；即使 schema 允许人物阶段的中间空场景清单，`reference_assets` 阶段完成检查仍要求美术中的每个场景都有恰好一张获批图。新生成的完整包还要求独立锚点与五个视图路径互不重复；旧完整五视图包也要求五个不同的 resolved path。实现需放宽中间 artifact 的结构验证，同时在 `reference_assets` 完成、`staging` 和 RefMod 注册处保留更严格的完整性验证；旧完整五视图包维持旧契约。
- 若用户改写已获批的角色圣经，使用检查点历史保存旧版本，并使受影响的人物图失效；不静默将旧图归属到新描述。
- 字符档案和画风哈希的新鲜度检查仅应用于带有该 provenance 的新参考包。历史五视图包继续使用旧验证规则；如存在明确 `stale` 标记则不允许下游使用。
- 现有 demo 是只读示例。是否补充人物阶段含锚点与拒绝/重出状态的演示数据由实现者决定，但不得将示例标成真实审批。

## 验收标准

1. 人物文字圣经未获批时，不发生图片生成调用。
2. 人物出图计划未获批时，不发生图片生成调用；计划能准确展示角色数、模型、张数、估算成本、输出路径和视觉风格。
3. 人物阶段选定的画风会出现在后续制作方案中；风格变更会阻止新生成的旧角色图静默流入下游，并触发重新生成和审阅。
4. 锚点未获批时，派生视图生成不可继续；拒绝锚点能只针对该图重出并保留旧版本。
5. 早期角色素材的中间 artifact schema-valid，且待审/不完整素材不会注册或流入 staging/H3。
6. `reference_assets` 能合并已有角色记录并补齐场景记录；每个场景最终仍恰有一个已批准、哈希匹配的图片。
7. `identity_refmod` 能消费批准的新六图角色包或符合现有契约的旧五视图角色包；每个五视图包的五条视图路径互不重复，新包的五视图还必须都绑定到当前锚点。`text_only` 不产生身份 RefMods，也不会悄悄改用早期角色图。
8. 用户选择跳过或只生成部分角色时，流程如实记录并继续到原后续阶段；未选择的角色不会自动出图。
9. Dashboard 显示早期图的真实路径、状态和版本，待审图标识明确；Dashboard 本身不触发生成或审批。
10. 历史项目仍可读取；其他短剧阶段、非短剧流程、场景图质量门与逐镜视频审批不退化。
11. A C01 media request cannot serve a symlink resolving to a C02 image, while a legacy project-local media URL still works.
12. A character with both an approved `sheetImage` and a pending new anchor sees both; the old sheet's preview/copy operation remains available.
13. A view tied to an old anchor digest marks itself and its pack stale even without an explicit stale flag. Views tied to the current digest retain their status. A recorded anchor in an unsupported format retains its status and explains the preview limitation. “尚未出图” appears only when no image record or old sheet exists.
14. Output paths in both image batch plans appear as text and trigger zero media requests. Separately bound sample media remains previewable.

## 留给实现者

- 在检查点协议中选择最小且可回放的子阶段状态表示，确保每次等待人工批准都能从项目目录恢复。
- 让 JSON Schema 描述合法的中间锚点状态，并在阶段边界用确定性 validator 要求完整角色包和全量场景图。
- 连接现有 Dashboard 图片索引与 `short_drama_reference_assets`，为人物阶段报告提供可信的 pending/approved 图片路径。
- 用 fixtures 覆盖早期批次、锚点拒绝、派生视图完成、跳过角色图、文本变更使图片过期、进入 identity_refmod 与 text_only 两条路径。
