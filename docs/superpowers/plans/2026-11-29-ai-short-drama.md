# AI 短剧制作 Pipeline 实施计划

> **面向执行代理：** 必须逐项执行本计划。后续实施时使用 `superpowers:executing-plans`，或经用户选择后使用 `superpowers:subagent-driven-development`。各任务按勾选框跟踪。

**目标：** 新增一个端到端短剧制作 pipeline，将 `shuohao-skills` 的七个自包含技能接入 OpenMontage，并产出逐镜 MP4 与每集成片。

**架构：** 将上游 skill 与 Node.js helper 作为新目录 vendored 到仓库；为短剧专属 artifact 添加 schema 和核心登记；新增 pipeline manifest 与阶段导演技能。复用现有媒体工具，Singularity V2 Ref2VA 作为首选本机 H3 路线；不得自动切换到 HyperFlow 或托管 provider。
**渲染契约：** proposal 复用现有 renderer_family 枚举；H3 镜头驱动的分集剪辑默认映射到 cinematic-trailer，实际 short-drama 格式保存在 metadata.short_drama。

**技术栈：** Python/YAML pipeline manifest、JSON Schema、Markdown 阶段技能、Node.js 18+ 上游 helper、OpenMontage ComfyUI/H3 工具。

**设计稿：** `docs/superpowers/specs/2026-11-29-ai-short-drama-pipeline-design.md`

## 全局约束

- 新 pipeline 名称为 `short-drama`，首期状态为 beta。
- 现有 pipeline、工具和阶段技能行为保持不变。
- 只允许在 `schemas/artifacts/__init__.py` 与 `lib/checkpoint.py` 中追加登记项；不修改已有登记项或 `ALL_KNOWN_STAGES`。
- 场景图必须在 `staging` 前生成并通过审批；不允许提示词推测站位。
- `characters` 只产出文字设定与提示词；`reference_assets` 将获批提示词生成图片，不重写人物设定。
- 每个 storyboard 切点生成独立 MP4；每集另合成一条成片。
- Singularity V2 Ref2VA 是首选路线，使用 `comfyui_video`、`model_family="minimax_h3_local"`、`operation="reference_to_video"` 和显式 API 格式工作流。工作流不可运行时阻塞，不自动替换变体。
- RefMod 的实际 conditioning 必须经过 `MiniMaxH3RefModTextEncode` 接入 `SelfLiftH3Sampler.positive`；若存在 `ConditioningZeroOut`，同一编码输出还必须进入 sampler 的 `negative` 分支。
- 每条本机 H3 提交提示词都必须通过 OpenMontage 的 H3 prompt review，且审查哈希绑定实际提示词、参考素材、有效帧数、时长和 single-shot 策略。
- 角色对白使用 H3 原生音频；TTS 只用于旁白。
- 本计划不包含实际媒体生成；生产生成仍由 pipeline 在人工审批后执行。

## 审查重点

- Singularity V2 工作流仍是 UI 格式、缺少输出节点或节点不匹配时，应阻塞本机路线并提示 API 导出要求。
- RefMod loader 虽然运行，但 Text Encode 没有进入 sampler 的实际正向/负向 conditioning 时，应阻塞生成。
- 任一场景没有已批准场景图时，`staging` 不得完成。
- 镜头 ID、MP4 路径和 episode ID 必须一一对应；每集 timeline 不得串集。
- 派生 H3 提示词或参考图哈希在审查后变化时，必须重新审查，不能复用旧 review。

---

### Task 1: Vendoring 上游短剧技能

**文件：**
- 新建 `skills/short-drama/upstream/`，容纳七个上游 skill 目录及各自脚本、references、examples。
- 新建 `skills/short-drama/README.md`，记录上游来源、Node 要求和自测入口。
- 新建 `skills/short-drama/LICENSE` 与 `skills/short-drama/NOTICE`。

**步骤：**

- [x] 将 `novel-outline`、`novel-characters`、`novel-art`、`novel-script`、`novel-staging`、`novel-storyboard`、`character-refs` 按原目录结构复制到新目录。
- [x] 保留 Apache-2.0 许可证和上游来源说明；不编辑 `D:\AI\shuohao-skills`。
- [x] 在 README 中记录 Node.js 18+、无 npm 依赖，以及七个 vendored `scripts/selftest.mjs` 入口，供后续授权的验证流程使用；本任务不运行自测。

**交付：** 七个 skill 可以从 OpenMontage 新目录独立读取，脚本仍使用各自的 `{baseDir}`。

### Task 2: 建立短剧 artifact schema 与 checkpoint 登记

**文件：**
- 新建 `schemas/artifacts/short_drama_outline.schema.json`
- 新建 `schemas/artifacts/short_drama_characters.schema.json`
- 新建 `schemas/artifacts/short_drama_art.schema.json`
- 新建 `schemas/artifacts/short_drama_script.schema.json`
- 新建 `schemas/artifacts/short_drama_reference_assets.schema.json`
- 新建 `schemas/artifacts/short_drama_staging.schema.json`
- 新建 `schemas/artifacts/short_drama_storyboard.schema.json`
- 新建 `schemas/artifacts/short_drama_edit_decisions.schema.json`
- 新建 `schemas/artifacts/short_drama_render_report.schema.json`
- 追加 `schemas/artifacts/__init__.py:ARTIFACT_NAMES`
- 追加 `lib/checkpoint.py:CANONICAL_STAGE_ARTIFACTS`

**步骤：**

- [x] 从上游 `references/schema.md` 与 JSON 样例确定每个 artifact 的字段、ID 规则、episode/scene/shot 关系。
- [x] 为九个短剧 artifact 编写独立 JSON Schema；保持 `characters` 文字提示词和 `reference_assets` 图片路径/provenance 分离。
- [x] 只向 `ARTIFACT_NAMES` 追加九个短剧 artifact 名称。
- [x] 只向 `CANONICAL_STAGE_ARTIFACTS` 追加自定义阶段映射：`adaptation`、`characters`、`art`、`drama_script`、`reference_assets`、`staging`、`storyboard`、`drama_edit`、`drama_compose`。
- [x] 保留 `idea → brief`、`proposal → proposal_packet`、`assets → asset_manifest` 的既有映射；不改已有条目。

**交付：** 新阶段 artifact 可由现有 checkpoint 机制按 schema 校验，既有 pipeline 映射不变。

### Task 3: 准备 Singularity V2 Ref2VA API 工作流

**文件：**
- 新建 `skills/pipelines/short-drama/scripts/prepare-singularity-workflow.mjs`，把本机选中的 API graph 清理后复制到项目工作区。

**接口：**
- 输入：`variant_route`、项目 ID/root、该项目的 aspect ratio。
- 输出：native-ref2va 与 project-refmod 两个项目级 `workflow_path`、`output_node="243"`、各自 `workflow_bindings` 和 workflow provenance。
- 每镜的 prompt、对齐后的 `num_frames`、`frame_rate=24`、seed、场景参考图或 RefMods 由 assets 导演按所选 workflow variant 传给 `comfyui_video`，不得在同一图中混用 native H3 image 和 project RefMods。

**步骤：**

- [x] 使用现有 API 图 `G:\ComfyUI\Shared\workflows\MiniMaxH3\04_综合流程\一采到二采\minimax_h3_singularity_V2_r2va.api.json` 作为来源，复制到 `projects/<project_id>/workflows/singularity-v2-ref2va-api.json`；不修改 ComfyUI 源图。其他机器若只有 UI 图，则提示导出 API 格式并阻塞；不自动改用别的变体。
- [x] 编写确定性 helper：验证 H3 prompt、场景图、整数时长公式、sampler positive/negative、模型/LoRA/upscaler、视频与音频解码、MP4 保存的精确节点连接；不匹配时阻塞。生成 native-ref2va 与移除 native 图像输入的 project-refmod 两个原子项目副本，不覆盖所选源图。
- [x] 画幅枚举映射来自 ComfyUI `ResolutionSelector`：`16:9` 映射 `16:9 (Widescreen)`，`9:16` 映射 `9:16 (Portrait Widescreen)`；其他值报错。
- [x] native-ref2va 绑定：`prompt → 11.prompt`、`num_frames → 11.length`、`seed → 233.seed`、`reference_images.location → 214.image`；project-refmod 不绑定 native reference；两图固定 `output_node="243"`。
- [x] 源图校验并记录 `node 19` 的 `17k+5` 换算式；生成副本将对齐后的整数帧数直接绑定到 H3 节点，并移除仅用于源图换算的 `node 17/19`。
- [x] helper 提供 `--frame-count-seconds N`，按 3–14 秒整数请求时长输出 `num_frames`、24 fps 和有效时长，供逐镜 H3 review 与生成共用；拒绝 15 秒请求，因为公式输出的有效时长将超过 15 秒审核上限。
- [x] helper 确认源图已有可供 `refmod_workflow.py` 注入的 SelfLift positive 与 ConditioningZeroOut negative 分支；实际 RefMods 绑定由 Task 6 的 `comfyui_video` 调用执行。


**交付：** 项目级 workflow copy 不含示例 prompt 或原始参考路径；每镜调用可把精确审查文本与批准参考绑定到 Singularity V2 H3 节点。
### Task 4: 新增 pipeline manifest 与前期阶段导演

**文件：**
- 新建 `pipeline_defs/short-drama.yaml`
- 新建 `skills/pipelines/short-drama/idea-director.md`
- 新建 `skills/pipelines/short-drama/executive-producer.md`
- 新建 `skills/pipelines/short-drama/adaptation-director.md`
- 新建 `skills/pipelines/short-drama/characters-director.md`
- 新建 `skills/pipelines/short-drama/art-director.md`
- 新建 `skills/pipelines/short-drama/drama-script-director.md`
- 新建 `skills/pipelines/short-drama/proposal-director.md`

**步骤：**

- [x] 按序配置 `idea → adaptation → characters → art → drama_script → proposal`，使用任务 2 的 artifact 名称。
- [x] 在 manifest 的 orchestration 配置中注册新的 `executive-producer.md`，让其串联阶段顺序、审批门、退回和分集进度。
- [x] 设置首期 `stability: beta`、阶段审批门、review focus、成功标准和可用 OpenMontage tools。
- [x] 阶段导演从 `skills/short-drama/upstream/<skill>/` 读取对应 SKILL/reference，并用 Node 直接调用 vendored `.mjs`；使用显式 `output_path` 写入 `projects/<project_id>/`，不依赖上游 Bash 安装器或软链。
- [x] `proposal` 使用 `lib.local_h3_variants` 展示本机检查点、工作流状态、操作、量化和资源；用 `variant_route`/`variant_option` 记录用户选中的 `provider_selection` / `Local H3 variant` 决策。首选 Singularity V2 Ref2VA；不可运行时列出导出要求并阻塞，不自动切换；同时说明 LoRA/strength、其他栈文件、音乐和费用估算。读取 `server_info` 确认 ComfyUI 已启动并查看实际 VRAM；本次预检的服务为停止状态，显卡 16 GB VRAM，模型文件约 31.67 GB，运行前必须重新确认实际可运行性。
- [x] 设定从角色/美术/剧本回退到前序阶段的 revision 规则，保存 checkpoint 历史。
- [x] proposal 在审批前留空 render_runtime；锁定与 brief 画幅一致的输出 profile，并在审批后记录 runtime、authoring mode 和 profile。

**交付：** 新 manifest 可由现有 pipeline loader 发现，且不会覆盖现有 pipeline。

### Task 5: 先生成场景图，再做站位
**文件：**
- Modify `pipeline_defs/short-drama.yaml`：加入 reference_assets 与 staging 阶段和图片审批 sub-stages
- Modify `schemas/artifacts/short_drama_reference_assets.schema.json`：支持计划、生成、审批状态；终审后把获批项目图片登记进 `NarrativeAssets` catalog
- 新建 `skills/pipelines/short-drama/reference-assets-director.md`
- 新建 `skills/pipelines/short-drama/staging-director.md`
- Modify `schemas/artifacts/short_drama_staging.schema.json`：保存每个站位地点的参考路径和 SHA-256
- 新建 `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs`：复核获批图片哈希并渲染原始图片路径

**步骤：**

- [x] 在 manifest 中于 `art`/`proposal` 后、`staging` 前加入 `reference_assets` 阶段；配置生成前批次计划审批、单张样例审批和生成后图片审批 sub-stages。
- [x] 通过 OpenMontage 图像工具生成每个地点的场景图；角色参考图作为可选支路，只消费 `short_drama_characters` 中已批准的提示词。
- [x] 在图像生成前展示批次、模型和成本，审批后生成；生成后由用户确认场景图，再写入 `short_drama_reference_assets`。
- [x] 将 `short_drama_reference_assets` schema 扩展为 planned/generated/approved 状态；在本阶段记录每张图片的来源提示词、工具和哈希，不提取 RefMods，以免 staging 依赖 H3 服务。
- [x] 终审后调用 NarrativeAssets API 登记项目内获批图片；所有供应图先复制到项目内并记录实际副本 hash。
- [x] `staging` 要求每个场景都有已批准的场景图；复核文件哈希、保存路径和 SHA-256 到 artifact；使用 pipeline-local 校验 helper 阻止路径/字节替换，并把真实图片路径直接写入交互报告。


**交付：** 无场景图时 staging 被拒绝；有图时每场站位可追溯到对应场景图。

### Task 6: Storyboard 到逐镜本机 H3 MP4

**文件：**
- Modify `pipeline_defs/short-drama.yaml`：加入 storyboard 与 assets 阶段、sample/batch 子阶段
- 新建 `skills/pipelines/short-drama/storyboard-director.md`
- 新建 `skills/pipelines/short-drama/assets-director.md`
- Modify `skills/pipelines/short-drama/scripts/prepare-singularity-workflow.mjs`：验证端到端节点连线并输出 native/project-RefMod 两个工作流变体

**接口：**
- 输入：`short_drama_outline`、`short_drama_characters`、`short_drama_art`、`short_drama_script`、`short_drama_staging`、`short_drama_reference_assets`。
- 输出：`short_drama_storyboard`；后续 `asset_manifest` 每个 shot 一项，包含唯一 shot ID、MP4 路径、模型/variant、seed、提交 prompt、H3 review、RefMod provenance 和时长。

**步骤：**

- [x] 使用上游 storyboard helper 生成段/切镜，并在每场首段自动写入 approved blocking。
- [x] 资产导演将每个 cut 派生成一个单镜头 H3 提交提示词；保留原始上游 segment prompt，不覆盖批准的 storyboard。
- [x] 项目开始生成前调用 helper 一次，创建 native-ref2va / project-refmod 两份 workflow；分别验证端到端节点连线。H3 单镜头 prompt review 绑定每次提交的实际提示词和参考哈希。
- [x] 在视频生成前展示精确镜头数、Singularity V2 variant/checkpoint、LoRA/strength、API 工作流状态、RefMod 列表、帧数/时长、资源估算和音乐/旁白方案。对每个 cut 使用 `max(3, ceil(target_seconds))` 整数秒本机 H3 take，保留原片并在 edit 裁切到 storyboard target。
- [x] 视频批次审批后，仅在 proposal 选择 identity_refmod 时调用 `comfyui_refmod`；使用 catalog 内完整五视图角色包。text_only 用 native Ref2VA 图像路径，不提取或伪称身份 RefMod；两种模式不混用同一张图的 native reference 与 project RefMods。
- [x] 生成一个样例镜头并经过人工确认后再批量生成；每个 cut 以 shot_id-raw 为 raw asset ID，写原始 H3 片到 `assets/video/<episode_id>/raw/<shot_id>.mp4`。
- [x] 对工作流无法直接生成的短镜头，保留原始 take，并在剪辑阶段裁切到 storyboard 标定时长。
- [x] H3 原生音频承载对白；单独生成 TTS 旁白。禁止用 TTS 重复角色对白。
- [x] 生成后逐镜审查视频/音频，并在进入 edit 前审批 shot assets。

**交付：** 每个 storyboard cut 有且只有一个独立 MP4，资产清单能追溯到精确 H3 请求和参考条件。

### Task 7: 多集剪辑与成片合成

**文件：**
- Modify `pipeline_defs/short-drama.yaml`：加入 drama_edit 与 drama_compose 阶段
- Modify `schemas/artifacts/short_drama_edit_decisions.schema.json`：记录 raw/trimmed shot 关系
- 新建 `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs`，按阶段校验图片哈希、逐集镜头清单、路径隔离及 render report
- 新建 `skills/pipelines/short-drama/edit-director.md`
- 新建 `skills/pipelines/short-drama/compose-director.md`

**步骤：**

- [x] 生成 `short_drama_edit_decisions`，按 episode 分组时间线，按 storyboard 顺序引用 shot asset，不得跨集。
- [x] 用 video_trimmer 按 storyboard 时长从每个原始 H3 片输出一个逐镜交付 MP4 到 `assets/video/<episode_id>/shots/<shot_id>.mp4`；追加 trimmed-shot 项到 asset_manifest，记录 raw_asset_id/final_asset_id/source path/output path。每集 EDL 的 cuts.source 引用 final_asset_id，供 video_compose 解析。持久化 manifest 保持项目相对路径；合成调用生成校验过的项目绝对路径副本。
- [x] 为每集单独调用现有视频合成工具，按剪辑 artifact 中的逐镜交付片输出 `renders/<episode_id>.mp4`；保留原始片和逐镜交付 MP4。
- [x] 在 `short_drama_render_report` 中列出每集成片、逐镜输出和逐集 review；另生成标准 `final_review` aggregate，只有所有 episode checks 通过时总状态为 pass，metadata 列出全部 episode 输出和检查。
- [x] 根据现有规则呈现可用 composition runtime/authoring mode 与 profile；逐集保存独立 review 帧并聚合最终检查。

**交付：** 一个项目含多集镜头素材及每集一条最终成片；可在项目 workspace 追溯每集时间线。

## 执行边界

- 本计划没有授权修改 `skills/INDEX.md`、`AGENT_GUIDE.md`、`PROJECT_CONTEXT.md`、现有 pipeline/工具/测试文件，也没有授权下载模型或执行媒体生成。
- 只有设计稿中允许的两处共享登记可修改，其余代码、schema、workflow、技能内容均为新增文件。
- 本计划不安排新增或运行测试；如果实施阶段需要这类验证，应先取得用户明确授权。



























