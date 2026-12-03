# 短剧 Dashboard 报告实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax.

**Goal:** 用 Dashboard 的统一组件展示短剧全部阶段报告，保留可导出的本地场面调度草稿。

**Architecture:** React Dashboard 根据短剧阶段产物构建专属报告，复用共享组件、既有调度计算以及 Backlot 的项目数据和安全媒体访问。保留其他流程现状，处理启动入口和短剧回放边界。

**Tech Stack:** React 19、TypeScript、shadcn/ui、Radix、Tailwind、Vite、FastAPI、Node、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-03-short-drama-dashboard-reports-design.md`

## Global Constraints

- 短剧报告不使用 iframe、嵌入或解析 HTML，不将 HTML 作为报告链接。
- 不更改项目审批状态；场面调度仅修改本地草稿并导出 JSON。
- 保留非短剧流程、旧数据、实时更新、主题、回放和现有已批准项目数据。
- 不使用硬编码语义规则推断自然语言含义。

## Review Focus

- 待审素材尚未登记到正式目录：来自当前检查点的项目内文件必须可预览且标明未批准。
- 长集数与遗漏字段：可访问全部已有数据，不虚构内容或只展示前四项。
- 历史回放与源数据版本变化：不能泄漏将来成片或将旧草稿套用新产物。
- 媒体路径及报告附加数据：拒绝项目目录外路径，保留正确版本与审批状态。
- 调度验证缺少上游数据：只报已执行的检查，不能虚称全部通过。

## 任务

### 1. 短剧报告及共享数据视图

**Files:** `dashboard/src/board/Board.tsx`, `dashboard/src/board/ShortDramaReports.tsx`, `dashboard/src/components/ui/`, `dashboard/src/style.css`, `dashboard/tests/short-drama-reports.spec.ts`。

- [ ] 编写并运行针对十二阶段、长列表、缺失字段、待审媒体、非短剧 iframe 兼容的失败 UI 测试。
- [ ] 构建共享卡片、字段、列表和媒体视图及按产物类型组织的短剧阶段视图；复用角色工作台、项目媒体 URL 和现有审查状态。
- [ ] 确保阶段检查、统计及关联产物来自可信数据或明确显示不可用；缺失数据不虚构。
- [ ] 运行相关 UI 测试并验证短剧不显示 HTML 报告入口。

### 2. 可交互的场面调度

**Files:** `dashboard/src/board/Staging.tsx`, `dashboard/src/board/staging-draft.js`, `dashboard/src/style.css`, `dashboard/tests/short-drama-staging.spec.ts`, 需要时抽取 `skills/short-drama/upstream/novel-staging/scripts/` 的共享纯计算模块。

- [ ] 编写并运行失败测试：拖动、在场与姿态朝向、群演、场次检查、草稿恢复与版本冲突、JSON 导出及不写项目。
- [ ] 复用现有调度核心函数实现平面、场景图映射、站位编辑、即时检查和开场走位句。
- [ ] 实现按项目与源内容隔离的浏览器草稿、过期提示和可导出；存储失败保持可导出并提示。
- [ ] 验证导出结构与现有调度校验器兼容，严格区分单场检查和全量验证。

### 3. 检查点数据、回放与入口

**Files:** `backlot/state.py`, `backlot/server.py`（如确需补充结构化数据）, `dashboard/src/board/replay.js`, `dashboard/scripts/replay.test.mjs`, `backlot/__main__.py` 或 `dashboard/scripts/dev.mjs`, 对应测试与文档。

- [ ] 编写并运行失败测试：短剧回放不提前泄漏素材/成片、受限项目路径、正确检查点版本，以及短剧入口启动或明确报告服务未就绪。
- [ ] 仅在当前 API 不足时提供安全、只读且版本关联的数据，保留未批准样片的状态。
- [ ] 修复短剧回放边界；确保生产入口实际进入 React Dashboard，非短剧保持原入口。
- [ ] 运行相关回放、入口、状态和安全测试。

### 4. 集成验收

**Files:** `dashboard/README.md`, `dashboard/PARITY.md`, 相应导演指引（如入口要求变更）。

- [ ] 核对报告功能与原有结构化产物及质量门，完成桌面/窄屏、深浅主题和键盘检查。
- [ ] 运行 Dashboard 构建、相关数据和浏览器测试，以及必要的原有调度计算测试。
- [ ] 检查最终 diff、记录未覆盖的功能或环境限制，完成配置的代码质量检查。
