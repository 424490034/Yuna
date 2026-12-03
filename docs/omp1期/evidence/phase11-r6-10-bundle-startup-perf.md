# 第十一期第六轮 R6-10：包体、冷启动、worker 启动、addon 加载与性能回归门禁

> 性质：只读测量与门禁设计。本轮未修改业务代码，未执行构建/打包，未长时间运行应用。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`），目标 `v19.4.0`（`b28a3d93`）；`v19.4.1` 未发版。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`，当前 worker 引擎 `19.2.1`（`build/ide/dist/engine-version.json`）。
> 证据口径：`文件:行号` 为静态定位；JSON 证据用「文件#字段路径」；标注「实测」的为本次秒级只读命令或既有产物元数据；其余为估算，必须由门禁实测校准。

---

## 1. 结论摘要

1. **当前 19.2.1 包体基线完整可复用**：安装包 `Yuna_Setup_0.0.5.exe` 830,246,359 B（约 791.8 MiB），`app.asar` 968,072,222 B，解包目录 3,038,997,807 B，`resources/ide` 209,549,465 B，其中 worker JS 52,771,478 B、natives vendor 156,777,987 B、平台 addon 155,072,512 B。证据来自 `release/build/win-unpacked/**` 与 `build/ide/dist/**` 现有产物。
2. **19.2.1→19.4.0 体积增量主要来自平台 addon**：`@oh-my-pi/pi-natives-win32-x64` 解包体积 155,774,462 B→164,181,796 B（**+8,407,334 B，+5.40%**，npm `dist.unpackedSize` 实测）；`pi-natives` 主包 1,003,525 B→891,021 B（−112,504 B）。natives vendor 净增约 **+8,294,830 B（+7.91 MiB，+5.29%）**。
3. **worker JS 与 app.asar 不应显著增长**：`pi-coding-agent` 解包体积 62,754,134 B→62,091,720 B（−662,414 B，−1.06%）；`packages/ai/src/prompts` 1,379,974 B→50 B（移除 1,363,651 B 的 perturbation-pool 资源）；prompt `.md` 净 +22,388 B。zod4 解包 +2,554,748 B、react/react-dom +755,278 B、otel 净约 −520,756 B，但 worker 经 bun tree-shaking，不能线性相加。**引擎不在 `app.asar` 内**，asar 增量应接近 0；worker JS 估算中心约 **−0.5 MiB**，区间 **−2.5~+2.0 MiB**。
4. **冷启动主路径不应受引擎升级影响**：worker 为懒建（`docs/omp1期/evidence/omp-phase9-fifth-eight-track-performance.md:26`），addon 也按需加载（`phase11-r4-08-perf-compression.md:116,203`）。若启动期不 eager 预加载 worker/addon，冷启动到可交互的引擎增量应接近 0；但 prompt 净 +3,745 字符 / +936 tokens 会把本地组装与首 token 略微抬高（估算 <1%）。
5. **启动/内存/真实 worker 基线仍缺失**：现有 JSON 只覆盖 TTFT、token、缓存与场景耗时（`omp-baseline-full.json`、`omp-baseline-metrics-smoke.json`），没有 window-visible、first-paint、first-input、RSS/峰值内存、真实 worker ready 的持久化基线；主进程 `startup` 看门狗只有内存样本（`src/main/main.ts:1006-1011`、`src/main/main.ts:1266-1269`、`src/main/utils/aiRuntime/perf/perfWatchdogRuntime.ts:69-75`），未导出为 RPC/JSON。
6. **门禁结论**：包体类用「同机相对倍数 + 绝对上限」双约束；启动类用 P95/中位数与相对倍数；压缩/session/index 直接沿用 R4-08 阈值；worker/addon 以 R4-08 的 raw 16.73 ms 与 addon 50~72 ms 为下限，真实入口硬上限 250 ms/500 ms。**指标 25 项，阈值条目 28 条，缺失基线 12 项（10 完全缺失 + 2 部分可派生）。**

---

## 2. 指标体系

> 方向：↑ 越大越差（需控制上限），↓ 越大越好（需防下降）。「状态」指是否存在可直接复用的数值基线。

### 2.1 包体与产物（7）

| ID | 指标 | 定义 / 测量点 | 单位 | 方向 | 状态 |
|---|---|---|---|---|---|
| M01 | 安装包体积 | `release/build/Yuna_Setup_<ver>.exe` 字节数 | B / MiB | ↑ | 可复用（19.2.1） |
| M02 | `app.asar` 体积 | `release/build/win-unpacked/resources/app.asar` | B / MiB | ↑ | 可复用 |
| M03 | 解包目录体积 | `release/build/win-unpacked` 全文件合计 | B / MiB | ↑ | 可复用 |
| M04 | worker JS 体积 | `build/ide/dist/ide-tool-worker.js` | B / MiB | ↑ | 可复用 |
| M05 | tab worker JS 体积 | `build/ide/dist/ideTabWorkerEntry.js` | B / MiB | ↑ | 可复用 |
| M06 | natives vendor 体积 | `build/ide/vendor/@oh-my-pi/pi-natives` + 平台 leaf | B / MiB | ↑ | 可复用 |
| M07 | prompt/skill 资源体积 | `resources/resources`（打包解包）与 `build/preinstalled-skills` | B / MiB | ↑ | 可复用 |

### 2.2 冷启动与首响应（6）

| ID | 指标 | 定义 / 测量点 | 单位 | 方向 | 状态 |
|---|---|---|---|---|---|
| M08 | window-visible | 进程启动到窗口 `show` / `ready-to-show` 可观测 | ms | ↑ | **缺失** |
| M09 | IDE first-paint | 渲染层首次绘制（CDP `Page.loadEventFired` / paint timing） | ms | ↑ | **缺失** |
| M10 | 首帧可交互 | first-input / renderer mount 到 `AppMainWorkspace` 可操作 | ms | ↑ | **缺失** |
| M11 | 后端关键链路就绪 | `announceBackendReady` 与 `recordStartupPerfSample(process.uptime()*1000)` | ms | ↑ | **部分**（有埋点无落盘） |
| M12 | 本地首 token | assemble + contextBuild + tokenize + send.dispatch（不含 provider） | ms | ↑ | **部分**（可从冷启动分项派生） |
| M13 | provider TTFT | 端到端首 token，`chat:latencyMetrics.ttftMs` | ms | ↑ | 可复用（omp-baseline） |

### 2.3 worker 与 addon（5）

| ID | 指标 | 定义 / 测量点 | 单位 | 方向 | 状态 |
|---|---|---|---|---|---|
| M14 | worker 冷启动到 ready | spawn `ide-tool-worker.js` 到 `{type:'ready'}` 帧 | ms | ↑ | **缺失**（仅 raw 下限 16.73 ms） |
| M15 | worker ping RTT | ready 后 `ping`→`ok` 往返 | ms | ↑ | **缺失** |
| M16 | addon 冷 require | `require`/`dlopen` `pi_natives.*.node` | ms | ↑ | 可复用（4.4~5.9 ms） |
| M17 | addon 首次分词 | 首次 `countTokens` / 分词器懒初始化 | ms | ↑ | 可复用（10~24 ms） |
| M18 | addon 整进程可用 | 进程启动到 addon 可用 | ms | ↑ | 可复用（50~72 ms） |

### 2.4 资源与内存（4）

| ID | 指标 | 定义 / 测量点 | 单位 | 方向 | 状态 |
|---|---|---|---|---|---|
| M19 | 主进程启动峰值 RSS | 启动期每 100 ms 采样 `app.getAppMetrics()` / `process.memoryUsage()` | B / MiB | ↑ | **缺失** |
| M20 | worker 峰值 RSS | worker 生命周期每 100 ms 采样 | B / MiB | ↑ | **缺失** |
| M21 | 稳态主进程 RSS | 固定 6 轮会话后采样 | B / MiB | ↑ | **缺失** |
| M22 | activeHandles/句柄数 | `process._getActiveHandles().length` 或看门狗 handles | count | ↑ | **缺失**（有阈值无基线） |

### 2.5 回归衔接（3）

| ID | 指标 | 定义 / 测量点 | 单位 | 方向 | 状态 |
|---|---|---|---|---|---|
| M23 | 压缩本地预处理 | 单窗快路径与分窗折叠路径（CJK 计量） | ms | ↑ | 可复用（R4-08） |
| M24 | session 加载 / index 同步 | `loadSessionMessagesReadOnly` 与 `index.sync` | ms | ↑ | 可复用（R4-08/perf-calibration） |
| M25 | 流式帧 / 长任务 | renderer p95 frame、>100 ms longtask | ms | ↑ | **缺失**（仅有预算，无基线） |

**指标合计：25 项。**

---

## 3. 现有基线盘点

### 3.1 包体与产物（19.2.1，实测产物元数据）

| 项 | 实测值 | 证据 |
|---|---:|---|
| 安装包 `Yuna_Setup_0.0.5.exe` | 830,246,359 B（791.8 MiB） | `release/build/Yuna_Setup_0.0.5.exe` |
| `app.asar` | 968,072,222 B（923.2 MiB） | `release/build/win-unpacked/resources/app.asar` |
| 解包目录 `win-unpacked` | 3,038,997,807 B（2,898.2 MiB） | `release/build/win-unpacked` 全文件合计 |
| `resources` | 2,664,958,188 B（2,541.5 MiB） | `release/build/win-unpacked/resources` |
| `resources/ide` | 209,549,465 B（199.8 MiB） | `release/build/win-unpacked/resources/ide` |
| `ide-tool-worker.js` | 34,253,911 B（32.67 MiB） | `build/ide/dist/ide-tool-worker.js`；`omp-p3-01-worker-staging.json:23-26` |
| `ideTabWorkerEntry.js` | 16,934,547 B（16.15 MiB） | `build/ide/dist/ideTabWorkerEntry.js` |
| `perturbation-pool.json-*.txt` | 1,363,651 B（1.30 MiB） | `build/ide/dist/perturbation-pool.json-4gjsg435.txt` |
| `CHANGELOG-*.md` | 219,228 B | `build/ide/dist/CHANGELOG-tc7v6ye7.md` |
| natives vendor 合计 | 156,777,987 B（149.5 MiB） | `build/ide/vendor/@oh-my-pi` |
| `pi-natives` 主包 | 1,003,525 B | `build/ide/vendor/@oh-my-pi/pi-natives` |
| `pi-natives-win32-x64` leaf | 155,774,462 B（148.6 MiB） | `build/ide/vendor/@oh-my-pi/pi-natives-win32-x64` |
| 平台 addon `.node` | 155,072,512 B（147.9 MiB） | `build/ide/vendor/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node` |
| `resources/resources`（prompt/skill/team） | 27,098,628 B（25.84 MiB） | `release/build/win-unpacked/resources/resources` |
| `build/preinstalled-skills` | 22,493,786 B（21.45 MiB） | `build/preinstalled-skills` |
| `resources/bin` | 81,455,276 B（77.68 MiB） | `release/build/win-unpacked/resources/bin` |
| `resources/binaries` | 256,430,700 B（244.55 MiB） | `release/build/win-unpacked/resources/binaries` |
| `resources/openclaw` | 281,853,179 B（268.80 MiB） | `release/build/win-unpacked/resources/openclaw` |
| `app.asar.unpacked` | 527,578,718 B（503.14 MiB） | `release/build/win-unpacked/resources/app.asar.unpacked` |

> 版本一致性：当前 `build/ide/dist/engine-version.json` 与 `release/build/win-unpacked/resources/ide/engine-version.json` 均为 `19.2.1`，因此上述包体可作为 19.2.1 基线。

### 3.2 启动 / worker / 内存（可复用与缺失）

| 指标 | 现有值 | 证据 | 判定 |
|---|---:|---|---|
| 冷启动端到端（单轮 OK） | 13,261 ms | `ide-kernel-latency-cache.md:9-24` | 仅端到端含 provider，非 window-visible |
| request span | 8,625 ms | `ide-kernel-latency-cache.md:13` | provider 相关 |
| assemble（42 tools） | 896 ms | `ide-kernel-latency-cache.md:15` | 可作 M12 分项 |
| contextBuild | 133 ms | `ide-kernel-latency-cache.md:17` | 可作 M12 分项 |
| tokenize prefix | 132 ms | `ide-kernel-latency-cache.md:18` | 可作 M12 分项 |
| 第二轮端到端 | 13,449 ms | `ide-kernel-latency-cache.md:28-37` | provider 相关 |
| provider TTFT（longtask） | P50 4,354 ms / P95 14,552 ms | `omp-baseline-full.json#scenarios[longtask].latency` | 可复用 |
| provider TTFT（compaction） | P50 5,614 ms | `omp-baseline-full.json#scenarios[compaction].latency` | 可复用 |
| 全会话 duration | P50 5,786 ms / P95 27,889 ms | `omp-baseline-full.json#totals.latency` | 可复用 |
| token 短文本 20,000 次 | CJK 36.00 ms / native 84.42 ms | `phase11-r4-08-perf-compression.md:95-100` | 可复用 |
| 折叠路径 6,000 条 / 5 窗 | 24.23 ms（CJK） | `phase11-r4-08-perf-compression.md:61-69` | 可复用 |
| 单窗快路径 200~1,000 条 | 0.78~0.97 ms | `phase11-r4-08-perf-compression.md:63-69` | 可复用 |
| session 全量加载 5,000 条 | 12.55 ms | `phase11-r4-08-perf-compression.md:145-149` | 可复用 |
| index 全量同步 small | P50 141.72 ms / P95 158.06 ms | `phase11-r4-08-perf-compression.md:128-135` | 可复用 |
| raw worker 启动+握手 | 16.73 ms（范围 15.78~18.15） | `phase11-r4-08-perf-compression.md:159-166` | 仅下限 |
| addon `require` 冷加载 | 4.4~5.9 ms | `phase11-r4-08-perf-compression.md:116` | 可复用 |
| addon 首次 `countTokens` | 10~24 ms | 同上 | 可复用 |
| addon 整进程 | 50~72 ms | 同上 | 可复用 |
| window-visible / first-paint / first-input | 无持久化值 | `omp-phase9-fifth-eight-track-performance.md:51-54` 仅给预算 | **缺失** |
| 主进程 heap/RSS、handles | 无持久化值 | `omp-phase9-fifth-eight-track-performance.md:384` 明确「基线 JSON 无内存/句柄/长任务」 | **缺失** |
| 真实 worker ready / ping RTT | 无持久化值 | `phase11-r4-08-perf-compression.md:168-172` 无离线入口 | **缺失** |
| 流式帧 p95 / longtask | 无持久化值 | `omp-phase9-fifth-eight-track-performance.md:349-351` 仅给预算 | **缺失** |

### 3.3 既有 JSON 可直接复用的字段

| JSON | 可复用字段 | 用途 |
|---|---|---|
| `docs/omp1期/evidence/omp-baseline-full.json` | `scenarios[*].latency.durationP50Ms/P95Ms`、`ttftP50Ms/ttftP95Ms`、`usage.*`、`totals.latency` | M13 provider TTFT、端到端压缩 P95 |
| `docs/omp1期/evidence/omp-baseline-after-x4*.json` | 同上 | 多轮重复样本，用于判断 provider 噪声 |
| `docs/omp1期/evidence/omp-baseline-metrics-smoke.json` | `scenarios[0].latency.ttftP50Ms/P95Ms` | 低样本冒烟 |
| `docs/omp1期/evidence/omp-p3-01-worker-staging.json` | `stages[build].detail`（32.67 MB）、`stages[handshake]`、`stages[native-call]` | M04、M14/M16 的握手与 native 探针证据 |
| `docs/omp1期/evidence/phase11-r4-08-perf-compression.md` | 折叠/快路径/session/index/worker/addon 表格 | M12/M14/M16/M17/M18/M23/M24 |
| `docs/omp1期/evidence/phase11-r3-10-perf-baseline.md` | diff/token/grep/glob 倍数与内存 | 正确性下限（见 §6） |
| `docs/omp1期/evidence/ide-kernel-latency-cache.md` | 冷启动分项（assemble/contextBuild/tokenize） | M12 部分派生 |
| `docs/omp1期/evidence/omp-phase9-fifth-eight-track-performance.md` | 启动预算、流式预算、埋点缺口 | M08~M10、M25 的目标值 |

### 3.4 缺失基线汇总

- **完全缺失（10）**：M08 window-visible、M09 first-paint、M10 first-input、M14 真实 worker ready、M15 worker ping RTT、M19 主进程启动峰值 RSS、M20 worker 峰值 RSS、M21 稳态主进程 RSS、M22 handles、M25 流式帧/longtask。
- **部分可派生（2）**：M11 后端关键链路就绪（有 `recordStartupPerfSample` 内存样本，未落盘/未导出：`src/main/main.ts:1006-1011`、`src/main/main.ts:1266-1269`、`src/main/utils/aiRuntime/perf/perfWatchdogRuntime.ts:69-75`）；M12 本地首 token（可从 `ide-kernel-latency-cache.md` 的 assemble 896 ms + contextBuild 133 ms + tokenize 132 ms + send.entry 195 ms 派生约 1.36 s，但不是独立口径）。
- **合计缺失：12 项。**

---

## 4. 增量估算（19.2.1→19.4.0）

### 4.1 估算方法与证据

1. **npm registry 元数据**（本机秒级只读）：`npm view <pkg>@<ver> dist.unpackedSize dist.fileCount`，取同包两版本差值。
2. **上游 git 树字节**：`git -C D:\code\oh-my-pi ls-tree -r -l v19.2.1|v19.4.0 -- <path>`，对 prompt/资源做逐文件求和。
3. **下游既有产物分母**：`build/ide/dist`、`build/ide/vendor`、`release/build/win-unpacked`。
4. **tree-shaking 修正**：worker 由 `bun build --target=bun` 打包（`scripts/bundle-ide-tool.mjs:212-230`），npm 解包体积不能线性相加，故对 JS 类给区间与置信度，而不是单点。
5. **不确定度来源**：tree-shaking、bun 版本、是否包含 react/otel 子集、addon 压缩/MMap、NSIS 压缩率、平台差异。

### 4.2 逐项增量

| 来源 | 19.2.1 | 19.4.0 | 增量 | 证据 / 说明 | 不确定度 |
|---|---:|---:|---:|---|---|
| `pi-coding-agent` 解包 | 62,754,134 B | 62,091,720 B | **−662,414 B（−1.06%）** | npm `dist.unpackedSize` 实测 | 低 |
| `pi-natives` 主包 | 1,003,525 B | 891,021 B | **−112,504 B（−11.21%）** | 同上 | 低 |
| `pi-natives-win32-x64` leaf | 155,774,462 B | 164,181,796 B | **+8,407,334 B（+5.40%）** | 同上；19.4.0 仍为 `pi_natives.win32-x64-baseline.node`（`phase11-r4-09-cross-platform.md:24-31`） | 低 |
| natives vendor 合计 | 156,777,987 B | 165,072,817 B | **+8,294,830 B（+7.91 MiB，+5.29%）** | 主包 + leaf 求和 | 低 |
| 引擎 prompt 资源 | 1,379,974 B | 50 B | **−1,379,924 B（−1.32 MiB）** | `packages/ai/src/prompts` `git ls-tree`；perturbation-pool 1,363,651 B 被移除（`phase11-r5-02-prompts.md:34-42`） | 低（字节） |
| prompt `.md` 变更 | — | — | **+22,388 B（+5.82%）** | `packages/coding-agent/src/prompts` 384,557→406,945 B，313→325 文件 | 低 |
| prompt 文本净增 | — | — | **+3,745 字符 / +936 tokens** | `phase11-r5-02-prompts.md:12-16` | 低 |
| zod 3→4 | 3,594,196 B | 6,148,944 B | **+2,554,748 B（+2.44 MiB）** | npm 实测；worker 只打包使用部分 | 中（tree-shaking） |
| react + react-dom | 7,491,017 B | 8,246,295 B | **+755,278 B（+0.72 MiB）** | react 171,604→178,663、react-dom 7,319,413→8,067,632（npm 实测）；worker 是否使用需确认 | 中 |
| otel 链路 | — | — | **约 −520,756 B（−0.50 MiB）** | api −595,315、core −201,543、sdk-trace-base→sdk-trace +308,266、sdk-trace-node −32,164；依赖图变化 | 中 |
| catalog `models.json` | 1,249,131 B | 1,286,281 B | **+37,150 B（+2.97%）** | `phase11-06-catalog-omptype.md:28-29`；**下游不 vendored**，不进包体 | 低（不适用） |
| 下游 prompt/skill 资源 | 27,098,628 B | 不变 | **0** | `resources/resources` 与 `build/preinstalled-skills` 由本仓维护，不随引擎版本 | 低 |

### 4.3 派生估算

| 产物 | 估算增量 | 方法 | 置信度 |
|---|---:|---|---|
| `ide-tool-worker.js` | **中心 −0.5 MiB；区间 −2.5~+2.0 MiB** | 引擎包 −0.63 MiB + prompt 资源 −1.32 MiB + zod4 tree-shaken 约 +1.5~2.4 MiB + otel −0.2~−0.5 MiB；react 是否入包未定 | 中（约 70% 落区间） |
| `ideTabWorkerEntry.js` | **约 0~+1.0 MiB** | 与主 worker 共享大部分依赖，按主 worker 的 0~50% 估计 | 中低 |
| natives vendor | **+7.91 MiB（+5.29%）** | 主包 + leaf 精确求和 | 高 |
| `resources/ide` 合计 | **约 +7.4 MiB（+3.7%）** | natives + worker JS 中心值 | 中 |
| `app.asar` | **≈ 0**（引擎不在 asar；仅本仓代码其他轨变更另计） | `package.json:740-759` 只收 `dist/**`、`dist-electron/**`；worker/natives 走 `extraResources`（`package.json:957-964`） | 高 |
| 解包目录 | **约 +7.4 MiB（+0.26%）** | 2,898.2 MiB + 7.4 MiB | 中 |
| 安装包 exe | **约 +3~+8 MiB（+0.4%~+1.0%）** | 未压缩 +7.4 MiB 经 NSIS LZMA 压缩，中心 +5 MiB | 中低（±4 MiB） |

### 4.4 启动增量估算

| 指标 | 估算增量 | 依据 | 不确定度 |
|---|---:|---|---|
| window-visible / first-paint / first-input | **≈ 0** | worker 懒建（`omp-phase9-fifth-eight-track-performance.md:26`）；addon 懒加载（`phase11-r4-08-perf-compression.md:116,203`）；引擎不进入主进程启动同步链 | 中（若 19.4.0 新增启动期 eager 预热则失效） |
| 后端关键链路就绪 | **≈ 0~+20 ms** | 主进程依赖未变；仅版本常量/少量代码 | 中 |
| 本地首 token（assemble/tokenize） | **<1%** | prompt 净 +3,745 字符 / +936 tokens（`phase11-r5-02-prompts.md:13`）；按 native 1 MB 14.89 ms 折算 936 tokens 约 0.05 ms | 低 |
| provider TTFT | **约 +0~+1%** | 输入 token 略增；provider 缓存行为可能变化；以端到端实测为准 | 高（网络/模型噪声） |
| addon `require` | **约 +0~+0.9 ms** | leaf 文件 +5.40%；冷 `require` 4.4~5.9 ms 按大小近似线性 | 中 |
| addon 首次分词 / 整进程 | **约 +0~+10%** | 首次 10~24 ms、整进程 50~72 ms；算法变化未知 | 中高 |
| worker ready（真实入口） | **约 +0~+50 ms** | 模块图文件数 5,246→5,310（+64），包体略小；raw 下限 16.73 ms | 中高 |

---

## 5. 回归门禁设计

### 5.1 原则

1. **同机相对基线为主，绝对值为辅**：所有毫秒值不跨机型当 SLA；绝对值只用于「明显异常」兜底。
2. **包体是确定性指标**：字节数无噪声，1 次测量即可；用「相对倍数 + 绝对上限」双约束。
3. **启动/worker 是噪声指标**：至少 5 次冷启动，丢弃首次（OS 缓存），取中位数与 P95；报告 min/median/max。
4. **provider 指标单独环境**：provider TTFT/压缩端到端只做相对 P95，不与本地 CPU 指标混算；共享 CI 上只告警不硬失败。
5. **基准身份校验**：基线 JSON 必须记录 git commit、OS、CPU、Node/Bun/Electron 版本；机器或版本不一致时先重采基线，禁止跨机器比绝对值。
6. **豁免开关仅用于诊断**：沿用 `YUNA_SKIP_PERF_GATE=1`（`src/main/utils/aiRuntime/perf/perfBudgetCore.ts:11-12,75-77`），发布门禁不得开启。
7. **复用既有判定函数**：阈值判定使用 `evaluatePerfBudget` / `evaluatePerfScaling`（`perfBudgetCore.ts:128-184`），避免另造一套比较逻辑。

### 5.2 阈值表（28 条）

| # | 指标 | 基线（19.2.1） | 阈值 | 判定 |
|---|---|---|---:|---|
| T01 | M01 安装包 | 830,246,359 B | **≤1.025x 且 ≤851 MB**；warn ≥1.01x | 硬/告警 |
| T02 | M02 `app.asar` | 968,072,222 B | **≤1.02x**；warn ≥1.01x | 硬/告警 |
| T03 | M03 解包目录 | 3,038,997,807 B | **≤1.02x** | 硬 |
| T04 | M04 worker JS | 34,253,911 B | **≤1.05x（≤35.97 MB）且绝对 ≤36.0 MB**；warn ≥1.03x | 硬/告警 |
| T05 | M05 tab worker JS | 16,934,547 B | **≤1.05x（≤17.78 MB）** | 硬 |
| T06 | M06 natives vendor | 156,777,987 B | **= Σ npm 期望值 ±1 MiB（19.4.0 约 165.07 MB）且矩阵 `ok=true`** | 硬 |
| T07 | M07 prompt/skill 资源 | 49,592,414 B（`resources/resources` 27,098,628 + `preinstalled-skills` 22,493,786） | **≤1.03x**；warn ≥1.01x | 硬/告警 |
| T08 | M08 window-visible | 缺失 | **P95 ≤2,500 ms 且 ≤1.15x 基线**；硬上限 3,000 ms | 硬 |
| T09 | M09 first-paint | 缺失 | **P95 ≤2,500 ms 且 ≤1.15x 基线**；硬上限 3,000 ms | 硬 |
| T10 | M10 first-input | 缺失 | **P95 ≤2,500 ms 且 ≤1.15x 基线**；硬上限 3,000 ms | 硬 |
| T11 | M11 后端就绪 | 缺失（仅内存样本） | **P95 ≤2,500 ms 且 ≤1.15x 基线**；硬上限 3,000 ms | 硬 |
| T12 | M12 本地首 token | 约 1.36 s（派生） | **P95 ≤1,000 ms 且 ≤1.2x 基线**；硬上限 1,500 ms | 硬 |
| T13 | M13 provider TTFT | longtask P95 14,552 ms | **P95 ≤1.2x 基线**；warn ≥1.1x；独立环境 | 告警/发布硬 |
| T14 | M14 worker ready | raw 16.73 ms（仅下限） | **中位数 ≤250 ms 且 ≤1.5x 真实基线**；硬上限 500 ms | 硬 |
| T15 | M15 worker ping RTT | 缺失 | **P95 ≤50 ms 且 ≤2x 基线**；硬上限 100 ms | 硬 |
| T16 | M16 addon require | 4.4~5.9 ms | **≤1.5x（≤9 ms）且绝对 ≤15 ms** | 硬 |
| T17 | M17 addon 首次分词 | 10~24 ms | **≤1.5x（≤36 ms）且绝对 ≤60 ms** | 硬 |
| T18 | M18 addon 整进程 | 50~72 ms | **≤1.3x（≤94 ms）且绝对 ≤150 ms** | 硬 |
| T19 | M19 主进程启动峰值 RSS | 缺失 | **≤1.15x 基线且硬上限 2.5 GiB**；warn ≥1.10x | 硬/告警 |
| T20 | M20 worker 峰值 RSS | 缺失 | **≤1.2x 基线且硬上限 768 MiB** | 硬 |
| T21 | M21 稳态主进程 RSS | 缺失 | **≤1.2x 基线且硬上限 2.5 GiB** | 硬 |
| T22 | M22 activeHandles | 缺失（阈值 2,048） | **≤2,048 且 ≤1.2x 基线** | 硬 |
| T23 | M23a 压缩快路径 | 0.78~0.97 ms | **≤1.2x 基线（≤1.2 ms）** | 硬 |
| T24 | M23b 压缩折叠路径 | 24.23 ms @6,000 条/5 窗 | **≤35 ms（约 1.4x）**；`countTokens` 调用数 ≈ 历史条数 | 硬 |
| T25 | M24a session 全量加载 | 12.55 ms @5,000 条 | **≤15 ms（≤1.2x）** | 硬 |
| T26 | M24b index 全量同步 | P50 141.72 ms | **P50 ≤170 ms（≤1.2x）** | 硬 |
| T27 | M25a 流式帧 p95 | 缺失 | **p95 frame ≤16.7 ms** | 硬 |
| T28 | M25b longtask | 缺失 | **10 MB 流式 / 5k 行长代码块无 >100 ms longtask** | 硬 |

> T08~T12 的「缺失基线」在首轮门禁中先采基线再启用相对约束；首轮只启用绝对上限（2,500/1,000 ms）。T19~T22 同理，首轮只启用绝对上限，第二轮起启用相对倍数。

### 5.3 采样与噪声处理

| 类别 | 采样次数 | 处理 |
|---|---|---|
| 包体/产物 | 1 次/平台 | 字节精确；打包后读取 exe/asar/目录，不做统计 |
| worker ready/ping/addon | 5 次 | 丢弃第 1 次（冷缓存），取中位数；报告 min/max；失败重试 1 次后仍失败即硬失败 |
| 冷启动 window-visible/first-paint/first-input | 5 次冷启动 | 每次清 `node_modules/.cache/yuna-debug-userdata-omp-baseline`；丢弃第 1 次；中位数 + P95；机器空闲时运行 |
| 内存/RSS | 启动期每 100 ms，会话期每 500 ms | 峰值取 5 次中位数；同时记录 heapUsed/activeHandles |
| 压缩/session/index | 沿用既有 | `perfBudgetCore.bestPerfSync` 多次取最优（`perfBudgetCore.ts:94-120`）；`perf:calibrate small` 20/200/160 样本（`perfCalibrationProfiles.ts:42-49`） |
| provider TTFT | omp-baseline 6 轮 | 取 P50/P95；两次 P95 偏差 >20% 时加采一轮；不纳入本地硬门禁 |
| 噪声过滤 | — | 同机、同 Node/Bun/Electron、同夹具、同工作区；异常值仅当 min 也超限才硬失败 |

### 5.4 失败判定

| 级别 | 条件 | 处置 |
|---|---|---|
| 硬失败 | 任一硬阈值超限；natives 矩阵 `ok=false`；worker 握手/ready 失败；addon 加载失败；`app.asar`/包体绝对上限超限；内存绝对上限超限 | 阻止合并/发版；输出失败项与证据 JSON |
| 告警 | 包体 1.01~1.025x；启动 1.15~1.3x；worker ready 1.5~2x；provider TTFT 1.1~1.2x | 允许合并但记录技术债；下一轮复测 |
| 跳过 | `YUNA_SKIP_PERF_GATE=1` | 仅本地诊断；报告标记 skipped；发布门禁禁止 |
| 基线失效 | 机器/OS/Node/Bun/Electron 与基线不一致 | 先重采基线，不得用旧基线判失败 |

### 5.5 报告格式

建议新增统一 JSON（`schemaVersion: 3`，与 omp-baseline schemaVersion 2 区分），结构：

```jsonc
{
  "schemaVersion": 3,
  "generatedAt": "2026-12-03T00:00:00.000Z",
  "git": { "commit": "<sha>", "branch": "vite" },
  "runtime": {
    "os": "win32", "arch": "x64", "cpu": "<model>",
    "node": "v24.x", "bun": "1.4.5", "electron": "42.x",
    "engineVersion": "19.4.0", "baselineEngineVersion": "19.2.1"
  },
  "bundle": {
    "installerBytes": 0, "asarBytes": 0, "unpackedBytes": 0,
    "workerBytes": 0, "tabWorkerBytes": 0, "nativesBytes": 0, "promptSkillBytes": 0
  },
  "startup": {
    "windowVisible": { "samples": [], "median": 0, "p95": 0 },
    "firstPaint": { "samples": [], "median": 0, "p95": 0 },
    "firstInput": { "samples": [], "median": 0, "p95": 0 },
    "backendReady": { "samples": [], "median": 0, "p95": 0 },
    "localFirstToken": { "samples": [], "median": 0, "p95": 0 }
  },
  "worker": {
    "ready": { "samples": [], "median": 0, "p95": 0 },
    "pingRtt": { "samples": [], "median": 0, "p95": 0 },
    "addonRequireMs": 0, "addonFirstTokenizeMs": 0, "addonProcessMs": 0
  },
  "memory": {
    "mainStartupPeakRss": 0, "workerPeakRss": 0,
    "mainSteadyRss": 0, "activeHandles": 0
  },
  "regression": {
    "compressionFastMs": 0, "compressionFoldMs": 0, "countTokensCalls": 0,
    "sessionLoadMs": 0, "indexSyncP50Ms": 0, "frameP95Ms": 0, "longTasks": 0
  },
  "provider": {
    "ttftP50Ms": 0, "ttftP95Ms": 0, "compactionP95Ms": 0, "environment": "isolated"
  },
  "verdict": { "ok": false, "failures": [], "warnings": [], "skipped": false }
}
```

同时生成同名 `.md` 摘要，格式复用 `perfCalibrationReport.formatCalibrationReport` 的分段风格（`src/main/utils/aiRuntime/perf/calibration/perfCalibrationReport.ts:94-124`）。

### 5.6 脚本落点与命令

建议新增（本轮只设计，不实现）：

```
scripts/omp-perf/bundle-size.ts     # 读取 build/ide/dist、vendor、release/build，输出 bundle 段
scripts/omp-perf/startup-probe.ts   # 复用 scripts/omp-baseline/runtime.ts 启动/等待/CDP，输出 startup/memory 段
scripts/omp-perf/worker-probe.ts    # spawn bun worker，测 ready/ping；调用 addon require/countTokens
scripts/omp-perf/run.ts             # 汇总、比较基线、输出 JSON/MD、设置退出码
scripts/omp-perf/report.ts          # 报告格式化（可复用 perfCalibrationReport）
```

建议 `package.json` scripts：

```jsonc
"perf:baseline": "tsx scripts/omp-perf/run.ts --mode baseline --out docs/omp1期/evidence/omp-perf-baseline.json",
"perf:gate:bundle": "tsx scripts/omp-perf/run.ts --mode bundle --baseline <baseline.json> --out <after.json>",
"perf:gate:worker": "tsx scripts/omp-perf/run.ts --mode worker --runs 5 --baseline <baseline.json> --out <after.json>",
"perf:gate:startup": "tsx scripts/omp-perf/run.ts --mode startup --runs 5 --baseline <baseline.json> --out <after.json>",
"perf:gate": "tsx scripts/omp-perf/run.ts --mode all --baseline <baseline.json> --out <after.json>"
```

命令示例：

```powershell
# 1) 静态包体（秒级，不需要构建）
pnpm perf:gate:bundle -- --baseline docs/omp1期/evidence/omp-perf-baseline-19.2.1.json --out docs/omp1期/evidence/omp-perf-bundle-19.4.0.json

# 2) worker 与 addon（秒级~分钟级）
pnpm perf:gate:worker -- --runs 5 --baseline docs/omp1期/evidence/omp-perf-baseline-19.2.1.json --out docs/omp1期/evidence/omp-perf-worker-19.4.0.json

# 3) 冷启动（分钟级，必须在独立 worktree 起调试实例）
pnpm perf:gate:startup -- --runs 5 --baseline docs/omp1期/evidence/omp-perf-baseline-19.2.1.json --out docs/omp1期/evidence/omp-perf-startup-19.4.0.json

# 4) 汇总判定
pnpm perf:gate -- --baseline docs/omp1期/evidence/omp-perf-baseline-19.2.1.json --out docs/omp1期/evidence/omp-perf-after-19.4.0.json
```

复用既有入口：

```powershell
pnpm perf:calibrate --profile small          # session/index（R4-08 §5）
pnpm test:perf:smoke                         # perfBudget/shell/sessionIndex/usageJournal/browserRelay
pnpm omp:baseline -- --scenarios longtask,compaction   # provider TTFT/压缩端到端（需模型）
pnpm verify:worker-staging -- --version 19.4.0 --no-fallback  # 构建期 native 探针
node scripts/natives-matrix.mjs --root build\ide\vendor --platform win32-x64 --check --json
```

> 启动探针必须遵循 AGENTS worktree 隔离：`pnpm start:debug:ide` 会监视 `src/main/**`，长时调试应在独立 worktree 运行，避免本会话编辑触发重启。

---

## 6. 与 R4-08 的衔接：不得回退的指标

R4-08 已为压缩链与 worker 建立可比基线（`phase11-r4-08-perf-compression.md:176-191`）。引擎升级不得让以下指标回退：

| 不得回退项 | R4-08 基线 | 阈值 | 理由 |
|---|---:|---:|---|
| 单窗快路径本地预处理 | 0.78~0.97 ms（200~1,000 条） | ≤1.2x | 快路径必须保持一次序列化 + 一次预算判定；若 19.4.0 改动 token 入口导致逐条计量，会直接破线 |
| 折叠路径本地预处理 | 24.23 ms @6,000 条 / 705,899 token / 5 窗 | ≤35 ms | 折叠不得在主线程同步执行；不得退化为逐条 native |
| 折叠 `countTokens` 调用次数 | ≈ 历史条数 | 线性，不出现 O(n²) | 逐条计量 `itemTokens` 必须跨窗复用 |
| token 计数准确度 | 代码场景 CJK/o200k = 0.61x；native 为准 | 代码/混合偏差 ≤±10% | 19.4.0 若改 tokenizer 或新增 encoding，必须重验；不得因升级回退到 CJK 近似 |
| session 全量加载 | 12.55 ms @5,000 条 | ≤15 ms | 压缩新增字段不得改变解析复杂度 |
| index 全量同步 | P50 141.72 ms | ≤170 ms | 复用 `perf:calibrate --profile small` |
| worker ready（真实入口） | raw 16.73 ms（仅下限） | 真实入口 ≤250 ms | 19.4.0 模块图文件数 +64、包体略小，不得因此超 250 ms |
| 压缩端到端（含 provider） | omp-baseline compaction P50 5,614 ms | P95 ≤1.2x，独立环境 | provider 指标单独复测，不与本地基线混谈 |

另外，R3-10 的 native 正确性下限也应作为回归前置：diff 语义等价（ASCII/CRLF/中文）、token 计数逐字节一致、grep 计数一致、glob 路径集合一致（`phase11-r3-10-perf-baseline.md:82-85,110,149-156,177-186`）。19.4.0 的平台 addon 增大 8.4 MB，若算法/abi 变化，必须重跑这四项等价性，而不能只看耗时。

渲染侧（R4-08 相邻结论）不得回退：流式 p95 frame <16.7 ms、无 >100 ms longtask、10k 消息切换首屏 <200 ms、5k 行展开 <100 ms、100 卡片滚动 ≥55 FPS、面板切换 <100 ms（`omp-phase9-fifth-eight-track-performance.md:349-351`）。这些指标当前无 JSON 基线，首轮先按预算设上限，第二轮补测后再启用相对倍数。

---

## 7. 上线前最小实测清单（均可退出）

| # | 命令 | 前置 | 通过标准 | 预计耗时 |
|---|---|---|---|---|
| 1 | `pnpm perf:gate:bundle -- --baseline <19.2.1.json> --out <19.4.0.json>` | 已有 `build/ide/dist`、`vendor`、`release/build` | M01~M07 全部 ≤ 阈值；natives 大小 = npm 期望值 | 秒级 |
| 2 | `node scripts/natives-matrix.mjs --root build\ide\vendor --platform win32-x64 --check --json` | `bundle-ide-tool` 已重跑 | `ok=true`，JS/leaf 版本一致 | 秒级 |
| 3 | `pnpm verify:worker-staging -- --version 19.4.0 --no-fallback` | Bun ≥1.4.4，隔离临时目录 | 7 阶段全 pass；`native-call` 有 hash/diff | 分钟级 |
| 4 | `pnpm perf:gate:worker -- --runs 5 --out <worker.json>` | `ide-tool-worker.js` 可执行 | M14 ready ≤250 ms（中位）、M15 ping ≤50 ms、M16~M18 在阈值内 | 秒级~分钟 |
| 5 | `pnpm perf:gate:startup -- --runs 5 --out <startup.json>`（独立 worktree） | `pnpm start:debug:ide` 可启动；清理 userData | M08~M12 达标；M19~M22 在阈值内；5 次均正常退出 | 分钟级 |
| 6 | `pnpm test:perf:smoke && pnpm perf:calibrate --profile small` | 无 provider | M23~M26 达标；perf smoke 全 pass | 数十秒 |
| 7 | `pnpm omp:baseline -- --scenarios longtask,compaction` | 真实模型/网络 | M13 P95 ≤1.2x；compaction P95 ≤1.2x | 分钟级 |
| 8 | `pnpm run package:win:x64` 后重跑第 1 项 | 全量构建，发布前执行 | 安装包/asar/解包目录在阈值内；`check:package-resources` pass | 长（发布前） |

> 「可退出」约束：第 5 项必须用 ready 探测 + 超时 + `killTree`（`scripts/omp-baseline/runtime.ts:151-183`）；第 7 项需 provider 超时/取消；第 8 项只在发布前执行，本轮不跑。

---

## 8. 风险与待决

### 8.1 风险

| # | 风险 | 证据/量化 | 缓解 |
|---|---|---|---|
| R1 | 19.4.0 worker JS 实际增量未知 | 未构建；估算区间 −2.5~+2.0 MiB | 首次门禁实测后重设 T04；先按 +2.0 MiB 上限 |
| R2 | 平台 addon +8.4 MB 影响下载/更新 | leaf 155.77→164.18 MB（+5.40%） | 观察 NSIS 增量更新包大小；必要时分平台裁剪 |
| R3 | 真实 worker ready 无基线 | R4-08 明确无离线入口（`phase11-r4-08-perf-compression.md:168-172`） | 新增 debug 探针；首轮只启用 250/500 ms 绝对上限 |
| R4 | 冷启动无持久化基线 | `omp-phase9-fifth-eight-track-performance.md:54,384` | 首轮采 5 次基线后再启用相对倍数 |
| R5 | 内存/句柄无基线 | 同上 | 首轮采基线；沿用 heap 1.5 GiB / handles 2,048 看门狗阈值 |
| R6 | provider TTFT 噪声大 | `omp-baseline-after-x4*` 重复样本差异明显 | 独立环境、P95、>20% 偏差加采；不纳入共享 CI 硬门禁 |
| R7 | 引擎 prompt 资源变化 | perturbation-pool 移除、prompt +3,745 字符 | 构建后检查 worker 产物不再包含 perturbation-pool；重跑 prompt 快照测试 |
| R8 | 19.4.1 单 addon 会再次改变包体/加载 | `phase11-r4-09-cross-platform.md:24-35`；19.4.1 未发版 | 本轮锁定 19.4.0；19.4.1 另开一轮重采基线 |
| R9 | 打包产物可能陈旧 | `release/build` 当前为 19.2.1，非当前分支最新代码 | 发布前必须重新 `package:win:x64` 后采数 |
| R10 | 跨机型绝对值不可比 | 仅本机 7950X/Windows 数据 | 相对倍数；CI 固定 runner；目标机型复测 |

### 8.2 待决项（10）

| # | 待决 | 需要的决策 |
|---|---|---|
| D1 | 是否将 `startup` 看门狗快照导出为 RPC/JSON | 决定 M11 是走「读快照」还是「解析日志」；当前仅内存样本 |
| D2 | window-visible / first-paint / first-input 的权威测量点 | CDP paint timing、主进程 `ready-to-show`、还是渲染层自定义埋点 |
| D3 | 真实 worker 启动探针注入方式 | debug-only IPC / 主进程日志 / 独立 spawn；影响 M14/M15 实现 |
| D4 | natives +8.4 MB 的产品可接受上限 | 是否允许安装包 >+10 MiB；是否做增量更新专项 |
| D5 | 包体阈值用绝对 cap 还是相对倍数优先 | 建议双约束；需确认 T01/T04 的硬上限数值 |
| D6 | 内存采样口径 | 启动期峰值 vs 稳态；主进程 vs worker vs renderer；采样频率 |
| D7 | provider TTFT 是否纳入发布硬门禁 | 建议只告警；发布前单独人工确认 |
| D8 | 19.4.1 单 addon 的包体基线 | 是否本轮锁定 19.4.0，19.4.1 另开一轮 |
| D9 | perf gate 接入 CI 的范围 | 哪些分支强制、runner 机型、耗时预算、是否允许 `YUNA_SKIP_PERF_GATE` |
| D10 | 冷缓存控制方式 | 是否清理 standby list / 固定工作集；否则跨轮冷启动噪声不可控 |

### 8.3 本轮未确认 / 未执行（单列）

- 未执行 `bun install`、`bundle-ide-tool`、`package:win:x64`；19.4.0 的 worker/tab worker/安装包均未实际产出，相关增量均为估算。
- 未启动 `start:debug:ide`；window-visible/first-paint/first-input/RSS 均未实测。
- 未运行 `omp:baseline`（需真实模型）；provider TTFT 仅引用既有 JSON。
- 未在 macOS/Linux/arm64 验证；包体与 addon 增量仅 win32-x64。
- 未确认 19.4.0 是否改变 worker 的懒加载策略；若变为启动期预热，第 4.4 节的「冷启动 ≈0」结论失效。
- 未确认 `react`/`otel` 是否实际进入 worker bundle；zod4 的 tree-shaking 比例未实测。

---

## 9. 结论

1. **19.2.1 的包体与压缩/worker 基线足以支撑本轮门禁设计**：安装包 830.2 MB、asar 968.1 MB、worker 32.67 MiB、natives 149.5 MiB、addon 147.9 MiB，均有字节级证据；压缩/session/index/worker/addon 有 R4-08 的可比值。
2. **19.4.0 的唯一确定性增量是平台 addon +8.4 MB（+5.40%）**；worker JS 因 perturbation-pool 移除、引擎包略缩与 zod4 增大相互抵消，估算中心 −0.5 MiB；`app.asar` 不应因引擎升级增长。安装包估算 +3~+8 MiB（+0.4%~+1.0%）。
3. **冷启动主路径预计不受影响**（worker/addon 懒加载）；但 prompt 净 +936 tokens 与 addon 变大带来 <1% 的首响应与 addon 加载增量，必须用门禁确认。
4. **门禁必须补齐 12 项缺失基线**：window-visible/first-paint/first-input、真实 worker ready/ping、RSS/句柄、流式帧/longtask。首轮先采基线并只用绝对上限，第二轮启用相对倍数；压缩/session/index 直接沿用 R4-08 阈值，不得回退。
5. **建议先落地 4 个只读探针脚本（bundle/startup/worker/report）并接入 `perf:gate`**；包体用双约束，启动用 5 次冷启动中位数，provider 单独环境告警。完成后再决定 19.4.1 的另开轮次。

---

*证据边界：包体字节来自本机 `build/ide/**` 与 `release/build/win-unpacked/**` 现有产物；19.4.0 版本差异来自本机 `npm view dist.unpackedSize` 与上游 `git ls-tree`（tags `v19.2.1`/`v19.4.0`）；未执行任何构建/打包/应用启动。*
