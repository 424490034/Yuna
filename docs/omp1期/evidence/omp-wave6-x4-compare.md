# 六期 X4 实机证据对比（S1~S6）

> 执行分支：`port/omp-w6-x25`（独立 worktree）
> 执行日期：2026-11-17
> 改造前证据：`docs/omp1期/evidence/omp-baseline-full.json`（采集于 2026-11-16，commit `109feeee1`）
> 改造后证据：**待补**（本工作区未运行真实链路采集，原因见 §3；不编造数值）

## 1. 对比口径

- 场景定义与指标来自 `scripts/omp-baseline`（X1 基线工具），未新增自定义指标。
- 改造前数值全部取自 `omp-baseline-full.json` 的真实采集结果，字段口径与该文件一致。
- 改造后数值必须以同一脚本、同一场景、同一模型重新采集后回填；当前一律标记“待补”。

## 2. S1~S6 前后对比

| 场景 | 工作流 | 改造前（真实采集） | 改造后 | 结论 |
|---|---|---|---|---|
| S1 长任务缓存 | WS-C / WS-W | 6 轮；requests=6；inputTokens=185223；cacheRead=147712；命中率 79.75%；稳态命中率 91.93%；TTFT p50=4354ms / p95=14552ms；轮耗时 p50=4385ms / p95=14562ms | 待补 | 基线命中率与延迟已落档；改造后未采集 |
| S2 子代理扇出 | WS-S | requests=3；inputTokens=187713；cacheRead=178944；命中率 97.83%；subagentTurns=2；subagentInputTokens=11604；subagentCacheRead=6656；子代理命中率 57.36%；耗时 28496ms；工具 TaskCreate×2、wait_agent×2 | 待补 | 基线已含子代理成本/缓存单列；改造后未采集 |
| S3 等待/后台任务 | WS-W | requests=1；inputTokens=141599；cacheRead=138752；命中率 97.99%；耗时 10225ms；工具 bash×1、wait×1 | 待补 | 基线已含等待链路；改造后未采集 |
| S4 压缩 | WS-C | requests=1；inputTokens=68463；cacheRead=53888；命中率 78.71%；耗时 12304ms | 待补 | 基线仅覆盖压缩轮用量；`compaction.evaluated` 计数为六期新增，旧证据无该字段 |
| S5 浏览器 | WS-BR | requests=1；inputTokens=263518；cacheRead=256768；命中率 97.44%；耗时 25537ms；成功读取 uuid | 待补 | 基线已含浏览器打开/读取；浏览器命令指标为六期新增 |
| S6 辅助服务 | WS-U | 无 X1 基线数值；U7 仅有单元验收（关闭/超时/失败三路径） | 待补 | 缺少真实链路数值，需独立场景采集 |

### 2.1 汇总（改造前）

| 指标 | 数值 |
|---|---|
| 总请求数 | 13 |
| 总 inputTokens | 967162 |
| 总 outputTokens | 3092 |
| 总 cacheReadTokens | 893184 |
| 整体命中率 | 92.78% |
| 稳态命中率 | 95.22% |
| 轮耗时 p50 / p95 | 5786ms / 27889ms |
| TTFT p50 / p95 | 5780ms / 27511ms |

## 3. 未运行改造后采集的原因

本工作区以下前置条件缺失，`pnpm run omp:baseline` 会在启动前直接失败：

- `resources/binaries/win32-x64/bun.exe` 缺失
- `resources/binaries/win32-x64/.bun-version` 缺失
- `build/ide/dist/ide-tool-worker.js` 缺失
- 无已配置默认模型与可交互 IDE 会话

修复与复跑步骤：

```bash
node scripts/download-binaries.js
node scripts/bundle-ide-tool.mjs
pnpm run omp:baseline -- --scenarios longtask,tools,subagent,wait,browser,compaction \
  --model <modelId> --out docs/omp1期/evidence/omp-baseline-after-x4.json
```

采集完成后，将本文件 §2 的“改造后”列替换为新 JSON 的真实数值，并在 §4 追加 X2 指标核对结果（`metrics:audit` 的 `ok` 与失败项）。

## 4. 指标核对接入（X2）

改造后基线 JSON 新增 `audit` 字段，由 `metrics:audit` 回读：

- 账本事件 vs 范围事实（请求、失败、input/output/cacheRead/cacheWrite、total）
- 主轮延迟 vs 子代理/预热/失败轮拆分（禁止重复计数）
- 压缩评估与等待唤醒计数器自洽
- 浏览器命令总数 = 成功 + 失败，快速失败不超过失败数

## 5. 未跑真实链路项

- 改造后 S1~S6 全部未采集（受 §3 前置条件限制）。
- S6 改造前也无真实链路数值，只有单元验收，需单独补采。
- 本文件不包含任何推测或估算数值。
