# 六期 X4 实机证据对比（S1~S6）

> 执行分支：`port/omp-w7-main`
> 执行日期：2026-11-17
> 改造前证据：`docs/omp1期/evidence/omp-baseline-full.json`（采集于 2026-11-16，commit `109feeee1`）
> 改造后证据：本目录 `omp-baseline-after-x4*.json`（本次实机采集，commit `260be6d0f`）
> 采集模型：`ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash`
> 采集环境：Windows / Node v24.13.0 / 调试独立 userData（复制本机已配置模型与账号）

## 1. 对比口径

- 场景定义与指标来自 `scripts/omp-baseline`（X1 基线工具），未新增自定义指标。
- 改造前数值全部取自 `omp-baseline-full.json` 的真实采集结果，字段口径与该文件一致。
- 改造后数值取自本次同脚本、同场景、同模型（本机可用模型）的实机采集结果，未做人工修正。
- 每个场景独立进程运行；失败场景保留真实失败结果，不以估算值替代。

## 2. S1~S6 前后对比

| 场景 | 工作流 | 改造前（真实采集） | 改造后（真实采集） | 结论 |
|---|---|---|---|---|
| S1 长任务缓存 | WS-C / WS-W | 6 轮；requests=6；inputTokens=185223；cacheRead=147712；命中率 79.75%；稳态命中率 91.93%；TTFT p50=4354ms / p95=14552ms；轮耗时 p50=4385ms / p95=14562ms | 6 轮；requests=6；inputTokens=135018；cacheRead=111616；命中率 82.67%；稳态命中率 98.69%；TTFT p50=6868ms / p95=39868ms；轮耗时 p50=6882ms / p95=39870ms | 命中率与稳态命中率提升；延迟因模型/网络与运行批次不同而上升 |
| S2 子代理扇出 | WS-S | requests=3；inputTokens=187713；cacheRead=178944；命中率 97.83%；subagentTurns=2；subagentInputTokens=11604；subagentCacheRead=6656；子代理命中率 57.36%；耗时 28496ms；工具 TaskCreate×2、wait_agent×2 | requests=3；inputTokens=183381；cacheRead=155264；命中率 85.14%；subagentTurns=2；subagentInputTokens=60700；subagentCacheRead=50816；子代理命中率 83.72%；耗时 118623ms；工具 TaskCreate×1、wait_agent×2、begin_outcome×1 | 子代理成本/缓存仍单列归集，子代理命中率提升；主轮命中率低于基线批次 |
| S3 等待/后台任务 | WS-W | requests=1；inputTokens=141599；cacheRead=138752；命中率 97.99%；耗时 10225ms；工具 bash×1、wait×1 | **fail**：轮询超时 300000ms；requests=1；inputTokens=538155；cacheRead=501120；outputTokens=5688；工具 bash×16、wait×4、write×2；最后值 `{"latest":"","finished":false}` | 本次实机未通过，真实阻塞为后台任务未在 300s 内结算 |
| S4 压缩 | WS-C | requests=1；inputTokens=68463；cacheRead=53888；命中率 78.71%；耗时 12304ms | requests=1；inputTokens=34078；cacheRead=0；命中率 0%；耗时 14635ms；`compactionEvaluations=1`；冷启动轮（cold=1） | 压缩链路执行且核对通过；本批次为冷启动轮，未产生缓存读 |
| S5 浏览器 | WS-BR | requests=1；inputTokens=263518；cacheRead=256768；命中率 97.44%；耗时 25537ms；成功读取 uuid | requests=1；inputTokens=464594；cacheRead=405504；命中率 87.28%；耗时 137655ms；成功读取 uuid `5d85ca90-4bd2-4587-bea7-6e3f84897e91` | 浏览器打开/读取成功；命中率与耗时随批次变化 |
| S6 辅助服务 | WS-U | 无 X1 基线数值；仅有单元验收（关闭/超时/失败三路径） | 未采集（基线工具无对应场景） | 仍缺真实链路数值 |

### 2.1 汇总

改造前汇总见 `omp-baseline-full.json`（13 请求、inputTokens 967162、整体命中率 92.78%）。

改造后本次为逐场景独立进程采集，不合并为单一总量，避免把失败场景与冷启动场景混入汇总；各项数值以 §2 为准。

## 3. 前置补齐与执行记录

本工作区初始缺失的前置已按仓库脚本补齐：

```bash
node scripts/download-binaries.js win32 x64
node scripts/bundle-ide-tool.mjs
```

- `download-binaries.js`：`rg.exe` 14.1.1 与 `bun.exe` 1.4.2 下载成功；`uv`、`mise` 因 github.com 连接超时失败，但 IDE 工具链不依赖二者，未阻塞采集。
- `bundle-ide-tool.mjs`：成功生成 `build/ide/dist/ide-tool-worker.js`，握手自检通过。
- 模型前置：调试 userData 初始为空，本次将本机已配置的 `ide-yuna-settings.json` 与 `yuanx-providers.json` 复制到 `node_modules/.cache/yuna-debug-userdata-omp-baseline`，使用本机可用模型条目运行。
- 默认模型 `deepseek-v4.1-flash` 裸 id 曾报 `model_not_found`（上游无可用渠道）；改用完整模型条目 id 后正常。

## 4. 改造后采集命令

```bash
pnpm run omp:baseline -- --scenarios longtask --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4.json
pnpm run omp:baseline -- --scenarios tools --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-tools.json
pnpm run omp:baseline -- --scenarios subagent --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-subagent.json
pnpm run omp:baseline -- --scenarios wait --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-wait.json
pnpm run omp:baseline -- --scenarios compaction --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-compaction.json
pnpm run omp:baseline -- --scenarios browser --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-browser.json
```

## 5. 指标核对结论

- 六次采集的 `audit.ok` 均为 true（账本/范围事实/延迟拆分/计数器自洽核对通过）。
- S1/S2/S5 的 usage 事件数和主轮/子代理轮拆分与实际工具调用一致；S2 子代理 2 轮单列归集。
- S3 失败记录的 `errorTurns=1`，失败轮用量未计入主轮命中率；失败原因与最后值已落档。
- S4 冷启动轮 `cold=1`、无缓存读，压缩评估计数为 1，与场景实际执行一致。

## 6. 未完成项与阻塞

- S3 等待场景：后台任务未在 300s 内结算，场景标记 fail；需在真实长任务/后台任务环境复测。
- S6 辅助服务：基线工具无对应场景，仍缺真实链路数值；需独立场景与采集脚本。
- S4 改造后为冷启动轮，未复现基线 78.71% 的缓存命中；需在同一会话先预热后复测压缩轮缓存数据。
- 本次未重新采集 S1 的 `compaction.evaluated` 前后对比字段之外的六期新增指标；如需全量 X2 指标对照，按 §4 增加 `metrics:audit` 字段扩展。

本文件与 `omp-baseline-after-x4*.json` 均未包含推测或估算数值。
