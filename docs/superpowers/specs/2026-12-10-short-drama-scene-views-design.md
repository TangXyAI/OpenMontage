# 短剧 H3：叙事前置、设计与分镜合流、双位置图

- 日期：2026-12-10
- 状态：已实现
- 适用管线：`short-drama`（MiniMax H3 / Singularity V2 本地路线）
- 参考方法：飞书《AI 视频全流程 · 第二章：场景参考图设计实战手册》

## 背景与意图

《第二章》的核心是**不要让视频模型猜空间**：先有母图，再裂变每个机位的平视广角图，用可数物件清单核对一致性，最后让生视频提示词按镜点名参考图。

短剧管线原来把场景图堆到最后批量生成，每个场景只有一张定场图；切到反打、房间另一端、主墙或门外时，H3 只能靠文字猜。更根本的问题是 `art → staging → storyboard → 机位视图` 存在依赖环；合并前 `characters` 与设计阶段之间还有 outfit 补包回环。拆成多个阶段，无论怎么排序都会缺输入或反复发回。

本设计做三件事：

1. **叙事前置**：故事、剧本、叙事切分在前；`proposal` 锁定风格与 provider。
2. **设计与分镜合流**：把 `characters`、`art`、`staging`、`storyboard` 和机位视图合并为一个 `visual_design` 阶段，并**以视觉分镜为主**：先写分镜，由分镜列出需要哪些人物、outfit、场景和视图；已有且已批准的直接复用，缺什么补什么；生成真实图后再回做落地与 blocking。阶段内不设固定子阶段，只有最终一致性门。
3. **双位置图绑定**：每一切同时绑锚图（全局空间锚）与该切机位图；原生 Singularity 图加第二条位置图链，RefMod 路线用两个 location Mod。

## 目标

1. 稳定 ID（`Cxx`/`Sxx`）在 adaptation 的 outline 中分配，后续阶段只消费、不重新编号。
2. `drama_script` 产出**叙事切分** `short_drama_shot_outline`：按场次和节拍分组，写清每段发生什么、谁在场、大约多久；不带机位、焦段、视图。
3. `proposal` 在设计与生成之前锁定制片处理、人物/场景视觉风格、provider/model、音乐、旁白、runtime、画幅与预算。
4. 新增 `visual_design` 阶段，**以视觉分镜为主**：
   - 先写视觉分镜（切、机位、景别、动作、台词、`locationViewId`、`character_outfits`）；
   - 由分镜列出需要的人物、outfit、场景和视图，形成需求清单与缺口报告；
   - 已有且已批准的资产直接复用；缺的人物圣经/参考图、场景美术/锚图、机位视图按需生成；
   - 锚图生成后读图做图像落地，回改分镜的 blocking/站位；再生成分镜点名的视图；
   - 阶段内不设固定子阶段门，只有最终一致性门和逐张图片的对话式批准。
5. 每一切绑定锚图 + 机位视图；两者相同时，原生图把锚图同时绑到两个位置槽（第二个槽是同一张图），RefMod 只链一个 location Mod。
6. H3 评审新增 `scene_view_binding`，版本从 `1.2` 升到 `1.3`。
7. 校验器、Dashboard 与测试覆盖叙事切分、视图注册、派生链、物件子集和逐切双图绑定。

## 非目标

- 不做世界级母图（一座建筑裂变多个子空间）；本轮以场景锚图为母图。
- 不把 H3 改成多镜头生成；仍是一切一个 MP4，`shot_policy="single_shot"`。
- 不做图像语义的代码判断；视图角色、机位相符、物件一致由语言模型评审并留 evidence。
- 不为叙事道具生成场景图；本轮只处理 location 锚图与机位视图。
- 不新增图像 provider；连接视图的双图顺序验证只给现有 edit provider 增加钩子。
- 不自动迁移旧项目的阶段与 checkpoint。

## 反目标

- 视图不能引入锚图、已批准美术圣经和 staging 物件清单之外的墙、门、窗、家具或人物；连接视图可以引入第二张已批准锚图所属空间的物件。
- 不能为未被任何切引用的视图生成。
- 不能在图像编辑或双图顺序能力不可用时静默降级为文生图或单图。
- 不能把机位视图当“美术参考”绕开批准门；未批准的视图不能进入 H3。
- 不能改写清单数量来“凑一致”。
- `visual_design` 不能吞掉叙事切分里的节拍；每一段叙事都必须落到至少一个切。

## 约束

- H3 节点支持 `ref_image_0/1`；安装的 Singularity V2 图只有一条位置图链（节点 214 → 226 → `ref_image_0`）。本设计在项目副本中注入第二条链；源图缺 `ref_image_1` 槽时阻塞。
- RefMods 不能与原生图参考共存；每镜最多 8 个映射的 RefMod 资产。
- H3 单次生成 ≤ 15 秒，prompt ≤ 7000 字符；默认英文；台词在 `<d>` 内保留原文。
- `skills/short-drama/upstream/**` 是 vendored 目录，不修改。
- outline 已把角色 ID 约束为 `^C[0-9]{2}$`、场景 ID 为 `^S[0-9]{2}$`；本设计依赖这两个稳定身份。
- 语义判断由 agent 完成；Python/Node 只做结构门、哈希门和评审报告约束。

## 方案取舍

### 叙事切分放在哪

| 方案 | 内容 | 取舍 |
| --- | --- | --- |
| A 不保留 | 剧本直接进设计阶段，分镜只在设计阶段产生 | 阶段少，但故事结构没有独立的早期产物，剧情评审要等设计 |
| **B `drama_script` 产出叙事切分（选定）** | 场次 + 节拍分组 + 段意 + 大致时长 + 在场角色/道具；不带机位 | 剧情先行、可单独评审；设计阶段负责把它变成视觉分镜 |
| C 叙事切分放进 adaptation | 大纲阶段就切到镜头粒度 | 太早，剧本还没写，节拍容易空 |

选定 **B**。

### 视觉阶段怎么合并

| 方案 | 内容 | 取舍 |
| --- | --- | --- |
| A 保持 characters → art → staging → storyboard | 四阶段顺序执行 | 依赖形成环：视图需要分镜，分镜需要落地，落地需要锚图，人物补包还要回 characters |
| B 多阶段加发回 | 用 send-back 补缺 | 能跑，但 checkpoint 反复重开，批准状态和产物来源纠缠 |
| **C 全部合并为 `visual_design`（选定）** | 一个阶段内按分镜需求迭代：人物/场景/落地/分镜/视图互相补缺 | 所有设计回环变成阶段内迭代，阶段之间单向；代价是阶段很大、内部轮次多 |

选定 **C**。

### 设计阶段内部怎么组织

| 方案 | 内容 | 取舍 |
| --- | --- | --- |
| A 固定子阶段 | 人物 → 人物图 → 场景 → 锚图 → 落地 → 分镜 → 视图，每步一个门 | 顺序清楚，但分镜最后才知道要什么，容易预生成用不上的资产 |
| **B 分镜为主、缺什么补什么（选定）** | 先写分镜；分镜列出人物/outfit/场景/视图需求；对比现有批准资产，只补缺口；锚图出来后回做落地并修分镜 | 零预生成、资产跟着戏走；代价是分镜第一稿先于图片，落地后可能要回改 |
| C 全量预生成 | 先按大纲把所有人物和场景资产做完，再写分镜 | 最省分镜等待，但废图多、成本高 |

选定 **B**。阶段内不设固定子阶段，只有一个需求/缺口清单和最终一致性门。

| 方案 | 内容 | 取舍 |
| --- | --- | --- |
| A 全部堆在最后批量生成 | 所有场景图一次生成 | 单场返工牵连整批，设计阶段看不到图 |
| **B 锚图在设计阶段逐场生成，视图在分镜后逐张生成（选定）** | 锚图先定稿，视图按分镜实际切派生 | 每张图可独立返工；视觉分镜和场景设计在同一阶段互相校正 |
| C 固定视图包一次性生成 | 每场固定 5 张机位图 | 会生成用不上的视图，分镜需要新机位时仍要补 |

选定 **B**。

### 每切绑定几张位置图

选定**双图**：

- 原生路线：锚图进 `ref_image_0`，机位图进 `ref_image_1`；
- RefMod 路线：锚图 Mod + 机位图 Mod，标签顺序锚图、机位图、角色；
- 机位图就是锚图时，锚图同时绑到 `ref_image_0` 与 `ref_image_1`；第二个槽是同一张图。

## 设计

### 1. 新阶段顺序与产物流

```text
idea → adaptation → drama_script → proposal → visual_design → assets → drama_edit → drama_compose
```

| 阶段 | 主要产物 |
| --- | --- |
| `idea` | `brief` |
| `adaptation` | `short_drama_outline`（含稳定 `Cxx`/`Sxx`） |
| `drama_script` | `short_drama_script` + **`short_drama_shot_outline`（叙事切分）** |
| `proposal` | `proposal_packet`（人物/场景风格、provider/model、音乐、旁白、runtime、画幅、预算）、`decision_log` |
| `visual_design` | `short_drama_characters`、`short_drama_art`、`short_drama_reference_assets`（人物行 + 场景锚图/视图行）、`short_drama_staging`、`short_drama_storyboard`、`decision_log` |
| `assets` | `asset_manifest`（每切一个 H3 MP4） |
| `drama_edit` | `short_drama_edit_decisions`、更新后的 `asset_manifest` |
| `drama_compose` | `short_drama_render_report`、`final_review` |

删除的独立阶段：`characters`、`reference_assets`、`staging`、`storyboard`。它们的内容全部由 `visual_design` 承担；产物名与 schema 保留，dashboard、校验器与下游继续按产物读取。

### 2. 阶段依赖与环检查

阶段级依赖是单向链，没有环：

```text
idea → adaptation → drama_script → proposal → visual_design → assets → drama_edit → drama_compose
```

- `drama_script` 只依赖 brief + outline；不依赖人物或美术产物。
- `proposal` 只依赖 outline + script + shot_outline；它产出人物/场景两种风格、provider 与人物参考策略。
- `visual_design` 只依赖 outline + script + shot_outline + proposal；它产出全部设计与分镜产物。
- `assets` 只依赖 proposal + `visual_design` 的产物。

`visual_design` 内部是一个**以分镜为主的需求循环**，不是固定子阶段：

```text
视觉分镜第一稿 → 需求/缺口清单 → 补人物与场景资产 → 锚图落地 → 回改分镜 blocking/切 → 补机位视图 → 一致性收口
```

- 分镜是第一产物；人物、场景、视图都是为满足分镜需求而生成的支持资产。
- 需求清单来自分镜本身：`cut.characters` + `cut.outfit_context`、`segment.sceneId`、`cut.locationViewId`。
- 已有且已批准的资产直接复用；缺口只补缺的部分，不预生成未被分镜引用的资产。
- 锚图生成后必须读图做落地；落地结果可能回改分镜的 blocking、站位或切——这是同一阶段内的修订循环。
- 视图只读最终分镜的机位需求与锚图，不回写分镜文本。

内部允许四种人工迭代，都不跨阶段 checkpoint：

1. 某切需要未批准的 outfit/variant → 补人物 outfit 包，批准后继续。
2. 视图暴露空间问题 → 改切或改视图。
3. blocking 与锚图冲突 → 改 blocking 或改切。
4. 分镜改动后，之前生成但不再被引用的资产保留历史、不删除；缺口清单重算，未引用资产不进入 H3。

阶段 DAG 不变；这些只是同一阶段内的修订循环。

### 3. 稳定 ID 与叙事切分

#### 3.1 稳定 ID

- `adaptation` 已在 outline 中分配 `Cxx` / `Sxx`；`drama_script`、`proposal`、`visual_design`、`assets` 一律消费，不重新编号。
- `visual_design` 的人物与场景生成步骤不再生成角色 ID 或场景 ID；一律消费 outline 的稳定 ID。

#### 3.2 `short_drama_shot_outline`（叙事切分）

```json
{
  "version": "1.0",
  "episodes": [
    {
      "ep": 1,
      "segments": [
        {
          "id": "E01-NS01",
          "sceneId": "S01",
          "beatRange": ["B01", "B04"],
          "characters": ["C01", "C02"],
          "props": ["P01"],
          "summary": "陈屿要求停机，林岚以配额反驳。",
          "approxSeconds": 12,
          "dialogueRefs": [1, 2]
        }
      ]
    }
  ],
  "metadata": {}
}
```

- 每段只写叙事：场次、节拍范围、在场角色/道具、段意、大致时长、对白引用。
- 不写机位、焦段、景别、视图、运镜。
- 每集覆盖该集全部大纲节拍（`Bxx`），且每个节拍恰好一次；`approxSeconds` 之和与目标集长的偏差在 review 说明。
- `visual_design` 必须为每段叙事至少产出一个切；不得丢失节拍。

### 4. `proposal`（设计与生成之前）

- 输入：brief、outline、script、shot_outline。
- 产出：制片处理、**人物参考视觉风格**、**场景参考视觉风格**、图像/视频/TTS/音乐 provider 与 model、音乐计划、旁白计划、runtime 与 authoring mode、画幅、预算、`character_reference_strategy`（`identity_refmod` / `text_only`）与选中的角色 ID。
- 风格决定写入 `decision_log`：
  - `category: "style_selection"`, `subject: "Character reference visual style"`
  - `category: "style_selection"`, `subject: "Scene reference visual style"`
- `visual_design` 只能承接这两个已批准风格；变更需重开 proposal，并作废受影响的图片批准。
- proposal 不再依赖 characters/art 产物；人物数量、场景数量与镜头规模从 outline/script/shot_outline 估算。

### 5. `visual_design`（核心合并阶段）

**输入**：outline、script、shot_outline、`proposal_packet`、`decision_log`。
**输出**：`short_drama_characters`、`short_drama_art`、`short_drama_reference_assets`、`short_drama_staging`、`short_drama_storyboard`、`decision_log`。
**工具**：`image_selector`。
**技能**：`pipelines/short-drama/visual-design-director.md` 按需求循环调用现有的 `characters-director.md`、`art-director.md`、`staging-director.md`、`storyboard-director.md` 作为阶段说明；四个文件保留，但不再是独立阶段。

#### 5.1 分镜为主的需求循环

1. **写视觉分镜第一稿**：从 outline/script/shot_outline/proposal 写切、景别、`sizeDetail`、镜头、`cameraPosition`、`composition`、`eyeline`、`focus`、`stability`、`cameraTrigger`、`ambientMotion`、对白、声音与音乐；为每切记录 `outfit_context`（服装/状态意图，先不绑定 outfit ID）；声明 `locationViews` 与每切 `locationViewId`。第一稿的 blocking 用剧本/大纲/美术描述写，不依赖已生成图片。
2. **生成需求/缺口清单**：从分镜收集需求集——人物（`cut.characters`）、outfit（`cut.outfit_context`）、场景（`segment.sceneId`）、视图（`cut.locationViewId`）。对比当前已批准资产，列出“可复用”和“缺失”。保存 `artifacts/visual_design_demand.json`，供 review 与 dashboard 读取。
3. **只补缺口**：
   - 缺人物圣经/outfit 定义 → 写人物圣经与 outfit；
   - 缺人物参考 pack → 按 proposal 的策略生成锚点与 pack；
   - 缺场景 art 条目 → 写场景美术圣经（locations/lighting states）；
   - 缺场景锚图 → 生成该场锚图；
   - 已有且已批准的资产直接复用，不重新生成。
4. **锚图落地**：每张锚图批准后读图，记录 `locations[].items`、角色开场位置、群演、`ambientBaseline`、`soundBaseline`、`lightingDetail`；用落地结果回改分镜的 blocking、站位和必要时的切。
5. **补机位视图**：按最终分镜的 `locationViews` 需求，从锚图派生缺失视图；已有视图复用。
6. **一致性收口**：叙事切分全覆盖、每个切视图存在、blocking 与锚图一致、物件清单子集、五个校验器通过；写入五份产物并请求阶段批准。

补缺口的先后按依赖走（人物圣经 → 人物 pack；场景 art → 锚图 → 落地 → 视图），但这是执行顺序，不是子阶段门：同一阶段内可以随时回到任一步。

outfit 的绑定是两段式：分镜第一稿只写 `outfit_context`；人物 outfit 定义与 pack 批准后，回填每切的 `character_outfits`。阶段完成前，所有 wardrobe-enabled 的切都必须有已批准的 outfit 绑定。

#### 5.2 批准方式

- 阶段内**不设固定子阶段门**，manifest 的 `visual_design` 只有 `human_approval_default: true` 的最终门。
- 每张生成的人物图、锚图、视图仍然要人看过才能标记 `approved`；批准在对话里完成，记录在对应行的 `approved`、`is_sample` 与 checkpoint `metadata` 中，不作为独立子阶段。
- 阶段完成前必须：五份产物 schema 合法、校验器通过、缺口清单无未解决项、所有被分镜引用的资产都已批准。
- 被分镜弃用的旧资产保留历史，不删除、不进入 H3；缺口清单以最终分镜为准重算。

#### 5.3 场景设计细节

- 锚图 = 文档的“对角广角平视定场图”：人眼平视、约 24mm、收左/前/右三面墙与顶地，无人。
- 锚图只收三面墙；第四面墙、顶棚细节和门外空间的权威来源是：已批准锚图 + 已批准 art 描述/anchors/lighting states + staging 物件清单；连接视图可加第二张已批准锚图。
- 派生提示词可以描述锚图看不到的第四面墙，但只能用上述来源里的空间事实；`source_prompt` 必须引用 art scene、staging scene 与（连接视图的）第二锚图。

### 6. 数据结构

#### 6.1 `storyboard.locationViews`（顶层数组）

```json
{
  "view_id": "S01-V2",
  "scene_id": "S01",
  "role": "reverse_180",
  "source": "derived",
  "derived_from": "S01-V1",
  "camera_position": "位于房间西北角，俯角平视，面向东南长墙",
  "composition": "对角线构图，收左侧储物短墙、正前方模块墙与右侧大屏",
  "facing": "东南",
  "lighting_state": "主光/日间冷白",
  "visible_elements": ["浅灰白模块墙", "嵌入式资料柜", "三联大屏"],
  "purpose": "镜头 2、4 的反打机位"
}
```

- `view_id`：`^S\d{2}-V\d+$`；锚图固定 `V1`。
- `source`：`reference_assets`（锚图）或 `derived`。
- `derived_from`：派生视图必填，指向同场锚图 `V1`。
- `facing`：同一 role 不同朝向分开建视图。
- `lighting_state`：可选；只有切显式覆盖场景光照且与锚图不同时填写。
- `visible_elements`：只写该机位能看到的墙、门、屏、柜。

#### 6.2 `cut.locationViewId` 与 `segment.narrativeSegmentId`

- `cut.locationViewId`（string）：该切使用的位置视图 ID；新分镜必填。
- `cut.outfit_context`（string）：第一稿的服装/状态意图，用来驱动 outfit 需求；人物 outfit 定义后回填 `cut.character_outfits`（`character_id`/`outfit_id`/`variant_id`/`version`）。
- `segment.narrativeSegmentId`（string）：该视觉 segment 对应的叙事切分 ID；每个叙事段至少被一个 segment 覆盖。

#### 6.3 参考清单（`short_drama_reference_assets`）

`scene_images` 从“每场一行”变成“每场锚图一行 + 每张派生视图一行”。锚图行（`Sxx-V1`）携带 `anchor_inventory`；派生视图行只携带 `visible_inventory`，校验时读同场锚图行的 `anchor_inventory` 作全集。

```json
{
  "scene_id": "S01",
  "view_id": "S01-V2",
  "role": "reverse_180",
  "derived_from": {
    "view_id": "S01-V1",
    "path": "assets/images/scenes/S01/v1/location.png",
    "sha256": "…"
  },
  "secondary_inputs": [],
  "source_prompt": "…",
  "source_prompt_sha256": "…",
  "source_tool": "image_selector",
  "provider": "…",
  "model": "…",
  "generation_mode": "edit",
  "edit_depth": 1,
  "visible_inventory": [
    {"name": "黑色工学转椅", "count": 6},
    {"name": "黑色平板", "count": 2}
  ],
  "path": "assets/images/scenes/S01/views/S01-V2/v1/reverse_180.png",
  "sha256": "…",
  "status": "approved",
  "approved": true,
  "is_sample": false
}
```

**清单语义**：

- `anchor_inventory` 以 `staging.locations[].items` 的具名物件为来源，语言模型补可数数量；不可数物件 `count: null`。
- `visible_inventory` 是该视图画面里实际可见的物件，是 `anchor_inventory` 的子集：名称必须存在；有数量的物件，视图数量不得超过锚图数量。
- 不要求每张视图都显示全部物件。
- `connection` 视图的 `secondary_inputs` 指向第二张已批准锚图；主场按主场锚图校验，第二空间按第二锚图校验，不合并。

### 7. 双位置图的实现

#### 7.1 原生 Singularity V2 图

- 在项目副本中注入第二条位置图链：新 `LoadImage` → 新 `ImageScaleToTotalPixels` → 节点 11 的 `ref_images.ref_image_1`。
- 若节点 11 没有 `ref_images.ref_image_1` 输入槽，阻塞并报告。
- `prepare-singularity-workflow.mjs`：
  - 去掉“只能有一个位置图输入”的断言，改为验证两条链各自唯一消费；
  - 新增绑定 `reference_images.location` → 第一链 `LoadImage`，`reference_images.location_view` → 第二链 `LoadImage`；
  - `project_refmod` 副本仍删除原生位置图链。
- `comfyui_video` 的 Singularity 输入契约增加第二个位置图键；原生图固定有两个位置槽。单图切把锚图同时绑到两个槽；双图切分别绑锚图与机位图。

#### 7.2 RefMod 路线

- `visual_design` 批准视图后，`assets` 抽取位置视图 RefMod（锚图 Mod 如未抽取也一并抽取）。
- `NarrativeAssets` 为每个 `(scene_id, view_id)` 建 location 资产；每镜按“锚图、视图、角色”的顺序 `link_assets`，`refmods_for_shot(..., preserve_link_order=True)` 返回标签。
- 标签顺序固定为锚图 `<Picture 1>`、视图 `<Picture 2>`，角色包从 `<Picture 3>` 起。
- 单图切只链接锚图或视图，不重复链接；不超过 8 个映射资产。

### 8. `assets`（逐切双图绑定）

1. 解析每切 `locationViewId` 与锚图；要求视图 `approved=true`、路径存在、SHA-256 匹配。
2. 原生：视图不是锚图时绑 `reference_images.location`（锚图）+ `reference_images.location_view`（视图）；视图就是锚图时，锚图同时绑到这两个键，提示词只点名一个位置角色。
3. RefMod：锚图 Mod + 视图 Mod；视图就是锚图时只链一个。
4. 派生单镜提示词：
   - 写明两张参考的角色：`The establishing view is <Picture 1>`、`the shot's camera view is <Picture 2> (the approved reverse 180-degree view)`；单图时只写一个位置角色，并说明第二槽是同一张锚图；
   - 只描述这些视图里可见的墙、门、物件；
   - 保留 `ambientMotion`、`cameraTrigger`、`sizeDetail`、光照与 `overall_soundscape` 规则。
5. 提交前依次运行 `shot-outline`、`storyboard`、`reference-assets` 校验；再用 `scene_view_binding` 证据构建 `h3_prompt_review`。
6. `reference_labels` 必须与实际绑定顺序一致，并绑定两张位置参考的路径/SHA。

### 9. 校验门

#### 9.1 新增 `shot-outline` 子命令

- 每集叙事段按顺序、ID 唯一；
- `beatRange` 覆盖该集全部大纲节拍（`Bxx`）且不重叠；
- `characters`/`props`/`sceneId` 存在于 outline/script；
- `approxSeconds` 为正；
- `visual_design` 的 storyboard 覆盖每个叙事段（`narrativeSegmentId` 至少出现一次），无孤立叙事段。

#### 9.2 `reference-assets` 扩展

- 每场恰好一行已批准锚图（`view_id=Sxx-V1`, `role=establishing`），哈希匹配。
- 每张派生视图：`approved=true`、路径/哈希匹配、`derived_from` 指向当前锚图、`edit_depth=1`、`generation_mode=edit`。
- `visible_inventory` 名称都在 `anchor_inventory`；有数量的物件 `visible.count ≤ anchor.count`。
- 没有未被任何切引用的视图（传入 storyboard 时检查）。
- `connection` 的 `secondary_inputs` 指向已批准锚图，数量 ≤ 1，清单按第二锚图单独校验。
- 锚图字节变化、视图缺失或过期均 fail。
- 人物行继续沿现有角色 pack/style/provenance 校验。

#### 9.3 `storyboard` 扩展

- 若没有视图字段：输出 `legacy: implicit anchor` warning，放行。
- 若出现视图字段：
  - `locationViews` 数组、`view_id` 唯一且命名合法；每场有锚图条目或隐含锚图。
  - 每切有 `locationViewId` 且引用已注册视图。
  - 每个注册视图至少被一个切引用；孤立视图 fail。
  - `source=derived` 必须有 `derived_from` 指向同场 `V1`。
  - `role` 在枚举内；`visible_elements`、`facing` 非空。
  - 切光照与锚图不同时，必须有对应 `lighting_state` 视图。
  - `segment.narrativeSegmentId` 必须存在且覆盖所有叙事段。
- 语义角色与机位是否相符留给 review。

#### 9.4 H3 评审

- `REQUIRED_CHECKS` 增加 `scene_view_binding`；`REVIEW_VERSION` 1.3。
- 检查：prompt 写明锚图与机位图角色、标签按顺序指向两张已批准参考、只描述这些视图可见的元素、与切的空间事实一致。
- 其他管线不适用时填 `not_applicable` 并写明原因。
- 同步更新 `schemas/tools/h3_prompt_review.schema.json` 与 `asset_manifest.schema.json` 的版本枚举。

### 10. 旧项目与迁移

- 阶段顺序变化是破坏性的：旧项目的 `characters`、`art`、`staging`、`storyboard`、`reference_assets` checkpoint 不再对应 manifest 中的阶段，不能在 `assets` 前直接续跑。
- 选择：
  - 在旧版本完成在制项目；或
  - 从 `drama_script` / `proposal` 起按新流程重跑；已有的人物图、场景图、分镜可作为“用户提供”的输入重新批准，不做自动迁移。
- 旧 storyboard 没有视图字段时，`visual_design` 的分镜处理按 `legacy: implicit anchor` 处理；旧项目如果已经在旧阶段完成，不保证新版能继续。
- H3 评审版本升级会让旧报告失效，需要在提交前重建。

### 11. Dashboard

- `visual_design` 检查点同时绑定五个产物；Backlot 继续按产物渲染人物/美术/staging/storyboard 报告。
- 分镜镜头卡：显示 `locationViewId` 与 `role`；缺失警告。
- 场景视图区块：按场显示锚图 + 视图缩略图、角色、`anchor_inventory` 与 `visible_inventory` 子集对比、批准状态。
- 叙事切分区块：显示 `short_drama_shot_outline` 的段意、节拍范围与覆盖状态。
- 人物区块：显示角色圣经、outfit 状态与参考 pack 批准状态。
- 旧数据或缺失字段照常渲染，不抛错；375px 无横向溢出。

### 12. 文件清单

| 文件 | 改动 |
| --- | --- |
| `pipeline_defs/short-drama.yaml` | 阶段重排；删除 `characters`/`reference_assets`/`staging`/`storyboard` 阶段；新增 `visual_design`（只保留最终门，不设子阶段）；`drama_script` 产出 `shot_outline`；`proposal`/`assets` 的依赖与门 |
| `skills/pipelines/short-drama/executive-producer.md` | 新阶段顺序、`visual_design` 内部顺序、内部迭代、旧项目迁移说明 |
| `skills/pipelines/short-drama/drama-script-director.md` | 叙事切分产物、节拍覆盖与时长规则 |
| `skills/pipelines/short-drama/proposal-director.md` | 前移到设计之前；设置两种视觉风格、provider 与人物参考策略；输入改为 outline/script/shot_outline |
| `skills/pipelines/short-drama/visual-design-director.md` | 新建：分镜为主的需求循环、需求/缺口清单、按需补人物/场景/视图、落地回改分镜、最终一致性门 |
| `skills/pipelines/short-drama/characters-director.md` | 改为 `visual_design` 内部人物阶段说明；消费稳定 ID、全部人物图、outfit 定义与补包 |
| `skills/pipelines/short-drama/art-director.md` | 改为 `visual_design` 内部场景阶段说明；锚图逐场批准与参考清单写入 |
| `skills/pipelines/short-drama/staging-director.md` | 改为 `visual_design` 内部图像落地说明；不再独立或向 storyboard 交接 |
| `skills/pipelines/short-drama/storyboard-director.md` | 改为 `visual_design` 内部分镜说明；叙事覆盖、`locationViewId`、outfit 绑定、blocking 使用落地数据 |
| `skills/pipelines/short-drama/assets-director.md` | 逐切双图绑定、提示词角色、提交前校验 |
| `skills/pipelines/short-drama/reference-assets-director.md` | 删除或仅保留“参考清单与目录注册”参考说明 |
| `skills/creative/minimax-h3-prompt-authoring.md` | 双图角色与视野隔离句式；视图角色英文写法 |
| `skills/creative/minimax-h3-prompt-review.md` | `scene_view_binding` 评审项、证据与反例 |
| `lib/h3_prompt_review.py` | 新增检查键，版本 1.3 |
| `skills/pipelines/short-drama/scripts/prepare-singularity-workflow.mjs` | 第二位置图链注入/验证与双图绑定，移除单图断言 |
| `tools/video/comfyui_video.py` | Singularity 双位置图输入与绑定；原生 1/2 张图契约 |
| `tools/graphics/image_selector.py` + 选定 provider | 连接视图的有序双图调用与 `supports_ordered_image_inputs` 钩子 |
| `schemas/artifacts/short_drama_shot_outline.schema.json` | 新建：叙事切分 |
| `schemas/artifacts/short_drama_storyboard.schema.json` | 顶层 `locationViews`、`cut.locationViewId`、`cut.outfit_context`、`segment.narrativeSegmentId` |
| `schemas/artifacts/short_drama_reference_assets.schema.json` | 场景行增加 `view_id`/`role`/`derived_from`/`secondary_inputs`/`edit_depth`/清单；允许多行/场 |
| `schemas/tools/h3_prompt_review.schema.json` | 版本 const 与检查键 |
| `schemas/artifacts/asset_manifest.schema.json` | 版本枚举加入 `1.3` |
| `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs` | 新增 `shot-outline`；扩展 `reference-assets`/`storyboard`；`visual_design`/`assets` 前复检 |
| `dashboard/src/board/ShortDramaReports.tsx` | `visual_design` 报告、人物/叙事切分/机位视图与场景区块 |
| `dashboard/tests/short-drama-reports.spec.ts` | 新报告、缺失警告、窄屏 |
| `dashboard/demo/short-drama-demo/**` | 可选：含叙事切分与视图的演示数据 |
| `tests/contracts/test_h3_prompt_review_gate.py` | 新检查键与版本 |
| `tests/contracts/test_singularity_workflow_prepare.*` | 双位置图链注入、单/双图绑定、缺槽阻塞 |
| `tests/contracts/test_short_drama_*.py` | 阶段顺序、叙事切分、参考清单 schema、visual_design 门 |
| 校验器测试 | `shot-outline`、`reference-assets`、`storyboard` 正反用例 |

### 13. 测试与验收

- `pytest tests/contracts/test_h3_prompt_review_gate.py`：缺 `scene_view_binding` 被拒；版本 1.2 被拒。
- 叙事切分：
  - 节拍遗漏/重叠 → fail；
  - 未知角色/场景/道具 → fail；
  - visual_design 未覆盖某叙事段 → fail。
- 参考清单：
  - 每场缺锚图或两张锚图 → fail；
  - 视图缺少 `derived_from`/哈希不匹配/`edit_depth != 1` → fail；
  - `visible_inventory` 含锚图没有的物件或数量超限 → fail；
  - 视图未被任何切引用 → fail；
  - 旧 storyboard 无视图字段 → pass + warning。
- 需求/缺口：
  - 分镜引用的人物/outfit/场景/视图都能在缺口清单里找到归因；
  - 已批准且被引用的资产标记为复用，不触发生成；
  - 缺失资产只补缺的部分；
  - 分镜改动后缺口重算，未被引用的旧资产不进入 H3。
- 人物批准：
  - 人物圣经/outfit 未批准前不生成人物 pack；
  - 生成的锚点与 pack 逐张/逐包批准；
  - 缺 outfit 时在阶段内补包并保留其他已批准资产。
- 工作流：单链源图注入第二链成功；缺 `ref_image_1` 阻塞；视图等于锚图时两槽绑同一张锚图；RefMod 副本不保留原生位置图。
- 端到端 fixture：outline → script → 叙事切分 → proposal → visual_design（人物、锚图、staging、分镜、反打视图、联通视图）→ assets 双图绑定 → H3 评审通过。
- `cd dashboard && npx playwright test tests/short-drama-reports.spec.ts` 通过；`npm run build` 成功。
- 全量回归，确认 H3 评审版本升级未破坏其他管线。

### 14. 风险

- **阶段大爆炸**：一次重排所有阶段，旧项目不可平滑续跑；用 beta 管线说明与迁移文档兜住。
- **`visual_design` 过大**：一个阶段承担五个产物、人物/场景/分镜/视图多轮生成与批准；用需求/缺口清单约束范围，文件仍按 characters/art/staging/storyboard 拆分，避免单文件膨胀。
- **分镜第一稿先于图片**：分镜先写，锚图落地后可能要回改 blocking、站位或切；已经生成但被弃用的资产保留历史、不进入 H3，缺口按最终分镜重算。
- **多轮对话批准**：人物 pack、锚图、视图都要人看过；用一次需求/缺口清单展示总数与成本，减少重复沟通。
- **叙事切分与视觉分镜脱节**：`shot_outline` 可能写得太粗或太细；校验只做结构覆盖，质量由 review 判断。
- **proposal 前置**：风格/provider 在还没看到人物/场景设计时锁定；后续要改就必须重开 proposal 和受影响的图片批准。
- **双图语义混用**：模型可能把锚图和机位图混在一起；提示词必须明确角色，`scene_view_binding` 要核对。
- **工作流注入风险**：第二条 `LoadImage` 链的节点 ID、缩放节点与 `ref_image_1` 消费关系必须精确；失败时阻塞。
- **图像编辑能力**：单图视图用普通 edit；连接视图依赖 provider 的有序双图钩子，没有就阻塞。
- **派生漂移**：用样本门、逐张批准和清单子集规则兜住。
- **清单形状**：staging 物件是具名对象而非天然数量；语言模型补数量可能错，批次计划门要展示清单。
- **光照变体**：显式覆盖场景光照的切会多一张视图，成本上升。
- **共享参考清单**：人物与场景两部分都写 `short_drama_reference_assets`；必须加载当前清单、只增改自己负责的行，保留对方已批准行。
- **全局评审门回归**：`REQUIRED_CHECKS` 变更影响所有 H3 管线；版本升级让旧报告失效。
- **vendored 校验器**：上游可能忽略或丢弃扩展字段；构建时验证往返不丢 `locationViews`/`narrativeSegmentId`。

## 留给构建者的决定

- 需求/缺口清单的字段、重算规则与 dashboard 展示。
- 逐张/逐包批准的对话节奏；生成失败的重试与版本号。
- 人物与场景补缺的执行先后（本设计按依赖走：人物圣经 → pack；场景 art → 锚图 → 落地 → 视图）。
- `shot_outline` 的字段拼写与是否单独成产物（本设计倾向单独产物）。
- 第二位置图链用注入还是要求源图重新导出；本设计倾向注入项目副本，并在源节点缺槽时阻塞。
- 给哪个现有 edit provider 补 `supports_ordered_image_inputs` 钩子，以及用哪条真实/录制请求验证顺序。
- Dashboard 中 `visual_design` 五产物与叙事切分的布局。
- 校验器子命令的输出结构与 `legacy` warning 的措辞。
- 旧项目迁移的落地方式（旧版本完成 vs 新流程重跑）。
