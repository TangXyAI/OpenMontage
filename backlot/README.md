# Backlot — the living storyboard

A read-only local board that shows a production happening: pipeline stages
lighting up, the script as a screenplay page, the scene plan as a filmstrip
that fills in as assets generate, decisions, spend, and activity — all
derived from what the pipeline already writes to `projects/<id>/`.

```bash
python -m backlot open <project-id>   # start server if needed + open browser
python -m backlot open                # library view (all projects)
python -m backlot serve --port 4750   # run the server in the foreground
```

Backlot binds to `127.0.0.1` and accepts HTTP requests only for `127.0.0.1`
or `localhost`, on the selected port. Other `Host` headers receive HTTP 400
to protect local project data from DNS rebinding.

## How it stays live

No agent involvement. A `watchfiles` watcher on `projects/` publishes change
notifications over SSE; the browser refetches board state. State sources:

| Board element | Disk source |
|---|---|
| identity / rail order | `project.json` + `pipeline_defs/<type>.yaml` |
| stage states, gates, versions | `checkpoint_<stage>.json` + `history/` |
| script card / modal | `artifacts/script.json` |
| filmstrip cards | `scene_plan × script × asset_manifest` join |
| generating shimmer, activity | `events.jsonl` (written by `BaseTool` instrumentation) |
| cost meter | checkpoint `cost_snapshot` |
| renders | `renders/*.mp4` (+ root-level mp4 heuristic) |

Projects without checkpoints degrade gracefully to a "what the watcher
found" view — media, snapshots, renders.

**Replay**: a completed run can be scrubbed end-to-end (▶ REPLAY RUN on the
board) — reconstructed from checkpoint history and event timestamps.

Try it without a real production:

```bash
python scripts/backlot_simulate_run.py          # live demo run (~1 min)
python -m backlot open backlot-demo-run
```

## Series

Several projects can be episodes of one show. Add an optional `series` label
to each episode's `project.json` (or pass `series=` to
`lib.checkpoint.init_project`). Folders stay flat in `projects/`; nothing moves.

```json
{ "title": "Episode 3: The Heist", "pipeline_type": "animation", "series": "my-show" }
```

- The library shows one card per series next to the loose projects.
- `/?series=my-show` opens the series: the usual project grid, filtered, with
  links back to the library and to the series list (`/?view=series`).
- An episode's board links back to its series.

Projects without `series` (including older projects with no `project.json`)
show as loose cards, exactly as before.

Design doc: `internal/design/LIVING_STORYBOARD.md`.
# Dashboard 资源登记

Backlot 服务运行时会自动发现项目 `assets/` 和 `renders/` 中的新文件，写入根目录版本 1 的 `resource-index.json`，并通知 Dashboard 更新。服务未运行时生成的文件会在服务下次启动时补登记。自动记录以文件名为标题、内容摘要为版本依据；不猜测镜头、人物、场景或批准状态，先显示在项目资源区。隐藏文件、临时文件和符号链接不自动登记。这是展示索引，不替代 checkpoint、产物或审批记录。

自动登记的 JSON 资源在摘要校验通过后，其结构化内容也会自动展示，包括对象、数组和标量；损坏或摘要不符的文件会显示为不可用。`artifacts/` 中的阶段审阅资料则通过对应检查点的 `metadata.review_artifacts` 绑定，以保留版本和审阅证据。

需要提供标题、所属阶段、镜头等明确关系时，可调用 `backlot.resources.upsert_resource(project_dir, record)` 补充结构化记录；不需要修改 Dashboard 代码。该入口以文件锁防止并发丢失，并原子替换索引。`record` 使用稳定的项目内 `id`，以及 `kind`、`title`、`stage`、`media_type`（`image`、`video`、`audio` 或其他）、项目相对 `path`、文件 `sha256`、`status` 和 `associations`。关联可包含 `shot_id`、`scene_id`、`character_id`、`episode_id`、`report_id` 和其他稳定标识；没有可靠关联就留空，不得从标题推断。已登记的同一文件不会在页面重复展示。

镜头关联从明确的结构化数据实时派生：已绑定镜头的计划所记录的 `first_sample.output_path`、批次条目中的 `shot_id` 与 `output_path`、资源自身的 `shot_id` 或 `associations.shot_id`、素材清单中按资产 ID 关联的镜头元数据，以及剪辑记录中的镜头与输入/输出路径。计划中同时作为输入的文件不会被视作输出；如果计划提供 `output_sha256`，文件摘要必须一致。不同记录对镜头的指向冲突时不自动关联；单个镜头属于唯一逐镜报告时才补全报告关联。关联不会改写原记录，也不代表生成来源或审批已核实；计划输出路径与已有文件相同，只表示记录了该文件的预期用途。不会根据文件名、提示词或内容猜测镜头。

对已由 checkpoint 的 `metadata.review_artifacts` 绑定的审阅资料，使用 `review_ref: {"stage": "visual_design", "key": "<记录键>"}` 指向已验证记录，并在 `associations` 中提供已有的明确关联。Dashboard 从该记录读取标题、状态、图片路径和摘要；检查点绑定失效或图片摘要不符时不预览。计划、样图和审批应分别登记及引用其权威记录；登记本身不表示获批。更新同一资源时使用相同 `id`，新增版本使用不同 ID，保留历史证据。需要完整的生成记录和审批流程时，仍按各流水线指引写 checkpoint 与对应产物。

结构定义见 `schemas/artifacts/dashboard_resource_index.schema.json`。直接登记的媒体必须提供 SHA-256；登记的 `status` 不作为批准依据。只有能将样图与当前内容摘要及批准证据对应时才展示已批准；证据不全或相互冲突时显示未知。`associations.plan_id` 可指向同一索引内的方案 ID。

结构化 `details` 中的对象、数组、文本、数值、布尔值和空值由 Dashboard 按数据结构递归展示；未知字段也直接显示，无需添加代码分支。长文本和大量条目可按需展开。可在资源记录中用 `field_labels` 指定字段标签、用 `field_order` 指定优先显示的字段；未知字段保留原始字段名，未列入排序的字段仍然可以查看。逐镜报告和机位图分别登记 `kind: "shot_review"` 或 `kind: "camera_plan"`，其 `associations.report_id` 使用稳定的项目内标识；相关资料使用同一标识关联。构图叠加使用 `details.overlay` 中的 `background_path`、`caption` 和 `regions`（标签与百分比坐标）。新资源或新字段不得触发 Dashboard 源码、样式或测试的逐项修改；只有用户明确要求修改 Dashboard 产品功能时才进行软件改动。

缺失或无效文件显示为不可用，未知关联显示在项目资源区。旧数据会通过兼容适配读取；资源记录变化由项目监听通知 Dashboard，监听不可用时可手动刷新。历史回放不显示无法按历史状态验证的资源。
