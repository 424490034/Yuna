# 第十一期第四轮 R4-08：压缩 / 会话 / worker 启动性能基线

> 性质：只读测量。未修改任何源码；临时脚本仅位于 `C:\Users\1\AppData\Local\Temp\opencode\r4-08-*.{ts,cjs}`。
> 目的：为压缩链（分窗折叠、retainedPrompts、token 计量）与 worker 启动建立「改动前」可比基线，并给出改动后验收阈值。
> 说明：本轮不调用真实 provider，摘要「耗时」只覆盖本地预处理（token 计量 + 切窗 + 序列化 + 截断），不含网络与模型推理。

---

## 1. 背景与环境

### 1.1 输入证据

- `phase11-r3-10-perf-baseline.md`：Rust diff / tokenizer / grep / glob 四项真实测量；本轮补充其未覆盖的「token 估算入口」「压缩预处理」「session 加载」「worker 启动」。
- `phase11-deep-05-compaction-design.md`：690K 封顶、分窗折叠、retainedPrompts、折叠取消。
- `phase11-r3-09-cross-cutting-delivery-security.md`：验收与安全边界。

### 1.2 实测环境

| 项 | 值 |
|---|---|
| OS / Shell | Windows 11 / PowerShell 7 |
| Node / pnpm | v24.13.0 / 10.28.2 |
| CPU / 内存 | AMD Ryzen 9 7950X（16C/32T）/ 31.2 GiB |
| 原生 addon | `build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node`，导出 `countTokens`，`Object.keys(natives).length === 183`，`Encoding` 11 项 |
| 计时方法 | 预热 1 次后连续 3 次取中位数；session/worker 为多次中位数；不启用 GC 强制 |

### 1.3 明确口径

- 「当前 token 估算」= `src/shared/ai/tokenCore.estimateTextTokens`（CJK 1 token/字、其余 4 字符/token，纯 JS 单遍扫描），经 `src/main/utils/aiRuntime/core/tokenCounterCore.countTextTokensApprox` 与 `chatContextCore.estimateTextTokens` 落地。
- 「未来 native」= `pi-natives.countTokens(text, Encoding.O200kBase)`。
- 「当前压缩路径」= 单窗 60,000 字符渲染 + 头部截断 + CJK 估算（`HISTORY_SUMMARY_INPUT_MAX_CHARS`）。
- 「折叠路径」= 按 `phase11-deep-05` 公式模拟：`summaryInputBudget = floor(0.8*200000) - 16384 = 143616`，逐条计量按预算在消息边界切窗。

---

## 2. 现有入口盘点

| 入口 | 命令 | 覆盖 | 可离线 | 备注 |
|---|---|---|---|---|
| perf-calibration | `pnpm perf:calibrate --profile small` | RPC / 会话索引同步与检索 / LSP | 是 | 本轮已跑，作 session 基线 |
| omp-baseline | `pnpm omp:baseline` | 真实 IDE + longtask/tools/subagent/wait/browser/compaction | 否 | 需 Electron + 真实模型；产出压缩端到端耗时，不适合无网络基线 |
| perf smoke | `pnpm test:perf:smoke` | perfBudget、shell、sessionIndex、usageJournal、browserRelay | 是 | 断言式冒烟，不出中位数报告 |
| sessionIndex smoke | `src/main/utils/aiRuntime/ide/session/__tests__/sessionIndexPerfSmoke.test.ts` | 会话索引同步/检索 | 是 | 与 perf-calibration index 探针同源 |
| forgeDiffPerf | `src/main/utils/aiRuntime/ide/chat/__tests__/forgeDiffPerf.test.ts` | 10k 文件 diff 解析 | 是 | 特例，不默认纳入 jest |
| token/压缩/worker 微基准 | 无 | — | — | **无基线入口**，本轮用临时脚本补齐 |

结论：**session 侧有现成入口**（perf-calibration / index smoke）；**token 估算、压缩预处理、worker 冷启动没有可复用入口**，必须临时脚本采集。omp-baseline 的 compaction 场景只能给出端到端（含 provider）观测，不能替代本地预处理基线。

---

## 3. 压缩基线

### 3.1 命令

```powershell
node C:\Users\1\AppData\Local\Temp\opencode\r4-08-token-compact.ts   # 经 tsx 执行
```

脚本复刻 deep-05 的预算公式与 `packSummaryWindow` 语义（逐条计量、消息边界切窗、itemTokens 跨窗复用），序列化为 `join('\n\n')`。历史消息为确定性生成的中文+英文+代码混合文本（每条约 325 字符）。

### 3.2 结果（预算 143,616 token）

| 历史条数 | 总字符 | CJK 估算 token | 当前路径耗时 | 折叠 CJK 耗时 | 窗口数 | 折叠 native 耗时 |
|---:|---:|---:|---:|---:|---:|---:|
| 200 | 65,064 | 23,566 | 0.78 ms | 0.80 ms | 1（快路径） | 3.23 ms |
| 1,000 | 319,490 | 116,372 | 0.97 ms | 3.70 ms | 1（快路径） | 15.62 ms |
| 4,000 | 1,298,983 | 470,746 | 1.72 ms | 14.55 ms | 4 | 67.19 ms |
| 6,000 | 1,947,596 | 705,899 | 1.76 ms | 24.23 ms | 5 | 100.95 ms |
| 12,000 | 3,880,003 | 1,408,001 | 5.82 ms | 50.01 ms | 10 | 192.65 ms |

观察：

- 690K 触发阈值对应约 5,800~6,000 条混合历史。**折叠真正发生的区间是「单窗超过 143,616 token」**，约 4,000 条以上；低于该规模走单窗快路径，本地成本与当前路径同量级（<1 ms 到 ~4 ms）。
- 折叠路径的本地预处理随窗口数近似线性：6,000 条 5 窗 24 ms（CJK），12,000 条 10 窗 50 ms。相对当前路径看似 10x，但当前路径在 4,000 条时已把头尾以外的历史直接截断（信息损失），**耗时不可直接对比**；正确口径是「折叠 vs 截断」的质量差异。
- 折叠路径若每条都调 native `countTokens`，6,000 条需 ~101 ms，是 CJK 的 ~4.2x；原因是 native 单次调用固定开销（约 4 µs）在短消息上被放大。**折叠计量应继续使用轻量 CJK 估算，或仅在单窗快路径做一次 native 精确校验，不可逐条 native。**
- 逐条计量结果可跨窗复用（`itemTokens`），总调用次数 = 历史条数，不随窗口数增长；这是控制「分窗折叠增加调用次数」的关键。

### 3.3 风险量化

- 若实现时每个窗口都重新从 `start` 起逐条计量（未复用 `itemTokens`），调用次数会退化到 `窗口数 × 平均窗口条数`，6,000 条、5 窗约 5x 放大，本地耗时可从 24 ms 升到 100 ms+。
- 每窗一次序列化 + `join` 在 12,000 条时为 3.88 MB 字符串，单次分配可接受；但快路径「先整段序列化再判断」会在超大历史先付出 O(总字符) 的内存与拷贝，建议沿用 deep-05 的「预算字节上界先短路」。

---

## 4. token 基线

### 4.1 混合长文本（CJK 近似 vs native o200k）

| 语料 | 字符 / 字节 | CJK 耗时 | CJK token | native 耗时 | native token | CJK/native 耗时 | CJK/native 计数 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 64 KB | 39,913 / 65,725 | 0.56 ms | 17,507 | 0.91 ms | 19,120 | 0.62x | 0.92x |
| 256 KB | 159,318 / 262,350 | 2.17 ms | 69,881 | 3.62 ms | 76,320 | 0.60x | 0.92x |
| 1 MB | 636,938 / 1,048,850 | 9.95 ms | 279,376 | 14.89 ms | 305,120 | 0.67x | 0.92x |

### 4.2 短消息高频（20,000 次，195 字符）

| 实现 | 总耗时 | 单次 | 相对 |
|---|---:|---:|---:|
| CJK 近似 | 36.00 ms | 1.80 µs | 1.00x |
| native o200k | 84.42 ms | 4.22 µs | 0.43x（native 慢 2.3x） |

### 4.3 计数偏差（分语料，500KB 级）

| 语料 | CJK 估算 | native o200k | cl100k | CJK/o200k |
|---|---:|---:|---:|---:|
| 纯中文 | 3,850 | 3,400 | 4,400 | 1.13x（高估） |
| 纯英文 | 4,500 | 4,001 | 4,001 | 1.12x（高估） |
| 纯代码 | 5,600 | 9,200 | 9,200 | **0.61x（严重低估）** |
| 混合 | 7,275 | 6,601 | 7,801 | 1.10x |

关键结论：

- **native 不是「更快」，只是「更准」**：当前 CJK 近似是纯 JS 单遍扫描，在纯计数上比 native 快 1.5~2.3x（1 MB 快约 5 ms，单次短消息快约 2.4 µs）。R3-10 的「native 3.4x」是与 `gpt-tokenizer` 对比，不是与当前 CJK 对比，不能直接套用。
- **准确性风险在代码与结构化文本**：CJK 启发式对代码只有 native 的 0.61x，即压缩预算按 4 字符/token 算会**低估 39%**，导致压缩触发偏晚、请求可能 400。中文/英文散文则高估约 10%~13%，触发偏早、成本略增。
- 推荐：**压缩触发与预算边界用 native 精确计数（1 MB 仅 ~15 ms），高频状态栏/估算条继续用 CJK 近似**；不要全量替换，也不要逐条 native（见 3.2）。
- addon 冷加载：子进程内 `require` 约 4.4~5.9 ms，首次 `countTokens` 约 10~24 ms（分词器懒初始化），整进程 ~50~72 ms。应在启动后异步预热或首个压缩请求时懒加载，避免阻塞首屏。

---

## 5. session 基线

### 5.1 现成入口（perf-calibration small）

```powershell
pnpm perf:calibrate --profile small
```

实测（100 会话文件 / 800 消息，真实 JSONL 写入 + node:sqlite 索引）：

| 指标 | 样本 | P50 | P95 | P99 | 生产阈值 | 结论 |
|---|---:|---:|---:|---:|---:|---|
| index.sync.small | 20 | 141.72 ms | 158.06 ms | 187.74 ms | 1500 ms | keep |
| index.search.small | 200 | 0.477 ms | 0.686 ms | 0.776 ms | 1500 ms | keep |
| rpc.normal | 120 | 0.001 ms | 0.002 ms | 0.010 ms | 120 ms | keep |
| lsp.hover | 160 | 0.005 ms | 0.012 ms | 0.048 ms | 300 ms | keep |

### 5.2 单会话加载 / 解析（临时脚本）

```powershell
tsx C:\Users\1\AppData\Local\Temp\opencode\r4-08-session.ts
```

调用 `loadSessionMessagesReadOnly`（全量解析）与 `loadSessionMessagesPage(limit=50)`：

| 消息数 | 文件字节 | 全量加载 | 吞吐 | 分页 50 |
|---:|---:|---:|---:|---:|
| 100 | 37,548 | 0.69 ms | 53 KB/ms | 1.92 ms |
| 1,000 | 383,899 | 2.96 ms | 127 KB/ms | 4.08 ms |
| 5,000 | 1,937,899 | 12.55 ms | 151 KB/ms | 12.63 ms |

观察：单会话全量解析近似线性，5,000 条 / 1.9 MB 约 12.55 ms；分页在小文件上因游标/视图开销反而略高于全量，大文件持平。**session 加载在压缩链中不是瓶颈**；主要成本在首次索引同步（141 ms/100 文件），且已被 1500 ms 阈值覆盖。

---

## 6. worker 基线

### 6.1 离线可测部分（raw worker_threads）

```powershell
node C:\Users\1\AppData\Local\Temp\opencode\r4-08-worker.cjs
```

| 场景 | 中位数 | 8 次范围 |
|---|---:|---|
| 空模块 worker 启动 + 就绪握手 | 16.73 ms | 15.78~18.15 ms |
| 加载 path/os/crypto 后握手 | 18.02 ms | 17.34~19.17 ms |

### 6.2 真实子代理 worker（无离线入口）

- `subagentWorkerNodeHandle.createNodeSubagentWorkerHandle` 依赖 `electron.app.getPath('userData')`，并加载 `subagentWorkerEntry` 的完整模块图；**没有可在纯 Node 下运行的独立入口**。
- 仓库现有冒烟 `subagentWorkerHost.smoke.test.ts` 通过 jest 模拟 `node:worker_threads`，验证握手/超时/错误往返，但不产出耗时统计，不能作为性能基线。
- 建议：在 Electron 调试实例内新增一次性探针，记录 `createNodeSubagentWorkerHandle` 的 start→`WORKER_RPC_READY_EVENT` 时间；当前只以 raw worker 16.7~18.0 ms 作为「线程与消息通道下限」，真实入口预计在此基础上增加模块加载（数十毫秒级），需实机确认。

---

## 7. 验收阈值（改动后）

| 项 | 基线 | 阈值 | 说明 |
|---|---|---|---|
| 单窗快路径本地预处理（历史 ≤ 143,616 token） | 0.78~0.97 ms（200~1,000 条） | **≤ 1.2x 基线** | 快路径应保持一次序列化 + 一次预算判定，不得逐条重复计量 |
| 折叠路径本地预处理（6,000 条 / 705,899 token / 5 窗） | 24.23 ms（CJK 计量） | **≤ 35 ms（约 1.4x）** | 仅本地 CPU，不含 provider；必须在主进程/worker，不得在渲染线程同步执行 |
| 折叠路径窗口数 | 5 窗 @ 6,000 条 | **窗口数与 token 总量线性，不出现 O(n²) 计量** | 监控 `countTokens` 调用次数 ≈ 历史条数 |
| native token 命中后估算耗时 | CJK 1 MB 9.95 ms / 短消息 1.80 µs | **≤ 2.5x CJK 绝对耗时，且 1 MB ≤ 40 ms** | 允许 native 较慢，换取代码场景 +39% 准确度；禁止热路径逐条 native |
| native 计数准确度 | 代码场景 CJK 0.61x | **代码/混合语料偏差 ≤ ±10%** | 以 native o200k 为基准；散文场景 CJK 已有 +10~13% 高估可保留 |
| retainedPrompts 计量 | 无基线入口 | **候选筛选 + 预算裁剪 ≤ 5 ms（64K token 预算、≤10,000 条）** | 需在实现后补测；`ceil(len/4)` 与 CJK 口径应统一 |
| session 全量加载 | 5,000 条 12.55 ms | **≤ 1.2x 基线（15 ms）** | 压缩新增字段为可选加法，不应改变解析复杂度 |
| index 全量同步 | P50 141.72 ms | **≤ 1.2x 基线（≤170 ms）** | 复用 perf-calibration small 回归 |
| worker 就绪握手 | raw 16.73 ms | **真实入口 ≤ 250 ms（含 ELECTRON 模块图）**，握手超时仍为 10,000 ms | 目前无真实入口数字，需实机补测；raw 基线仅作下限 |
| 压缩端到端（含 provider） | omp-baseline compaction 场景 | **P95 不高于本轮 omp-baseline 基线 1.2x** | 需在有模型环境单独跑；本轮未测 |

阈值原则：**本地 CPU 类改动看相对倍数（1.2x~1.4x）**；**准确度类改动看绝对偏差（±10%）**；**provider 相关只看端到端 P95 且单独环境复测**。所有绝对值不跨机型当 SLA。

---

## 8. 风险

| 风险 | 证据/量化 | 缓解 |
|---|---|---|
| 分窗折叠增加 `countTokens` 调用次数 | 若不复用 `itemTokens`，6,000 条 5 窗可放大到 5x（24 ms→100 ms+）；逐条 native 约 101 ms | 逐条计量缓存跨窗复用；折叠预算用 CJK，单窗快路径再用 native 校验 |
| retained token 计量口径分叉 | retained 用 `ceil(len/4)`，摘要预算用 CJK 加权；代码文本两者可差 39% | retained 与摘要共用同一 `countTokens` 注入；预算裁剪后记录 `usedTokens` 便于断言 |
| CJK 近似低估代码 token | 纯代码 CJK/o200k = 0.61x，压缩触发偏晚，存在 400 风险 | 触发阈值/预算边界改 native 精确计数；保留 0.8 窗口折扣与溢出减半兜底 |
| native 计数比 CJK 慢 | 1 MB 14.89 ms vs 9.95 ms；短消息 4.22 µs vs 1.80 µs | 只用于低频预算判定；状态栏/估算条继续 CJK；addon 懒加载 + 单例 |
| addon 首次加载 | 冷 `require` 4.4~5.9 ms，首次 tokenize 10~24 ms，整进程 50~72 ms | 启动后空闲预热；失败 fail-loud 回退 CJK |
| 大结果集 N-API 编组 | R3-10：grep content 24,441 匹配时 native 仅 1.81x，heap +4.26 MB | 压缩/工具链默认 `count`/`filesWithMatches` 或 `maxCount` 分页 |
| 折叠路径阻塞 UI | 6,000 条 CJK 24 ms、12,000 条 50 ms；native 逐条可达 193 ms | 折叠在主进程或 worker 执行；渲染层只消费结果并显示 loading |
| 快路径整段序列化内存 | 12,000 条 join 产生 3.88 MB 字符串 | 先用字节上界短路；超大历史直接进入折叠，不先整段拼接 |
| 测量环境单一 | Windows + 7950X，文件在 OS 缓存 | 以中位数与相对倍数判定；目标机型复测 |
| 真实 worker 无离线入口 | 依赖 Electron `app` 与完整模块图 | 在调试实例补一次性启动探针；raw 16.7 ms 仅作下限 |
| session 新增字段解析成本 | 5,000 条 12.55 ms，新增可选字段不影响复杂度 | 旧数据缺字段零漂移；解析保持单遍；超 2 MB 载荷丢弃 |
| 端到端压缩未含 provider | omp-baseline compaction 需模型，本轮未跑 | 有模型环境补跑，单独记录 provider P50/P95，不与本地基线混谈 |
