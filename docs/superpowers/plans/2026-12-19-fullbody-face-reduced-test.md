# 苏槿念全身人脸自然度测试执行计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement the necessary tool changes task-by-task. Steps use checkbox syntax.

**Goal:** 在不做人脸修复的条件下，对同一全身镜头的一采、二采、Spectral 和允许的整画面超分进行可追溯对照，初步找出自然且接近参考肖像的人脸表现。

**Architecture:** 复用两条已生成的 3+1 视频；缺失的 Spectral 和 RelayVSR 能力经注册工具和 H3 审核接入后，串行生成其余样片。按匿名编号盲评视频及人脸局部，独立记录耗时、资源、失败和未验证项目。

**Tech Stack:** Python `BaseTool`、tela 0.5.25、FFmpeg/ffprobe、pytest、OpenMontage H3 审核与项目工作区。

**Spec:** `docs/superpowers/specs/2026-12-19-fullbody-face-reduced-test-design.md`

## Global Constraints

- 总计最多 10 条供比较的视频：复用 C/D 两条，最多新增 A/B/E/F/G/H/I/J 八条；C/D 若不能核验则记 blocked，未经批准不增加重跑。
- 不做人脸修复、不使用 SeedVR2、不裁剪输出、不修改用户的既有未提交工作。
- 固定苏槿念批准肖像、墨绿旗袍参考、参考顺序、相同提示词、seed 137、124 帧、24 fps、台词“我们走吧。”及音频生成；样片不是正式剧情镜头。
- 高分辨率目标 1920×1088；二采与 RelayVSR 低分输入 960×544，最终 2× 输出 1920×1088。不得将低分 I 标成高分视频。
- 默认执行环境 `TELA_VRAM_BUDGET=12gb`、`TELA_RAM_BUDGET=12gb`，逐条串行采样；预算是规划值，不是进程总占用硬上限。
- 明确模型与路线选择，不因错误自动换模型、降分辨率、换音轨或增加生成次数。所有生成经注册工具和 hash-bound H3 审核。
- 本计划只是在设计获批后准备的执行方案；当前不生成、不安装、不修改产品代码。运行批次遵守 `AGENT_GUIDE.md` 的项目路径和样片审批要求。

## Review Focus

- 旧片文件存在但来源或参数变化：C/D 必须逐项匹配请求、参考及权重哈希，任何不匹配都不能复用。
- Spectral 与二采/FaceFix 同时请求：必须在启动前拒绝，不能默默丢弃参数。
- H3 报告在改变 Spectral 后复用：必须因为生成上下文不匹配而阻止执行。
- RelayVSR 输出没有原音轨、帧数或 2× 尺寸错误：不能报告成功；保留原始文件供调查。
- OOM 或未通过预检：记录 blocked/failed，保留原片，禁止替换路线和覆盖输出。

## 文件职责

- `tools/video/tela_video.py`：受控接受 Spectral 参数，保留现有用户未提交的 FaceFix 和 latent 逻辑。
- `lib/h3_prompt_review.py`：将 Spectral 参数绑定至现有生成上下文指纹。
- `tools/video/video_selector.py`：显式携带 Spectral 时只选择支持该字段的工具。
- `tools/enhancement/tela_relayvsr.py`：若 registry 中没有满足 J 的可用本地工具，新增 RelayVSR 专用工具；不使用任意 shell 参数。
- `tests/tools/test_tela_spectral.py`、`tests/tools/test_tela_relayvsr.py`：仅在需要新增能力时创建，覆盖上述契约；保留已有 `tests/tools/test_tela_latent_upscale.py` 等未提交文件。
- `.agents/skills/tela/SKILL.md`：记录新增受控入口和互斥限制，保留已有内容。
- `projects/qiangwei-dieying/artifacts/tela-test/fullbody-face-reduced/`：请求、审核、盲评映射、日志和报告；输出视频位于 `projects/qiangwei-dieying/assets/video/tela-test/fullbody-face-reduced/`。

---

### Task 1：核验两个既有样片与共用输入

**Files:** Read `projects/qiangwei-dieying/artifacts/tela-test/latent-upscale-compare/{3dconv,lms}-{request,result}.json`; create `projects/qiangwei-dieying/artifacts/tela-test/fullbody-face-reduced/reuse-check.json` during execution.

**Interfaces:** Consume both existing requests/results and the live source images; produce verified C/D paths and a common immutable input description for Tasks 2–5.

计划编写时的只读预检：C、D 当前提示词与参考路径相同，两个 H3 报告均通过当前验证，两个放大模型哈希与下述值一致，视频文件存在且均为 1920×1088、124 帧、24 fps、5.166667 秒并有音轨。执行前仍须重新核验，避免文件在等待期间变化。

- [ ] **Step 1:** Check both requests use identical prompt and reference paths/order; verify live image SHA-256 `271b574f814135f502bd8e5736015e234b4788aaf4baa5ef9c93147e0cf5c88b` and `55957c3350b8162584ac28b34a4ec12b3ef551e1dd6d71f1c16b079363f59d7a`, current review reference/generation hashes, seed 137, 124 frames, 24 fps and audio generate.
- [ ] **Step 2:** Verify C weight SHA-256 `4f57821f5837f32f7142b67d815606dbd7550f194e5c769f7d6c3f83b146a5e6`, D `40d4228227146245ef2b65480b647c50222465ca125de5880f192e3259e40d59`; ffprobe each result for 1920×1088 / 124 frames / 24 fps and check file hashes. Record original timings 114.50 s and 100.88 s as historical, not a simultaneous benchmark.
- [ ] **Step 3:** Record each route `verified_reuse` or `blocked` with evidence. If either fails, do not generate a replacement without a new user decision. Re-read current capability status, available RAM/VRAM and 12 GiB budgets before each new job.

### Task 2：按需接入并验证 Spectral

**Files:** Modify `tools/video/tela_video.py`, `tools/video/video_selector.py`, `lib/h3_prompt_review.py`, `.agents/skills/tela/SKILL.md`; create `tests/tools/test_tela_spectral.py`.

**Interfaces:** `TelaVideo.execute(inputs: dict) -> ToolResult` accepts `spectral` in `off | on | speed`; `generation_context_sha256(inputs)` binds it; selector forwards it only to a provider advertising the field.

- [ ] **Step 1:** Add failing tests asserting `spectral='on'` and `'speed'` produce the respective `--spectral` argument, `off` remains off, and invalid values or `spectral != 'off'` combined with `latent_upscale` or FaceFix fail before subprocess launch.
- [ ] **Step 2:** Add failing tests asserting a report built for `spectral='off'` blocks a later `on` request, an unsupported tela binary reports unavailable without dropping the setting, and a selector never silently routes a Spectral request to a provider lacking support.
- [ ] **Step 3:** Run `D:\AI\OpenMontage\.venv\Scripts\python.exe -m pytest tests/tools/test_tela_spectral.py -q`; verify failures are due to missing behavior.
- [ ] **Step 4:** Implement explicit CLI argument construction, engine capability probing, incompatible-combination validation, review hashing and selector capability filtering. Record effective mode in result provenance; do not alter the default off behavior.
- [ ] **Step 5:** Run `D:\AI\OpenMontage\.venv\Scripts\python.exe -m pytest tests/tools/test_tela_spectral.py tests/tools/test_tela_video.py tests/tools/test_tela_latent_upscale.py tests/tools/test_video_selector_routing.py tests/lib/test_h3_prompt_review.py -q`; all targeted tests must pass. Record any existing untracked/modified files and keep them out of any commit.

### Task 3：按需接入并验证本地 RelayVSR

**Files:** Inspect `tools/enhancement/comfyui_enhance.py` and registry; if unavailable for J, create `tools/enhancement/tela_relayvsr.py` and `tests/tools/test_tela_relayvsr.py`; update `.agents/skills/tela/SKILL.md`.

**Interfaces:** Registered `tela_relayvsr` enhancement `execute(inputs: dict) -> ToolResult` consumes `input_path`, `output_path`, `project_dir`; produces a new 2× video artifact plus model, input/output hashes and elapsed time. It invokes tela with a subprocess argument list and forbids existing/output-outside-project paths.

- [ ] **Step 1:** Inspect registry and `tela doctor`; confirm RelayVSR x2 diffusion checkpoint, matching VAE, FFmpeg, tela executable and project I input are available. If an existing registered tool can meet all J requirements, use it and skip implementation below; otherwise implement the dedicated tool.
- [ ] **Step 2:** Add failing tests that inspect the CLI argument list for `tela render -i <source> --upscaler relayvsr:x2`, preserve paths with spaces, reject an existing output, reject missing dependencies and source/output overlap, and never overwrite input.
- [ ] **Step 3:** Add failing tests that reject nonzero exit, empty output, missing original audio, wrong 2× geometry or altered frame count/fps. Produce a separate final file by stream-copy remuxing the original AAC track when necessary, and compare source/final audio-packet SHA-256; a failed hash or mismatch blocks success.
- [ ] **Step 4:** Run `D:\AI\OpenMontage\.venv\Scripts\python.exe -m pytest tests/tools/test_tela_relayvsr.py -q`; implement only after observing the expected missing-tool failures. Then rerun it and the existing registry/enhancement tests to green.
- [ ] **Step 5:** If model stack or tool remains unavailable, mark J blocked and explain precisely; keep I and all other routes unchanged. Never substitute SeedVR2, another provider, or a silent track.

### Task 4：串行生成八个新增样片

**Files:** Read `projects/qiangwei-dieying/artifacts/tela-test/latent-upscale-compare/3dconv-request.json`; create A/B/E/F/G/H/I requests, reviews and resource logs under `projects/qiangwei-dieying/artifacts/tela-test/fullbody-face-reduced/`; write videos under `projects/qiangwei-dieying/assets/video/tela-test/fullbody-face-reduced/`.

**Interfaces:** Use Task 1’s verified common prompt/references and Tasks 2–3’s registered tools. Each `tela_video` request gets a freshly built `h3_prompt_review` over its exact effective inputs; Task 3 consumes the verified I output for J.

| ID | Request differences from common inputs | Expected output |
|---|---|---|
| A | `tela_mode=standard`, 8 steps, `spectral=off`, width 1920, height 1088 | 1920×1088 MP4 |
| B | `pi_h3_1_5_dwd`, 4 steps, `spectral=off`, width 1920, height 1088 | 1920×1088 MP4 |
| E/F | B with `spectral=on` / `speed`, respectively | 1920×1088 MP4 each; requires Task 2 |
| G | B, width 960, height 544, no Spectral; `latent_upscale={model:3d_conv_v1,mode:refine,denoise:0.45,target_width:1920,target_height:1088}` | 1920×1088 MP4; actual second-stage steps from logs |
| H | A, width 960, height 544; `latent_upscale={model:3d_conv_v1,mode:upscale_only,target_width:1920,target_height:1088}` | 1920×1088 MP4, no second sampling |
| I | B, width 960, height 544, no latent upscaler | 960×544 MP4 |
| J | Task 3 on I only | 1920×1088 MP4 and original I audio packets |

- [ ] **Step 1:** Before each route, recheck exact target is absent, GPU/physical memory is sufficient and the model/adapter/preflight status is usable. Build prompt review with `reference_context_sha256`, `generation_context_sha256`, `effective_duration_seconds` and `shot_policy='single_shot'`; do not use a review from a different route.
- [ ] **Step 2:** Announce exact tool, provider, model/variant and single-test run; invoke through `tools.registered_tool_cli` or the registry. Start the existing `projects/qiangwei-dieying/artifacts/tela-test/dialogue-complex/monitor.ps1` before each GPU job, sampling to a unique resource JSONL.
- [ ] **Step 3:** Run A then B and inspect each before continuing. Execute E, F, G, H, I, then J serially; on incompatibility, unavailable dependency or unsafe resource pressure record the exact blocker and stop the affected route. Do not retry automatically or alter another model, seed, prompt or size.
- [ ] **Step 4:** For each completed file use ffprobe and full FFmpeg decode to verify its expected dimensions, 124 frames, 24 fps, 5.1667 s and audio. Hash inputs, outputs, model weights and the J source/final AAC packets; retain raw outputs and all error logs.

### Task 5：盲评、资源统计与报告

**Files:** Create `projects/qiangwei-dieying/artifacts/tela-test/fullbody-face-reduced/{blind-map.json,review.md}` and non-destructive frame/contact sheets there.

**Interfaces:** Consume verified C/D and Task 4 results; produce one anonymous comparison set and a report with success, blocked and failed routes.

- [ ] **Step 1:** Randomize route labels before review, preserve the private mapping, and extract frames 0, 31, 62, 92 and 123. Provide both full-frame and face-region crops for visual inspection; no video crop is permitted. Compare against approved C01 portrait, noting I is low resolution.
- [ ] **Step 2:** Play each complete available video with audio when the environment allows. Score face naturalness, identity similarity and temporal stability independently; record geometry, garment, full-body framing, overlapping face, artifacts, voice and lip-sync as separate findings with timestamps. If audio/video playback cannot be assessed, mark it unverified; SSIM and low-confidence ASR are not substitutes.
- [ ] **Step 3:** Report each route's native dimensions, source and output hash, actual steps, elapsed time, resource peak/minimum, runtime errors and reviewer judgement. Distinguish old C/D from new runs; flag disk streaming and three-second sampling limitations. If close or ambiguous, say no clear winner rather than overstate.
- [ ] **Step 4:** Summarize targeted test results. The earlier full `pytest -q` collection failed in five existing shared-resource modules because Windows lacks `fcntl`; do not claim the full suite passed unless the current run demonstrates it. Provide direct links to every completed sample and the report.
