# Script Quality Matrix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将分集质量检查改为颜色状态集数方阵和可选择的单集检查详情。

**Architecture:** 改造 `ShortDramaReports.tsx` 的 `ScriptQuality`，由 `ScreenplayReport` 显式传入当前剧集，检查数据继续来自当前阶段已有的 quality 属性。样式放入 `drama-workspace.css`；沿用当前汇总逻辑和完整质量数据入口，不更改产物。

**Tech Stack:** React、TypeScript、CSS、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-13-script-quality-matrix-design.md`

## Global Constraints

- 集数和检查项以颜色表示状态，不显示勾号；始终有图例、可见选中边框和包含状态的无障碍名称。
- 集级状态沿用既有判断；检查项的 `ok`、`run` 决定自己的状态；未知和缺失不推断为通过。
- 上方选集变化同步质量选集；矩阵选集不改变剧本及 URL；既有完整数据、限制说明与审阅入口保留。
- 不修改既有未提交的人物颜色和台词顺序更改；375px 无横向溢出。

## Review Focus

1. 某集缺少 `episode_checks` 或某项未运行：应标为待检查，不能继承其他集状态（测试 1）。
2. 旧数据存在重复或缺失检查标识：各记录仍可独立选择、读取说明（测试 2）。
3. 上方剧集切换和浏览器历史变化：质量选集同步，不发生反向改写（测试 1）。
4. 检查说明缺失、限制说明存在：分别显示“暂无说明”和保留原文（测试 2）。
5. 窄屏、键盘及屏幕阅读器：控件可操作，选中状态可识别，无横向溢出（测试 3）。

---

### Task 1: 质量矩阵和回归

**Files:**
- Modify: `dashboard/src/board/ShortDramaReports.tsx`
- Modify: `dashboard/src/board/drama-workspace.css`
- Modify: `dashboard/tests/short-drama-reports.spec.ts`

**Interfaces:**
- Consumes: `ScriptQuality` 的 `quality`、`project`、`episodes` 和新增当前剧集标识；质量记录使用 `episode_checks[].episode/status/checks[]`。
- Produces: 具名集数按钮、检查项按钮、颜色图例和当前检查说明；既有完整质量数据入口保持可访问。

- [ ] **Step 1:** 在 `short-drama-reports.spec.ts` 添加测试 `质量矩阵同步选集并区分状态`：构造三集，分别通过、失败、缺失；断言汇总、带状态无障碍名称、矩阵切集不改变 URL 和剧本选集、上方切集反向同步，且按钮不含 `√`。
- [ ] **Step 2:** 添加测试 `质量矩阵保留旧数据和检查说明`：检查项含重复 ID、无 ID、`run:false`、无说明，以及限制说明；断言各条可独立查看，未运行待检查、无说明提示和完整检查入口可用。
- [ ] **Step 3:** 添加测试 `质量矩阵窄屏及键盘操作`：36 集、375px，通过键盘选择集数和检查项，验证 aria 状态及无页面横向溢出。
- [ ] **Step 4:** 执行 `cd dashboard; $env:DASHBOARD_TEST_PORT='53713'; npx playwright test tests/short-drama-reports.spec.ts --grep '质量矩阵' --workers=1`；确认新测试因矩阵尚未实现而失败。
- [ ] **Step 5:** 在 `ScriptQuality` 实现矩阵、检查项选择和状态语义；在 `ScreenplayReport` 传当前选集；按草图实现紧凑响应式样式。更新既有 `分集剧本审阅摘要与质量结果可读` 测试以通过检查项控件查看详情。
- [ ] **Step 6:** 重跑 Step 4 命令，确认全部通过；再执行 `npm run build`、`npm test`、`npm run test:model` 和 `$env:DASHBOARD_TEST_PORT='53713'; npm run test:ui -- --workers=2`，检查结果和 `git diff --check`。
- [ ] **Step 7:** 按用户此前选择的本会话方式完成实现和审查，保留既有人物配色、台词顺序以及用户工作区未提交更改。
