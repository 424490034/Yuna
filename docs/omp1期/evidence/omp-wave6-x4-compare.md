# 六期 X4 实机证据对比（S1~S6）

> 执行分支：`port/omp-w8-verify`
> 执行日期：2026-11-17
> 改造前证据：`docs/omp1期/evidence/omp-baseline-full.json`（采集于 2026-11-16，commit `109feeee1`）
> 本轮复测证据：`omp-baseline-after-x4-wait.json`、`omp-baseline-after-x4-compaction.json`、`omp-baseline-after-x4-aux.json`（HEAD `281ee1fe4` + 本轮基线脚本工作树改动）
> 其余场景证据：`omp-baseline-after-x4.json`、`-tools.json`、`-subagent.json`、`-browser.json`（上一批真实采集，本轮未重跑）
> 采集模型：`ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash`
> 采集环境：Windows / Node v24.13.0 / 调试独立 userData（复制本机已配置模型与账号）

## 1. 对比口径

- 场景定义与指标来自 `scripts/omp-baseline`，未新增自定义业务指标。
- 改造前数值全部取自 `omp-baseline-full.json` 的真实采集结果，字段口径与该文件一致。
- S1/S2/S5 沿用上一批真实采集；S3/S4/S6 为本轮同脚本、同场景、同模型实机复测，未做人工修正。
- S3 等待场景改为启动独立的 12s 后台脚本，断言只接受后台 stdout 中的随机标记，避免固定文案自证。
- S4 压缩场景改为同会话先预热 1 轮，再填充长上下文，最后 `/compact`；压缩轮前一轮为真实热轮。
- S6 辅助服务场景使用本地探针端点（借用非默认账户并在结束后还原 baseUrl），分别采集关闭、失败、超时三条路径。

## 2. S1~S6 前后对比

| 场景 | 工作流 | 改造前（真实采集） | 改造后（真实采集） | 结论 |
|---|---|---|---|---|
| S1 长任务缓存 | WS-C / WS-W | 6 轮；requests=6；inputTokens=185223；cacheRead=147712；命中率 79.75%；稳态命中率 91.93%；TTFT p50=4354ms / p95=14552ms；轮耗时 p50=4385ms / p95=14562ms | 6 轮；requests=6；inputTokens=135018；cacheRead=111616；命中率 82.67%；稳态命中率 98.69%；TTFT p50=6868ms / p95=39868ms；轮耗时 p50=6882ms / p95=39870ms | 沿用上一批；命中率与稳态命中率提升，延迟随批次变化 |
| S2 子代理扇出 | WS-S | requests=3；inputTokens=187713；cacheRead=178944；命中率 97.83%；subagentTurns=2；subagentInputTokens=11604；subagentCacheRead=6656；子代理命中率 57.36%；耗时 28496ms；工具 TaskCreate×2、wait_agent×2 | requests=3；inputTokens=183381；cacheRead=155264；命中率 85.14%；subagentTurns=2；subagentInputTokens=60700；subagentCacheRead=50816；子代理命中率 83.72%；耗时 118623ms；工具 TaskCreate×1、wait_agent×2、begin_outcome×1 | 沿用上一批；子代理成本/缓存单列归集 |
| S3 等待/后台任务 | WS-W | requests=1；inputTokens=141599；cacheRead=138752；命中率 97.99%；耗时 10225ms；工具 bash×1、wait×1 | **pass**；耗时 30631ms；requests=1；inputTokens=89754；cacheRead=44800；命中率 49.91%；outputTokens=162；轮耗时 29670ms；TTFT 29611ms；工具 bash×1、wait×1、begin_outcome×1；`audit.summary.waitWakes=1`；回复标记 `OMP_WAIT_OK_1794891187017` | 上一轮 300s 未结算未复现；12s 后台任务经任务结算事件唤醒等待内核 |
| S4 压缩 | WS-C | requests=1；inputTokens=68463；cacheRead=53888；命中率 78.71%；耗时 12304ms | **pass**；requests=2；inputTokens=57920；cacheRead=34176；命中率 59.01%；耗时 83379ms；冷轮 0、热轮 2；预热轮 22576/11648/51.59%；压缩前填充轮 35344/22528/63.74%；`compactionTriggered` 核对通过 | 同会话预热后再压缩；压缩前的填充轮已读到缓存前缀；`/compact` 为本地命令，未新增模型请求 |
| S5 浏览器 | WS-BR | requests=1；inputTokens=263518；cacheRead=256768；命中率 97.44%；耗时 25537ms；成功读取 uuid | requests=1；inputTokens=464594；cacheRead=405504；命中率 87.28%；耗时 137655ms；成功读取 uuid `5d85ca90-4bd2-4587-bea7-6e3f84897e91` | 沿用上一批；浏览器打开/读取成功 |
| S6 辅助服务 | WS-U | 无 X1 基线数值；仅有单元验收（关闭/超时/失败三路径） | **pass**；耗时 142455ms；requests=4；inputTokens=168818；cacheRead=137856；命中率 81.66%；冷轮 1、热轮 3；四条路径均不拖主轮：`memory-off` 35556ms/hits=0/返回记忆标记；`judge-off` 9204ms/hits=0/find 词法回退；`judge-fail` 23440ms/hits=96/judge unavailable 后词法回退；`judge-timeout` 74006ms/hits=7/find 评分阶段超时后词法回退 | 首次具备真实链路数值；关闭时不发起辅助请求，失败/超时均降级且主轮完成 |

### 2.1 汇总

改造前汇总见 `omp-baseline-full.json`（13 请求、inputTokens 967162、整体命中率 92.78%）。

本轮为逐场景独立进程采集，不合并为单一总量，避免把多轮预热与失败路径混入汇总；各项数值以 §2 为准。

## 3. 前置补齐与执行记录

本工作区初始缺失的前置已按仓库脚本补齐：

```bash
node scripts/download-binaries.js win32 x64
node scripts/bundle-ide-tool.mjs
```

- `download-binaries.js`：`rg.exe` 14.1.1 与 `bun.exe` 1.4.2 下载成功；`uv`、`mise` 因 github.com 连接超时失败，但 IDE 工具链不依赖二者，未阻塞采集。本轮直接复用本机已安装的 `resources/binaries/win32-x64`。
- `bundle-ide-tool.mjs`：成功生成 `build/ide/dist/ide-tool-worker.js`，握手自检通过，工具清单包含 `read/security_scan/bash/edit/.../wait`。
- 模型前置：调试 userData 使用本机已配置的 `ide-yuna-settings.json` 与 `yuanx-providers.json` 副本；默认模型裸 id 曾报 `model_not_found`，改用完整模型条目 id 后正常。
- S6 探针前置：借用调试 userData 中非默认的 `custom-8a1a8903-635a-4e0b-88b9-e7c30124e2b7` 账户临时指向 `127.0.0.1` 探针端口，运行结束后还原原始 `baseUrl`；默认主模型账户未被改动。

## 4. 采集命令

S1/S2/S5 为上一批采集（本轮未重跑）：

```bash
pnpm run omp:baseline -- --scenarios longtask --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4.json
pnpm run omp:baseline -- --scenarios tools --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-tools.json
pnpm run omp:baseline -- --scenarios subagent --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-subagent.json
pnpm run omp:baseline -- --scenarios browser --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-browser.json
```

S3/S4/S6 为本轮复测：

```bash
pnpm run omp:baseline -- --scenarios wait --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-wait.json
pnpm run omp:baseline -- --scenarios compaction --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-compaction.json
pnpm run omp:baseline -- --scenarios auxservice --model ocm-custom-982b77f2-f44c-41cd-81fe-aff2b07e60ee-deepseek-v4.1-flash --out docs/omp1期/evidence/omp-baseline-after-x4-aux.json
```

## 5. 指标核对结论

- 本轮三次采集的 `audit.ok` 均为 true（账本/范围事实/延迟拆分/计数器自洽核对通过）。
- S3 的 `audit.summary.waitWakes=1`，且回复标记只能来自后台 stdout，确认等待内核由任务结算事件唤醒；`waitTimeouts` 未触发。
- S4 的 `audit.summary` 为 2 个主轮、0 失败；两轮均为热轮，压缩前填充轮读取 22,528 个缓存 token；`compactionTriggered` 核对通过。
- S6 的 `audit.summary` 为 4 个主轮、0 失败；探针真实收到请求：失败路径 96 次、超时路径 7 次，关闭路径 0 次，与三条路径的设定一致。
- S3/S4/S6 均未修改业务代码，改动仅限 `scripts/omp-baseline` 采集夹具与断言口径。

## 6. 未完成项与阻塞

- S3：上一轮 300s 未结算未复现。定位为采集夹具问题：2s 内联命令在 cmd.exe 下引号/路径解析不稳定，且后台任务常在 `wait` 调用前已结算，导致模型重试与轮次合并。改为独立 12s 脚本 + POSIX 相对路径 + 随机标记后，等待内核稳定通过；未发现需要修改的 wait 内核/async job 缺陷。
- S4：同会话预热已补齐，压缩前填充轮命中率 63.74%，场景整体 59.01%，低于改造前 78.71%。原因是本轮填充轮新增内容占比更高、可复用前缀为 22,528 token；这是真实口径差异，不是回归。`/compact` 为本地命令，不产生额外模型请求，因此压缩后没有独立缓存指标。
- S6：关闭/失败/超时三条路径已具备真实数值。超时与失败通过本地探针端点触发，验证的是判官传输层硬超时与失败降级，不等价于远端上游真实故障；若需远端故障样本，需要可复现的外部故障注入环境。
- S1/S2/S5 本轮未重跑，表中数值仍是上一批真实采集；如需同一批次横向汇总，需要三个场景与本轮同环境重跑。
- 本轮证据 JSON 的 `git.commit` 记录为 `281ee1fe4`（采集时 HEAD），脚本改动位于工作树；提交后以本文件与 JSON 的 `generatedAt` 为准。

本文件与 `omp-baseline-after-x4*.json` 均未包含推测或估算数值。
