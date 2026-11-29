# AI 短剧制作 Pipeline — 设计稿

## 目标

将 `D:\AI\shuohao-skills` 融入 OpenMontage，作为一个全新、端到端的短剧制作 pipeline。一个项目可以包含多集。每个分镜镜头/切点单独生成一个 MP4，合成阶段还会为每集产出一条完整成片。

首期视频生成路线优先通过 ComfyUI 在本机运行 MiniMax H3 的 Singularity V2 Ref2VA 变体。集成会保留上游短剧数据契约和 Node.js 确定性质量门；OpenMontage 负责 provider 状态检查、审批、成本与资源治理、项目文件管理、媒体生成、剪辑和合成。

## 背景

OpenMontage 已支持由 manifest 驱动的叙事视频制作，但还没有为分集改编、角色与美术设定集、动作/对白节拍、基于场景参考图的站位和短剧分镜建立专门模型。上游仓库提供了这些领域流程。新建专用 pipeline 可以保留它们，同时不改变任何现有 pipeline 的行为。

## 目标范围

- 将小说、短篇故事或原创梗概，从改编一路推进到角色/美术文字设定、场景参考图、剧本、站位、分镜、镜头生成、剪辑和分集成片。
- 将上游七个 skill 作为自包含内容纳入仓库，保留所需脚本、参考资料、样例和来源信息。
- 站位必须基于已生成或用户提供的场景图；不允许用提示词推测站位作为正式结果。
- 每个 storyboard 镜头/切点生成一个视频文件，并保留在项目中；每集另行合成为一条完整成片。
- 首期优先使用本机 MiniMax H3 的 Singularity V2 Ref2VA 变体。HyperFlow 或其他本机 H3 变体只能在用户明确选择并记录新路线后使用；不得静默切换到其他变体或托管 H3 provider。
- 场内对白使用 H3 原生音频；旁白单独使用 TTS。音乐选择和生成遵循 OpenMontage 现有音乐方案。
- proposal 复用现有 renderer_family 枚举；H3 镜头驱动的分集剪辑默认使用 cinematic-trailer 合成语法，并在 short_drama metadata 中保留真实分集格式。若获批视觉方案需要其他已支持的合成语法，proposal 必须明确选择。
- 为短剧 artifact 新增一等 schema，并登记对应的阶段契约。
- 将 artifact、参考图、镜头片段、分集成片和报告保存在 `projects/<project_id>/`。
- 遵循 OpenMontage 的 preflight、人工审批、decision log、checkpoint、H3 提示词审查和最终审查流程。
- 保持所有现有 pipeline、阶段技能、工具和生产行为不变。

## 不在本次范围内

- 修改上游源仓库。
- 修改现有 pipeline 定义、阶段技能、provider 或生产行为。
- 首期使用托管 H3 路线。
- 向外部服务发布视频。
- 在 storyboard 阶段生成图片；图片由带审批的参考素材阶段生成。
- 用 Python 重写上游 skill，或把短剧数据压成现有的旁白型 `script` artifact。
- 开发新的 Backlot 界面，或修改全局项目文档和索引。

## 明确避免

- 没有场景图时仍然批准站位。
- 将一集的多个镜头合并成一次生成调用；用户要求每个镜头单独交付 MP4。
- 从已批准 storyboard 提示词派生本机 H3 提交提示词时，丢失或覆盖原始提示词。
- 绕过 ComfyUI 就绪检查、provider 登记、成本/资源说明、模型许可要求、审批门或 H3 提示词审查。
- 为适配短剧流程而修改现有 pipeline 行为。

## 方案比较

### 1. 新建端到端 pipeline — 已选

新增 `short-drama` manifest、专属阶段导演技能、上游 skill 副本和短剧 artifact schema。只在批准的两个共享登记文件中追加内容。图片、本机 H3、TTS、音乐、视频裁切/拼接和合成复用 OpenMontage 现有工具。新短剧 artifact 记录每集独立时间线，合成阶段按集调用现有渲染路径。

这样从源故事到最终交付都在一个项目和 checkpoint 链路中，满足多集、按镜头分别输出的需求。工作量高于只交付提示词包，但不需要改变现有 pipeline。

### 2. 只做前期制作 pipeline

在导出 storyboard 投产包后结束。实现较小，但媒体生成、镜头来源记录、剪辑和分集渲染会离开新项目流程，不满足已选的端到端范围。

### 3. 全部转换成现有通用 artifact

将剧本和分镜映射进现有旁白剧本及单时间线剪辑 artifact。这样会丢失对白/动作结构和多集语义，不采用。

## 文件变更边界

用户允许只在以下两个现有共享文件中追加登记：

- `schemas/artifacts/__init__.py`：向 `ARTIFACT_NAMES` 追加新的短剧 artifact 名称。
- `lib/checkpoint.py`：向 `CANONICAL_STAGE_ARTIFACTS` 追加新自定义阶段与其 canonical artifact 的对应项。

不修改或删除任何已有登记项。Checkpoint 会带 `pipeline_type`，所以自定义阶段由 manifest 校验，无需修改 `ALL_KNOWN_STAGES`。

其他改动全部为新增文件：`pipeline_defs/short-drama.yaml`、新阶段导演技能、vendored skill 目录、新 artifact schema 和项目运行产物。现有 pipeline manifest、阶段技能、工具、registry 行为、索引和通用文档保持不变。

## 建议流程

```mermaid
flowchart LR
  idea[创意与素材输入] --> adaptation[短剧改编大纲]
  adaptation --> characters[角色设定集]
  characters --> art[美术设定集]
  art --> script[短剧剧本]
  script --> proposal[制作方案与审批]
  proposal --> refs[场景图与可选角色参考图]
  refs --> staging[基于图片的开场站位]
  staging --> storyboard[分镜与镜头规格]
  storyboard --> assets[本机 H3 按镜头生成 MP4]
  assets --> edit[分集剪辑决策]
  edit --> compose[分集成片]
```

新 manifest 初始状态为 beta。`idea` 和 `proposal` 复用 OpenMontage 的 `brief` 与 `proposal_packet` 契约。新阶段使用独立名称，避免改动现有 canonical 映射：

| 阶段 | Canonical artifact | 输入与交接 |
|---|---|---|
| `adaptation` | `short_drama_outline` | 记录总集数、单集时长、题材和改编方案；保留上游大纲质量门。 |
| `characters` | `short_drama_characters` | 只产出人物清单、人物画像、稳定角色 ID、形象提示词和音色提示词；本阶段不生成图片。 |
| `art` | `short_drama_art` | 产出场景、叙事道具设定和生成提示词。 |
| `drama_script` | `short_drama_script` | 产出按场组织的动作/对白节拍，并校验每集时长。 |
| `proposal` | `proposal_packet` | 在生成任何图片或视频前，确定制作方向、本机 H3 路线、音乐方案、合成运行时和成本估算。 |
| `reference_assets` | `short_drama_reference_assets` | 将已批准的美术提示词生成场景图，作为站位的必需输入；可选地将已批准的角色形象提示词生成角色参考图。本阶段只生成图像资产，不重新抽取或改写角色设定；包含生成前成本审批和生成后图片审批。供应图必须复制到项目目录；终审后用现有 NarrativeAssets API 登记获批图片，作为 comfyui_refmod 的项目 catalog 集成侧车。 |
| `staging` | `short_drama_staging` | 必须读取已批准的场景图和剧本，产出开场站位和 blocking；每个站位地点都记录项目内图片路径及 SHA-256，并在 staging 前重新校验原始字节；不允许只根据提示词推测。 |
| `storyboard` | `short_drama_storyboard` | 消费大纲、设定集、剧本和站位；自动把已批准的 blocking 写入每场的首个段/切镜，并保留上游段/切镜提示词及参考图清单。 |
| `assets` | `asset_manifest` | 精确核算并审批逐镜视频批次；每个 storyboard 切点生成一个本机 H3 原始片，另行生成 TTS 旁白和音乐；剪辑前还要单独审批生成素材。 |
| `drama_edit` | `short_drama_edit_decisions` | 每镜保留原始 H3 片并按 storyboard 时长输出逐镜交付 MP4；为每集生成独立、有序的时间线，引用裁切片和已批准音频。 |
| `drama_compose` | `short_drama_render_report` 与 `final_review` | 每集合成并审查一条完整成片，同时保留各镜头独立 MP4；`final_review` 汇总全系列状态，短剧报告保留逐集检查；逐集采样帧复制到独立目录，避免现有 renderer 覆盖共享 review-frame 文件。 |

新增 artifact schema：`short_drama_outline`、`short_drama_characters`、`short_drama_art`、`short_drama_script`、`short_drama_reference_assets`、`short_drama_staging`、`short_drama_storyboard`、`short_drama_edit_decisions` 和 `short_drama_render_report`。其中 `short_drama_characters` 保存文字设定与提示词；`short_drama_reference_assets` 保存这些提示词生成出的图片路径、模型和 provenance，不复制人物画像字段。合适的现有契约继续复用，包括 `brief`、`proposal_packet`、`asset_manifest`、`decision_log` 和最终审查。

短剧 JSON 和报告保存于 `projects/<id>/artifacts/`。场景图和角色图保存于 `projects/<id>/assets/images/`。原始 H3 片按集保存在 `projects/<id>/assets/video/<episode_id>/raw/`；按 storyboard 时长裁切后的逐镜交付片保存在 `projects/<id>/assets/video/<episode_id>/shots/`；每集完整成片保存在 `projects/<id>/renders/<episode_id>.mp4`。合成时使用 proposal 批准的输出 profile；工具调用使用相对 manifest 路径的项目内绝对路径副本，持久化 artifact 仍保留项目相对路径。 剪辑阶段将裁切后的逐镜片追加到 asset_manifest；每集 EDL 的 cuts.source 引用这些最终 asset ID，供 video_compose 解析。

每集在 `short_drama_render_report` 的 `shot_outputs` 中列出裁切后的逐镜交付片，并保存完整检查结果。合成阶段另外生成一个标准 `final_review` 聚合 artifact：总状态只有在每集检查均通过时才为 pass，metadata 列出全部 episode 输出与逐集检查；`output_path` 指向代表性成片。

## 本机 Singularity V2 与逐镜生成

- 首选本机 MiniMax H3 **Singularity V2 Ref2VA**。本机权重为 `Minimax-h3_Singularity_ref2va_v2_int8.safetensors`；当前可用 API 图为 `G:\ComfyUI\Shared\workflows\MiniMaxH3\04_综合流程\一采到二采\minimax_h3_singularity_V2_r2va.api.json`。运行时以 `lib.local_h3_variants` 返回的实际 API/UI 状态为准。
- 新 pipeline 不编辑 ComfyUI 原图。它通过新的确定性 helper 校验图像、源图时长到帧数的换算式、H3 conditioning、sampler、video/audio decoder、输出节点、MP4 保存和模型栈连线，清除示例 prompt，并原子写出 native-ref2va 与 project-refmod 两份项目级图。来源图不会被覆盖；任一图线不匹配就阻塞。再交给 `comfyui_video` 使用 `model_family="minimax_h3_local"`、`operation="reference_to_video"`、`workflow_path` 和 `output_node="243"`。如果目标机器只有 UI 图，则提示用户导出 API 格式并阻塞生成，不切换变体。
- 原 API 图中 H3 Ref2VA 节点 `11.prompt` 连到 `PrimitiveStringMultiline` 节点 `2`。项目副本会断开该链接，将 `11.prompt` 设为空 scalar 输入，使 OpenMontage 可以绑定 prompt，也让 H3 review 在 H3 节点上看到审查过的精确文本。
- native-ref2va 工作流绑定：`prompt → 11.prompt`、`num_frames → 11.length`、`seed → 233.seed`、`reference_images.location → 214.image`；输出节点固定为 `243`。project-refmod 图移除 native `ref_images.*` 输入，绑定 `prompt`、`num_frames`、`seed`，防止现有 RefMod 注入器拒绝 native 图片和 project RefMods 的混用。项目画幅由 helper 映射到 `ResolutionSelector` 节点 `20` 的精确枚举值；已选 checkpoint 绑定到 UNETLoader 节点 `30`。源图还含 `PikaFlex-Turbo-8步高清多模态参考视频加速.safetensors` LoRA（强度 1）；保留它并在 proposal 展示完整模型栈，用户明确批准前不得改权重。
- helper 校验来源节点 `19` 的 `17k+5` 公式，并提供 3–14 秒整数请求时长到对齐帧数的确定性换算；15 秒请求会因帧对齐后的有效时长超过 H3 的 15 秒硬上限而被拒绝，超长切镜要退回 storyboard 拆分。项目副本把逐镜 `num_frames` 直接绑定至 H3 节点 `11.length`，不依赖运行时解析 ComfyUI 数学节点。每个 storyboard cut 按 `max(3, ceil(target_seconds))` 取得整数请求秒数，并将 `num_frames`、`frame_rate=24`、有效时长绑定到 H3 review；保留原始 take，再在剪辑阶段裁切到 storyboard 原始时长。对白和关键动作要落在保留区间内。
- `reference_assets` 在图片审批后通过现有 `NarrativeAssets` API 登记项目内 location/character image；`comfyui_refmod` 依赖这个 catalog。项目级 RefMods 在图片通过 staging 与 storyboard 后、视频批次前提取，并由 `refmod_workflow.py` 注入。native `reference_images.location` 与 project RefMods 不得在同一图里混用：`identity_refmod` 使用不含 native H3 image 输入的 project-refmod 图，`text_only` 使用 native Ref2VA location 图并不提取身份 Mod。最终图必须让 `MiniMaxH3RefModTextEncode` 接入 `SelfLiftH3Sampler.positive`；若有 `ConditioningZeroOut`，同一输出还必须连到 sampler 的 `negative`。
- 生成前检查所选 ComfyUI 服务、节点包、API 工作流、checkpoint、配套模型栈和可用显存；说明所选权重适用的许可条款。不得静默下载模型或更换 checkpoint。
- 上游 storyboard 提示词仍是已批准的叙事源文件。每个切点单独调用视频生成时，assets 导演派生且只含 `[Shot 1]` 的单镜头提交提示词，并将实际提交文本和 `h3_prompt_review` 记录到对应 asset。H3 review 绑定实际提交文本、已加载参考图、有效帧数/时长、generation context 和 `shot_policy="single_shot"`；审查后提示词、生成上下文或参考哈希变化时必须重新审查。
- 镜头 MP4 中的 H3 原生音频为对白权威来源。TTS 只生成旁白；剪辑阶段混合旁白、已批准音乐和镜头原生音频，不重复生成对白。
## 治理与 provider 行为

- 开始制作前运行 OpenMontage preflight，并展示已配置能力和本机 H3 就绪情况。
- 未经制作方案审批，不生成场景图或视频。`reference_assets` 阶段还要分别审批图像生成批次和生成后的场景/角色图。
- storyboard 审批后，`assets` 阶段在视频生成前展示精确镜头数、Singularity V2 Ref2VA 变体、checkpoint、LoRA/strength、文本编码器、VAE、API 工作流状态、参考图/RefMod 清单、画幅尺寸、时长假设、资源估算及音乐/配音方案。先生成一个样例镜头并等待审批，再批量生成；剪辑前还要单独审查生成的镜头素材。
- 上游 Node 质量门校验短剧领域数据；OpenMontage schema registry 校验 canonical artifact。
- 上游 H3 结构/对齐检查和 OpenMontage H3 语义审查是两道独立必过门。每条派生的单镜头提示词都要结合实际参考图标签和时长审查。
- 在项目 artifact 中记录 provider、模型、工作流、checkpoint、seed、参考图哈希、提示词审查、成本和变更后的决策。
- 分集合成方案在 proposal 阶段遵守现有 runtime 和 authoring-mode 呈现规则。
- 大纲、角色、美术、剧本之间的返工通过显式 checkpoint send-back 完成，并保留已批准版本历史。

## 约束与风险

- `shuohao-skills` 采用 Apache-2.0。vendored 内容需保留其许可证和 NOTICE。
- 上游脚本要求 Node.js 18+，并声明无 npm 依赖；但目前只在 macOS + Node 24 上测试。在本 Windows 工作区依赖它们前，必须确认兼容性。
- Singularity V2 API 图要先复制到项目并将 H3 prompt 改成可绑定的直接输入；RefMods 还要求 conditioning 正确连接到 sampler。任一条件未满足时，本机路线会阻塞。
- 本次只读预检显示本机 ComfyUI 服务已停止；显卡为 RTX 4070 Ti SUPER、约 16 GB VRAM，Singularity INT8 checkpoint 文件约 31.67 GB。磁盘文件大小不等于实际显存占用，但此路线必须在生产 preflight 中确认可运行；服务或显存条件不满足时阻塞，不自动降级。
- 所选 H3 检查点可能受其自身许可、地域限制和硬件需求约束。若用户之后明确选择 HyperFlow，还需展示 MiniMax H3 Community License 的适用限制。
- 上游 staging skill 目前需要手工把 blocking 句子复制到 storyboard。新 pipeline 必须自动完成该交接。
- 角色、美术和剧本存在创作依赖，可能需要退回前序阶段；返工流程必须保留已批准历史。
- 本机 H3 对生成时长/帧数的要求可能严于上游 storyboard 的 2–5 秒切镜指导。适配层必须在生成前根据实际工作流校验每镜规格；只有保留原始成片后才可裁切。
- 初始 proposal 可能只能估算镜头数；storyboard 完成后的 assets 审批必须在视频生成前给出精确批次成本和资源假设。

## 成功标准

- OpenMontage 能从新 manifest 发现 `short-drama`，且运行时不改变现有 pipeline 行为。
- 每个短剧 artifact 都通过 OpenMontage 登记的 schema 校验；存在上游领域校验器时也通过该校验器。Pipeline-local helper 在 staging/edit/compose 复核哈希、episode 镜头一一对应关系、项目内路径和最终 report。
- 每场站位都必须有对应的已批准场景图，否则不能完成 staging。
- 每个 storyboard 切点都对应一个独立 H3 原始片和一个按 storyboard 时长裁切的逐镜交付 MP4；两者都记录来源，逐镜交付片再用于每集 master。
- H3 原生对白始终是角色对白来源，TTS 只用于旁白。
- 本机 H3 不可用时，阻止已批准路线继续生成，不得静默切换到托管模型。
- 所有运行数据和输出保存在标准项目目录中，且在相应审批关卡展示人工审批状态和成本。

## 留待实施阶段

- 根据上游 schema 和 OpenMontage artifact 约定确定最终字段名。
- 实现阶段导演和适配器，同时遵守“不在 Python 中添加编排逻辑”的架构约定。
- 确定 vendored Node 脚本在 Windows 上的调用方式。
- 在代表性短剧项目完整走通多集、逐镜生成后，再把 pipeline 从 beta 升级。











