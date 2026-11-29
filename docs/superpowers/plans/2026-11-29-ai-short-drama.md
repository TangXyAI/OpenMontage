# AI 短剧制作 Pipeline 实施计划

> **面向执行代理：** 必须逐项执行本计划。后续实施时使用 `superpowers:executing-plans`，或经用户选择后使用 `superpowers:subagent-driven-development`。各任务按勾选框跟踪。

**目标：** 新增一个端到端短剧制作 pipeline，将 `shuohao-skills` 的七个自包含技能接入 OpenMontage，并产出逐镜 MP4 与每集成片。

**架构：** 将上游 skill 与 Node.js helper 作为新目录 vendored 到仓库；为短剧专属 artifact 添加 schema 和核心登记；新增 pipeline manifest 与阶段导演技能。复用现有媒体工具，Singularity V2 Ref2VA 作为首选本机 H3 路线；不得自动切换到 HyperFlow 或托管 provider。

**技术栈：** Python/YAML pipeline manifest、JSON Schema、Markdown 阶段技能、Node.js 18+ 上游 helper、OpenMontage ComfyUI/H3 工具。

**设计稿：** `docs/superpowers/specs/2026-11-29-ai-short-drama-pipeline-design.md`

## 全局约束

- 新 pipeline 名称为 `short-drama`，首期状态为 beta。
- 现有 pipeline、工具和阶段技能行为保持不变。
- 只允许在 `schemas/artifacts/__init__.py` 与 `lib/checkpoint.py` 中追加登记项；不修改已有登记项或 `ALL_KNOWN_STAGES`。
- 场景图必须在 `staging` 前生成并通过审批；不允许提示词推测站位。
- `characters` 只产出文字设定与提示词；`reference_assets` 将获批提示词生成图片，不重写人物设定。
- 每个 storyboard 切点生成独立 MP4；每集另合成一条成片。
- 短剧资产生成设置 `shot_policy="single_shot"`，每条实际提交 H3 提示词必须且只能包含一个 `[Shot 1]`。
- Singularity V2 Ref2VA 是首选路线，使用 `comfyui_video`、`model_family="minimax_h3_local"`、`operation="reference_to_video"` 和显式 API 格式工作流。工作流不可运行时阻塞，不自动替换变体。
- RefMod 的实际 conditioning 必须经过 `MiniMaxH3RefModTextEncode` 接入 `SelfLiftH3Sampler.positive`；若存在 `ConditioningZeroOut`，同一编码输出还必须进入 sampler 的 `negative` 分支。
- 每条本机 H3 提交提示词都必须通过 OpenMontage 的 H3 prompt review，且审查哈希绑定实际提示词、有效时长/帧数和参考素材。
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

- [ ] 从上游 `references/schema.md` 与 JSON 样例确定每个 artifact 的字段、ID 规则、episode/scene/shot 关系。
- [ ] 为九个短剧 artifact 编写独立 JSON Schema；保持 `characters` 文字提示词和 `reference_assets` 图片路径/provenance 分离。
- [ ] 只向 `ARTIFACT_NAMES` 追加九个短剧 artifact 名称。
- [ ] 只向 `CANONICAL_STAGE_ARTIFACTS` 追加自定义阶段映射：`adaptation`、`characters`、`art`、`drama_script`、`reference_assets`、`staging`、`storyboard`、`drama_edit`、`drama_compose`。
- [ ] 保留 `idea → brief`、`proposal → proposal_packet`、`assets → asset_manifest` 的既有映射；不改已有条目。

**交付：** 新阶段 artifact 可由现有 checkpoint 机制按 schema 校验，既有 pipeline 映射不变。

### Task 3: 准备 Singularity V2 Ref2VA API 工作流

**文件：**
- 新建 `skills/pipelines/short-drama/workflows/singularity-v2-ref2va-api.json`（从已安装的 Singularity V2 UI 工作流导出 API 格式）。

**接口：**
- `comfyui_video` 入参固定走用户选择的 `variant_id` 对应路线，并传入 `model_family="minimax_h3_local"`、`operation="reference_to_video"`、`workflow_path` 和 `output_node`。
- RefMod 输入使用已批准的项目资产与 loader mapping；调用前由现有 `refmod_workflow.py` 绑定工作流。

**步骤：**

- [ ] 使用 `lib.local_h3_variants` 枚举本机 H3 检查点、量化方式、操作类型和工作流状态；将 Singularity V2 Ref2VA 记为首选 variant。
- [ ] 获取或导出 Singularity V2 UI 工作流的 API 格式副本，只新增副本，不覆盖用户原工作流。
- [ ] 使用 `workflow_bindings` 明确绑定 prompt、场景/角色参考图、帧数和 seed；明确 `output_node`，不依赖节点默认值。
- [ ] 使用 `variant_route` / `variant_option` 记录本机 variant，decision log 采用 `category="provider_selection"`、`subject="Local H3 variant"`；只在用户明确批准后切换到备选变体。
- [ ] 确认 API 图有唯一的 H3 Ref2VA 节点、正确的 `SelfLiftH3Sampler`、prompt 输入与视频输出节点。
- [ ] 为 RefMods 保证 `MiniMaxH3RefModTextEncode` 输出连接到 sampler positive；若有 `ConditioningZeroOut`，连接同一输出到 negative 分支。
- [ ] 阶段导演在 variant 不可运行时报告阻塞和导出要求；不得自动使用 HyperFlow、其他 H3 变体或云端路线。

**交付：** 新增 API 工作流副本可由现有 `comfyui_video` 明确调用，RefMod 不会出现“加载成功但未参与 conditioning”的静默失败。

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

- [ ] 按序配置 `idea → adaptation → characters → art → drama_script → proposal`，使用任务 2 的 artifact 名称。
- [ ] 在 manifest 的 orchestration 配置中注册新的 `executive-producer.md`，让其串联阶段顺序、审批门、退回和分集进度。
- [ ] 设置首期 `stability: beta`、阶段审批门、review focus、成功标准和可用 OpenMontage tools。
- [ ] 阶段导演从 `skills/short-drama/upstream/<skill>/` 读取对应 SKILL/reference，并用 Node 直接调用 vendored `.mjs`；使用显式 `output_path` 写入 `projects/<project_id>/`，不依赖上游 Bash 安装器或软链。
- [ ] `proposal` 汇总可用本机 H3 variants，首选 Singularity V2 Ref2VA，并提前说明 API 工作流状态、资源、音乐和费用估算。
- [ ] 设定从角色/美术/剧本回退到前序阶段的 revision 规则，保存 checkpoint 历史。

**交付：** 新 manifest 可由现有 pipeline loader 发现，且不会覆盖现有 pipeline。

### Task 5: 先生成场景图，再做站位

**文件：**
- 新建 `skills/pipelines/short-drama/reference-assets-director.md`
- 新建 `skills/pipelines/short-drama/staging-director.md`

**步骤：**

- [ ] 在 manifest 中于 `art`/`proposal` 后、`staging` 前加入 `reference_assets` 阶段。
- [ ] 通过 OpenMontage 图像工具生成每个地点的场景图；角色参考图作为可选支路，只消费 `short_drama_characters` 中已批准的提示词。
- [ ] 在图像生成前展示批次、模型和成本，审批后生成；生成后由用户确认场景图，再写入 `short_drama_reference_assets`。
- [ ] 对后续需稳定复用的获批场景/角色/道具图，按镜头需要调用 `comfyui_refmod` 提取项目级 RefMods；只登记被镜头使用的状态，不重做或覆盖来源图片。
- [ ] `staging` 要求每个场景都有已批准的场景图；使用上游站位 helper/验证器，并把实际图片路径写入 artifact。
- [ ] 将已批准 blocking 自动交给 storyboard 阶段，不要求手工复制。

**交付：** 无场景图时 staging 被拒绝；有图时每场站位可追溯到对应场景图。

### Task 6: Storyboard 到逐镜本机 H3 MP4

**文件：**
- 新建 `skills/pipelines/short-drama/storyboard-director.md`
- 新建 `skills/pipelines/short-drama/assets-director.md`

**接口：**
- 输入：`short_drama_outline`、`short_drama_characters`、`short_drama_art`、`short_drama_script`、`short_drama_staging`、`short_drama_reference_assets`。
- 输出：`short_drama_storyboard`；后续 `asset_manifest` 每个 shot 一项，包含唯一 shot ID、MP4 路径、模型/variant、seed、提交 prompt、H3 review、RefMod provenance 和时长。

**步骤：**

- [ ] 使用上游 storyboard helper 生成段/切镜，并在每场首段自动写入 approved blocking。
- [ ] 资产导演将每个 cut 派生成一个单镜头 H3 提交提示词；保留原始上游 segment prompt，不覆盖批准的 storyboard。
- [ ] 对每条实际提交的单镜头提示词和实际参考图调用 H3 prompt review；review 之后任何变化都重新审查。
- [ ] 每条 review 传入 `shot_policy="single_shot"` 和实际有效时长；拒绝多于一个 `[Shot 1]` 或与 storyboard 时长/帧数不符的请求。
- [ ] 在视频生成前展示精确镜头数、Singularity V2 variant/checkpoint、API 工作流状态、RefMod 列表、帧数/时长、资源估算和音乐/旁白方案。
- [ ] 每个 shot 的 `comfyui_video` 调用只传入该镜头实际需要的有序 RefMod 集合，并将 `refmod_asset_ids`、源图哈希和 RefMod 哈希写入 asset provenance。
- [ ] 生成一个样例镜头并经过人工确认后再批量生成；每个 cut 写独立 MP4 到 `assets/video/<episode_id>/<shot_id>.mp4`。
- [ ] 对工作流无法直接生成的短镜头，保留原始 take，并在剪辑阶段裁切到 storyboard 标定时长。
- [ ] H3 原生音频承载对白；单独生成 TTS 旁白。禁止用 TTS 重复角色对白。
- [ ] 生成后逐镜审查视频/音频，并在进入 edit 前审批 shot assets。

**交付：** 每个 storyboard cut 有且只有一个独立 MP4，资产清单能追溯到精确 H3 请求和参考条件。

### Task 7: 多集剪辑与成片合成

**文件：**
- 新建 `skills/pipelines/short-drama/edit-director.md`
- 新建 `skills/pipelines/short-drama/compose-director.md`

**步骤：**

- [ ] 生成 `short_drama_edit_decisions`，按 episode 分组时间线，按 storyboard 顺序引用 shot asset，不得跨集。
- [ ] 为每集单独调用现有视频合成工具，输出 `renders/<episode_id>.mp4`；保留所有逐镜 MP4。
- [ ] 在 `short_drama_render_report` 中列出每集最终成片路径、规格、时长、验证信息和 review 记录。
- [ ] 根据现有规则呈现可用 composition runtime/authoring mode；最终检查每集成片和全部音轨。

**交付：** 一个项目含多集镜头素材及每集一条最终成片；可在项目 workspace 追溯每集时间线。

## 执行边界

- 本计划没有授权修改 `skills/INDEX.md`、`AGENT_GUIDE.md`、`PROJECT_CONTEXT.md`、现有 pipeline/工具/测试文件，也没有授权下载模型或执行媒体生成。
- 只有设计稿中允许的两处共享登记可修改，其余代码、schema、workflow、技能内容均为新增文件。
- 本计划不安排新增或运行测试；如果实施阶段需要这类验证，应先取得用户明确授权。
