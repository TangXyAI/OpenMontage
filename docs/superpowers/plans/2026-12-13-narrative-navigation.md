# Narrative Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用横向数字导航和紧凑聊天式对白审阅分集剧本与叙事切分。

**Architecture:** 在现有 `ScreenplayReport` 中按集、场、段组织展示，建立保守的正文范围匹配，复用现有质量检查、导出和选集 URL。报告使用现有阶段上下文取得切分和分镜，独立切分报告保留可访问入口但默认折叠，避免重复铺开。

**Tech Stack:** React 19、TypeScript、现有 CSS、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-12-narrative-outline-review-design.md`

## Global Constraints

- 场次和叙事段 Tab 只显示等宽数字，至少三位；标题在下方；选集 URL 与历史保留。
- 精确关联只用同集零基闭区间 `sceneIndex` / `flowRange`，不猜测旧版 `beatRange`；原始动作与对白不得丢失或重排。
- 对白纵向紧凑排列，头像与消息气泡垂直居中；段落与消息的可选信息无内容不占位。
- 不修改产物 schema；保留导出、场次信息、悬念、质量检查、台词复制；375px 不横向溢出。

## Review Focus

1. 同一 `sceneId` 在一集多场出现：必须按场次索引关联，不能按 ID 合并（任务 1 测试）。
2. 区间重叠、越界或倒序：标记异常并保留原文（任务 1 测试）。
3. 旧数据仅含 `beatRange`：显示切分但不能伪造正文对应（任务 1 测试）。
4. 有无分镜和未覆盖：状态分别为待分镜、已覆盖、未覆盖（任务 1 测试）。
5. 多集切换、长数字列表及窄屏：不溢出，链接历史可用，选择重置（任务 2 测试）。

---

### Task 1: 保守关联与导航显示

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/src/board/DramaWorkspace.tsx`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`

**Interfaces:**
- Consumes: `ScreenplayReport({value, project, context, quality})`、`context.short_drama_shot_outline`、`context.short_drama_storyboard`。
- Produces: 与现有报告入口兼容的集 → 场 → 段导航，场次、段落可用具名按钮操作，段正文基于 `sceneIndex` 和 `flowRange` 安全匹配。

- [ ] **Step 1: 写 Playwright 测试 `分级导航安全关联正文`**。建立两场共享 `sceneId` 的 fixture：第一场有 `[0,1]` 和 `[2,2]` 两段，第二场有独立段；断言 `001` 场、`002` 段切换后显示正确段意和对应正文，不显示其他场正文；切换上级重置下级到第一项。
- [ ] **Step 2: 写 `旧版和异常范围保留原文`**。分别构造仅 `beatRange`、重叠区间、倒序区间、越界区间和未覆盖正文；断言明确提示无法精确关联，并能通过场次或未关联正文入口读到所有原文。
- [ ] **Step 3: 写 `叙事分镜覆盖状态`**。分别测试无 storyboard、有匹配 `narrativeSegmentId`、有 storyboard 但无匹配 ID，断言待分镜、已覆盖、未覆盖。
- [ ] **Step 4: 运行失败测试**：在 `dashboard` 执行 `npx playwright test tests/short-drama-reports.spec.ts --grep "分级导航安全关联正文|旧版和异常范围保留原文|叙事分镜覆盖状态"`，确认因尚无新界面而失败。
- [ ] **Step 5: 实现导航和关联**。扩展 `ScreenplayReport` 并在需要时调整 `DramaWorkspace` 的报告呈现；按选中剧集重置场段，独立切分报告仍可打开；不隐藏未关联正文，不改变现有选集查询参数。
- [ ] **Step 6: 运行 Step 4 测试直至通过**；更新 `叙事切分区块显示段意、节拍与未覆盖警告` 和 375px 原有测试，使其先打开保留的完整切分入口再验证原有语义。

### Task 2: 紧凑对白、扩展位置与回归

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/src/board/drama-workspace.css`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`

**Interfaces:**
- Consumes: Task 1 选中段的有序 `flow` 和现有 `CopyText`。
- Produces: 具名数字按钮、可复制的聊天式对白、可选段落和消息元信息位置；没有内容时不创建空位置。

- [ ] **Step 1: 写 `多人对白紧凑显示并保留顺序`**：fixture 包含两人交替对白、表演提示、穿插动作及长文本；断言文字和角色顺序、提示、每句复制控件可见，头像与其气泡中心的垂直差不超过 1px。
- [ ] **Step 2: 写 `扩展区域按需显示且适应窄屏`**：无扩展内容时不出现空容器；有已有时长、状态和复制操作时可见；在 375px 和多场多段情况下页面无横向溢出、按钮支持键盘操作。
- [ ] **Step 3: 运行失败测试**：`npx playwright test tests/short-drama-reports.spec.ts --grep "多人对白紧凑显示并保留顺序|扩展区域按需显示且适应窄屏"`，确认缺少目标 UI 而失败。
- [ ] **Step 4: 实现对白与 CSS**。复用 `CopyText`，角色标记稳定可辨，头像与气泡居中；元信息仅在已有内容时显示。数字按钮至少三位且无障碍名称包含标题；长列表换行。
- [ ] **Step 5: 验证**。在 `dashboard` 执行 `npm run build` 和 `npx playwright test tests/short-drama-reports.spec.ts`；包括现有选集链接、历史及无切分回退测试均通过。检查 `git diff` 确认无产物格式修改。
