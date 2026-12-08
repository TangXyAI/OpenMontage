# 人物身份基准与透明人服装参考图实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为短剧角色增加“内衣身份基准 + 透明人服装锚点 + 共享正侧脸”的新参考图布局，避免反复编辑人物脸部，同时保留旧资产。

**Architecture:** 用显式 `shared_identity_ghost_v1` 布局区分新旧记录；新布局以可核验的来源有向无环图计算编辑深度，以身份级共享肖像和服装级三视图解析为既有五图顺序。生成请求、检查点、目录、RefMod、Dashboard 和文档分别验证同一组真实来源；不可用的双图通道明确阻断。

**Tech Stack:** Python、Node.js ESM、JSON Schema Draft 2020-12、React/TypeScript、现有内置 imagegen 与 OpenMontage 注册工具、pytest、Node test runner、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-07-character-identity-ghost-wardrobe-design.md`（用户于 2026-12-08 确认）。

## Global Constraints

- 女性身份基准穿内衣，男性身份基准只穿内裤；视觉身份、年龄和已确认设定保持一致。
- 透明人服装锚点只显示衣服和鞋，不显示脸、头、手、皮肤或可见模特；不能使用关键词或正则判断图片语义，需人工或模型审阅。
- 共享肖像为人物身份级，一份正脸、一份侧脸；每套服装有三个衣着视图，并以既有五视图角色和顺序供下游消费。
- 每项生成的唯一含脸输入是同一已批准身份基准；允许第二输入为无人的服装锚点，不能用人脸合成或反复编辑产生的带脸结果。
- 图像依赖图按所有输入的最长路径计算深度，上限2；不允许通过省略历史、伪造来源、改写版本或把已编辑图片称为原图重置深度。
- 不更换已选模型或服务，不自动重生成或覆盖历史资产，不对模型作像素级肤色承诺。
- 不用正则、关键词枚举或类似硬编码规则推断自然语言语义、条件、时序、范围或因果；图像内容使用人工或模型判断。
- 不读取、输出或提交凭据。所有持久项目图片和检查点均位于 `projects/<project-id>/`。
- 仅运行与改动相关的测试。Git 提交说明中文，Conventional Commit 类型前缀保留。

## Review Focus

1. 新布局输入的基准是未知来源或已有编辑的文件：不得把深度重置为0；任务1的 `rejects_unproven_or_edited_origin` 覆盖。
2. 路径未变但图片字节被替换：所有新布局请求、登记及使用前均应阻断；任务2的 `rejects_changed_reference_bytes` 与任务3的 `test_shared_pack_rejects_changed_image` 覆盖。
3. 多输入中第二张意外为带脸参考或输入顺序被调换：不发送调用；任务2的 `rejects_extra_face_or_swapped_inputs` 覆盖，图片是否有人脸由人工/模型审阅而非代码猜测。
4. 透明人锚点含皮肤或脸、但哈希合法：仍不得当作已批准服装；任务2的 `rejects_unreviewed_ghost_anchor` 覆盖已记录的图像语义审阅状态，样片视觉审查负责实际内容。
5. 原项目已有批准的旧布局及其他人物：读取、目录和看板行为不变；任务1的 `accepts_legacy_wardrobe_without_migration`、任务3的 `test_legacy_pack_registration_unchanged` 和任务4的旧卡片回归覆盖。

## 数据契约

新角色参考记录声明 `reference_layout: "shared_identity_ghost_v1"`；该字段缺失时严格走现有旧布局，不推断迁移。

```text
character_reference.shared_portraits: {portrait_front: ImageRecord, portrait_side: ImageRecord}
character_reference.generation_lineage: {nodes: [LineageNode, ...]}
LineageNode = {id, path, sha256, operation: "origin" | "edit", inputs: [{role, node_id}], origin_evidence?}
role = "edit_target" | "garment_reference"
variant.anchor_* = 透明人服装锚点的既有路径、哈希、提示词及来源字段
variant.views = 正面无头、侧面无头、带头背面三条 ImageRecord
ImageRecord = 既有 image provenance + lineage_node_id；新布局图片需独立审批状态
```

`origin` 必须无输入，且 `origin_evidence` 为 `{kind:"text_generation", source_tool, prompt_sha256}` 的原始生成记录，或 `{kind:"supplied_original", user_confirmed:true}` 的用户声明；已知编辑图或未知来源不得声明为原件。`edit` 必须有且只有一个 `edit_target`，最多一个已审阅不含人物的 `garment_reference`。对所有边和文件检验路径、哈希、角色与当前审阅状态；路径与节点都必须唯一，引用存在且无环。根深度0，编辑节点深度 `1 + max(所有输入深度)`，任何请求或已记录结果超过2则失败。对申报为外部原件的内容只能记录用户声明，不宣称可证明图像此前未被编辑。

共享肖像记录引用它们自身的身份基准来源，不设置伪造的 `source_anchor_sha256`。三个衣着视图明确引用身份基准和相应的透明人锚点，且 `source_anchor_sha256` 等于锚点真实字节哈希。共享与服装级别可复用同一物理肖像文件；一次交给 RefMod 的5张角色各不相同，顺序为正脸、侧脸、正面无头、侧面无头、完整背面。

---

### Task 1: 新旧资产契约和编辑来源图

**Files:**
- Create: `skills/pipelines/short-drama/scripts/shared-wardrobe.mjs`
- Create: `skills/pipelines/short-drama/scripts/shared-wardrobe.test.mjs`
- Modify: `schemas/artifacts/short_drama_reference_assets.schema.json`
- Modify: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs`
- Test: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`

**Interfaces:**
- `validateLineageGraph(nodes, requestedNodeId, options) -> {depth: number, nodesById: Map}`：校验节点、环、引用角色、哈希和最大深度；文件字节读取作为 `options.readBytes(path)` 注入以便测试。
- `checkProposedEditDepth(nodes, inputNodeIds, options) -> number`：在输出文件尚不存在时验证所有现有输入，并返回 `1 + max(input depths)`；超两层或来源不完整失败。
- `resolveSharedWardrobeViews(record, variant) -> ImageRecord[]`：仅解析五个角色、保持顺序并复用共享肖像，不修改原记录；批准与字节真实性由调用者验证。
- `sharedIdentityFixture()` 返回内存内 C01、两套服装、两肖像和对应来源节点；旧夹具继续使用现有 fixture。

- [ ] **Step 1: 写失败测试。** 在新测试文件建立 fixture，并覆盖以下断言：

```js
assert.deepEqual(resolveSharedWardrobeViews(c01, daily).map(v => v.role),
  ['portrait_front','portrait_side','full_body_front_headless','full_body_side_headless','full_body_back_headed']);
assert.equal(resolveSharedWardrobeViews(c01, daily)[0].path, resolveSharedWardrobeViews(c01, formal)[0].path);
assert.equal(validateLineageGraph(nodes, 'body-view', options).depth, 2);
assert.equal(checkProposedEditDepth(nodes, ['identity-base', 'garment'], options), 2);
assert.throws(() => validateLineageGraph(nodesWithThirdEdit, 'third-edit', options), /depth/i);
assert.throws(() => validateLineageGraph(cyclicNodes, 'cycle', options), /cycle/i);
assert.throws(() => validateLineageGraph(unprovenOrigin, 'origin', options), /origin/i);
```

  新旧 schema 测试分别命名 `accepts_legacy_wardrobe_without_migration`、`rejects_unproven_or_edited_origin`、`rejects_shared_layout_missing_portrait`，分别断言旧样例通过、未知或已编辑来源不能伪装为根、缺共享肖像的新图组无法批准。
- [ ] **Step 2:** 运行 `node --test skills/pipelines/short-drama/scripts/shared-wardrobe.test.mjs`，确认因模块/函数缺失而失败。
- [ ] **Step 3:** 在 `shared-wardrobe.mjs` 实现上述纯解析和来源图验证；增加有明确判别字段的新 schema 分支；在现有 validator 仅对新布局调用新函数。源文件 `sha256` 实际字节、权限和项目路径沿用现有 `requireFile` 约束。
- [ ] **Step 4:** 运行新测试及 `node --test --test-name-pattern='wardrobe' skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`，二者通过。
- [ ] **Step 5:** 提交：`git add schemas/artifacts/short_drama_reference_assets.schema.json skills/pipelines/short-drama/scripts/shared-wardrobe.mjs skills/pipelines/short-drama/scripts/shared-wardrobe.test.mjs skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`；`git commit -m 'feat: 增加共享肖像参考资产契约'`。

### Task 2: 请求校验与内置图像工具交接

**Files:**
- Modify: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs`
- Modify: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`
- Modify: `tools/graphics/image_selector.py`
- Test: `tests/tools/test_image_selector_hooks.py`
- Modify: `skills/pipelines/short-drama/characters-director.md`
- Modify: `skills/pipelines/short-drama/reference-assets-director.md`

**Interfaces:**
- 扩展 `validateWardrobeGenerationRequest({projectRoot, profile, baseline, variant, checkpoint, item})`，对 `reference_layout` 缺失继续原分支；新布局的 `item.stage` 为 `identity`、`shared_portrait`、`anchor` 或 `view`。
- 新布局每个请求含有有序 `inputs`，元素 `{role, path, sha256, lineage_node_id}`；肖像/锚点仅含 `edit_target`，衣着视图顺序为 `edit_target`、`garment_reference`。`shared_portrait` 的角色为 `portrait_front` 或 `portrait_side`。
- 调用通道显式记录 `execution_tool`：`image_selector` 或用户指定的 `image_gen__imagegen`。后者是会话工具，不伪装成 Python 注册 provider；先校验并批准精确请求，再由具备该工具的会话执行，落盘后校验真实字节与输入。

- [ ] **Step 1: 写失败测试。** 复用 Task 1 fixture 和现有请求 fixture，以 `shared wardrobe request` 为每个测试名称前缀，新增 `rejects_changed_reference_bytes`、`rejects_extra_face_or_swapped_inputs`、`rejects_unreviewed_ghost_anchor`、`permits_exact_builtin_multi_image_request`。固定断言：

```js
await assert.rejects(validateWardrobeGenerationRequest(changedBytes), /hash/i);
await assert.rejects(validateWardrobeGenerationRequest(swappedInputs), /edit.target|order/i);
await assert.rejects(validateWardrobeGenerationRequest(unreviewedGarment), /review|approval/i);
assert.equal((await validateWardrobeGenerationRequest(exactApprovedBuiltin)).valid, true);
```

  添加 selector 测试 `test_shared_wardrobe_preserves_two_input_order` 和 `test_shared_wardrobe_blocks_single_input_provider`：目标图排在多图列表第一位、服装图第二位；不能支持双输入的 provider 返回不可用，不悄悄丢图或选择备用 provider。人工/模型确认锚点无人物的审阅证据缺失必须失败，测试不以关键词、正则判读图像内容。
- [ ] **Step 2:** 定向运行 `node --test --test-name-pattern='shared wardrobe request' skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs` 和 `python3 -m pytest tests/tools/test_image_selector_hooks.py -k shared_wardrobe -q`，确认失败。
- [ ] **Step 3:** 扩展请求计划、输入哈希、审批、角色、供应商、多图能力和输出路径验证；用 Task 1 的 `checkProposedEditDepth` 检查尚未生成的请求深度；输出落盘后用 `validateLineageGraph` 核验实际来源图。只为明确可支持有序双输入的 selector provider 传两图；内置工具由调用者执行并原样记录工具未披露的模型信息。
- [ ] **Step 4:** 更新两份 director，明确原始基准→共享肖像/透明人锚点→双参考服装视图的输入角色、两层上限、视觉审核与失败重试方式；不得把提示词当作像素锁定。
- [ ] **Step 5:** 重跑 Step 2 两条定向测试并确认通过；`git diff --check` 无错误。提交 `git commit -m 'feat: 校验共享身份双参考生成请求'`（先只暂存本任务文件）。

### Task 3: 目录登记与五图 RefMod 适配

**Files:**
- Create: `lib/shared_wardrobe.py`
- Modify: `lib/narrative_assets.py`
- Modify: `tests/lib/test_narrative_assets.py`
- Modify: `skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.mjs`
- Modify: `skills/pipelines/short-drama/assets-director.md`
- Test: `tests/contracts/test_narrative_refmod_workflow.py`

**Interfaces:**
- `resolve_shared_wardrobe_views(record: Mapping, variant: Mapping) -> list[dict]` 返回既有5种角色的有序真实图像记录；`NarrativeAssets.put_wardrobe_asset(character_id, outfit_id, variant, baseline, *, description, reference_record=None)` 通过可选关键字参数接收完整角色参考记录；旧调用和行为不变，新布局必须提供 `reference_record`。
- 新目录资产保留身份基准、透明人锚点、两张共享肖像和三张衣着视图的路径/哈希；`refmods_for_shot` 在返回前验证实际字节并保持既有排序。

- [ ] **Step 1: 写失败测试。** 在 `tests/lib/test_narrative_assets.py` 添加 `test_shared_pack_resolves_five_views_in_order`、`test_shared_pack_rejects_changed_image`、`test_legacy_pack_registration_unchanged`、`test_shared_stale_propagation_scopes_changes`：

```python
assert [view['role'] for view in resolve_shared_wardrobe_views(record, daily)] == [
    'portrait_front', 'portrait_side', 'full_body_front_headless',
    'full_body_side_headless', 'full_body_back_headed']
assert resolve_shared_wardrobe_views(record, daily)[0]['path'] == resolve_shared_wardrobe_views(record, formal)[0]['path']
with pytest.raises(ValueError, match='hash'):
    catalog.refmods_for_shot('s01-sh01')  # 已登记图片内容被替换
```

  在 `tests/contracts/test_narrative_refmod_workflow.py` 添加 `test_shared_wardrobe_refmod_contract`：同一个角色的两套服装正确复用两张共享肖像、三张衣着图各自不同；旧图组仍沿用原来源验证。
- [ ] **Step 2:** 运行 `python3 -m pytest tests/lib/test_narrative_assets.py -k 'shared_pack or legacy_pack_registration' -q`，确认失败。
- [ ] **Step 3:** 实现解析和目录校验，适配新布局镜头绑定；对缺图、来源不匹配或下游模型无法使用该组合明确失败；不得把人物肖像来源伪填为衣服锚点。更新 assets director 的实际引用顺序。
- [ ] **Step 4:** 运行 Step 2 的定向 pytest、`python3 -m pytest tests/contracts/test_narrative_refmod_workflow.py::test_shared_wardrobe_refmod_contract -q` 和 `node --test --test-name-pattern='shared wardrobe' skills/pipelines/short-drama/scripts/validate-short-drama-artifacts.test.mjs`，通过后提交 `git commit -m 'feat: 支持共享肖像参考资产登记'`（只暂存本任务文件）。

### Task 4: Dashboard 展示与过期状态

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/src/board/wardrobe-freshness.ts`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`
- Modify: `dashboard/tests/short-drama-design.spec.ts`（仅在现有布局测试需要时）

**Interfaces:**
- `wardrobeFreshness(character, reference, style) -> Promise<Record<string, boolean>>` 对旧记录返回值保持兼容；新布局增加共享肖像与衣着视图的来源状态，两个视图的 UI 显示引用同一项目路径。
- `WardrobeReferenceCards` 新布局展示身份基准、共享正侧脸、透明人服装锚点及每套三个衣着视图；显示待审、批准、过期和生产校验限制。

- [ ] **Step 1: 写失败测试。** 在现有 Playwright fixture 新增两套服装的新布局，断言共享人像只在人物级展示一次、切换服装时锚点和三张衣着视图更新、共用头像路径不变、未批准和过期分别展示；保留旧版角色卡回归。
- [ ] **Step 2:** 运行 `cd dashboard && npx playwright test tests/short-drama-reports.spec.ts --grep '共享身份与透明人服装'`，确认新测试失败。
- [ ] **Step 3:** 更新组件及 freshness：身份更改使所有新布局依赖过期，仅某服装变化只使该服装及其三个视图过期；严格基于记录哈希与审批，不自行判断图片像素或语义。
- [ ] **Step 4:** 重跑上述测试和 `cd dashboard && npm run build`，通过后提交 `git commit -m 'feat: 展示共享身份与服装参考图'`（只暂存本任务文件）。

### Task 5: 项目指引、验证与样片准备

**Files:**
- Modify: `skills/pipelines/short-drama/characters-director.md`
- Modify: `skills/pipelines/short-drama/reference-assets-director.md`
- Modify: `skills/pipelines/short-drama/assets-director.md`
- Modify: `schemas/artifacts/short_drama_reference_assets.schema.json`（仅如任务1的文案需补充）
- Create: `docs/character-identity-ghost-wardrobe.md`

**Interfaces:** 已批准的设计、Task 1–4 实现及现有项目角色/资产检查点；文档说明新旧布局、图像输入角色、双输入依赖图、视觉审批、内置图像工具调用与断点恢复。

- [ ] **Step 1:** 在指引中明确女性基准内衣、男性基准内裤，透明人服装锚点内容须由人或模型审阅；五图顺序和两张共享头像在不同服装间复用；不能自动替换现有批准图组。
- [ ] **Step 2:** 写操作示例：从批准的原始身份基准出发，生成两个共享肖像、一个透明人锚点和三个服装视图；明确记录两个输入的真实路径、哈希和来源角色，失败重做回到原输入。
- [ ] **Step 3:** 仅运行 Task 1–4 的定向测试、相关 Python 合约测试和 Dashboard 定向测试；检查 `git diff --check`，核对用户工作区 `projects/qiangwei-dieying/` 无隐式图片/审批变更。
- [ ] **Step 4:** 准备一个角色和服装的小样计划，明确图数、来源、用途和实际生成通道；只有用户在正常项目流程中确认该小样后才调用图像生成工具，检查无人物锚点、肤色与衣着，不把未审图声明为生产批准。
- [ ] **Step 5:** 保存验证结果和已知限制；提交 `git commit -m 'docs: 说明身份基准与服装参考流程'`（只暂存本任务文档）。

## 自查记录

- 规格覆盖：Task 1负责契约和图谱，Task 2负责生成和审阅输入，Task 3负责目录/下游，Task 4负责看板，Task 5负责指引和样片。
- 一致性：`reference_layout`、`shared_portraits`、`generation_lineage.nodes`、四个阶段名、输入角色与五图顺序在任务间一致；旧记录缺布局字段时不迁移。
- 样片是后续明确审批的生产动作，不属于在用户确认此计划前的实现或预先生成。
