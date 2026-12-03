# 第十一期 R6-07：Rust addon 的 ABI / 加载 / 崩溃隔离 / 内存安全

> 上游只读：`D:\code\oh-my-pi`（目标 `v19.4.0`；工作树为 `v19.4.1-636`，文中凡是引用 19.4.0 均以 `git show v19.4.0:<path>` 为准）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`），现状 `@oh-my-pi/pi-natives@19.2.1`（win32-x64 baseline）。
> 约束：只写本文件；只执行只读探测（`node -p process.versions`、直接 `createRequire` 加载现有 `.node`、二进制扫描、`git show`），未安装/构建/修改、未改 lock、未触发 addon 的 `~/.omp/natives` 落盘路径。
> 证据标记：**[实测]** 本机命令输出；**[源码]** 逐行代码；**[未确认]** 未实测，需后续验证。

---

## 1. 结论摘要

1. **ABI 形态：N-API（napi-rs），编译期 `napi10`，`.node` 导出 `napi_register_module_v1`。** 19.2.1 与 19.4.0 的 `Cargo.toml` 完全一致（`napi = { version = "3", features = ["napi10", ...] }`，`Cargo.toml:382`）。N-API 是 ABI 稳定接口，**跨 Node/Electron/Bun 无需 `electron-rebuild`**，只要宿主实现 `process.versions.napi >= 10`。本机三宿主均满足：Node 24.13.0(napi 10)、Electron 42.11.3/Node 24.19.0(napi 10)、Bun 1.4.5(napi 10)。**[实测]**
2. **升级 19.2.1 → 19.4.0 的 loader/ABI 是 drop-in。** 19.4.0 仍是「baseline/modern 双变体」命名（`getAddonFilenames`，`v19.4.0 loader-state.js:133`），与现有 vendor 结构一致；`loader-state.js` 行数 1040(19.2.1) vs 1048(19.4.0)，几乎不变。**「单 addon（去变体）」只在 19.4.1 出现**（工作树 `loader-state.js:750` 变成单一 `pi_natives.<tag>.node`），本轮目标 19.4.0 不触发该变更。
3. **加载只发生在 Bun 子进程，不在 Electron 主进程。** 主进程 `spawn` 捆绑 `bun.exe --no-env-file <resources>/ide/ide-tool-worker.js`（`IdeToolWorkerClient.ts:295`），worker 在 Bun 里 `import` 到 `@oh-my-pi/pi-natives` 后由其 loader 用 `process.dlopen` 加载 `.node`。`import.meta.dir` 仅 Bun 有效；Node/Electron 主进程直接加载会因 `import.meta.dir === undefined` 抛错——现有架构天然规避。
4. **崩溃隔离选型：保留现有「Bun 独立子进程」作为原生执行边界。** panic（blocking 任务）被 Rust 侧 `catch_unwind` 收口为 rejected Promise（`task.rs:204/225`）；sync 原生 panic / segfault / OOM 只杀 worker 进程，主进程 `handleExit` 将其归为可恢复 `CRASHED` 并在下次调用重启（`IdeToolWorkerClient.ts:405-427`）。**不选** Electron 主进程（崩溃即整应用）与 worker_threads（同进程共享崩溃）。utilityProcess 仅在改用 Node 承载时才考虑，本项目无需。
5. **内存/线程边界已在 Rust 侧收紧**：Windows Tokio worker ≤4、blocking ≤8、Rayon ≤8（`lib.rs:112/117/124`），并按可 spawn 线程数预探测降级；grep 单文件 `MAX_FILE_BYTES=4 MiB`（`crates/xfs/src/grep/mod.rs:54`），流式批次队列 4/批 1024（`grep.rs`）。**缺口**：sync `diff*` 在 worker JS 线程同步执行（大输入有 head-of-line 阻塞）、`glob` 先全量收集再截断、主进程侧无 RSS 看门狗、无并发上限——列为待办。
6. **回退策略**：能力探测用 `typeof export === 'function'`；版本戳不匹配时 loader **fail-loud**（`validateLoadedBindings`，`v19.4.0 loader-state.js:705`）；win32-arm64 的 19.2.0 版本回退在当前严格 sentinel 下会被运行时拒绝（**风险**，见 §8）。

---

## 2. ABI 与版本矩阵

### 2.1 addon 的 ABI 形式

| 证据 | 内容 |
|---|---|
| **[源码]** `build/ide/vendor/@oh-my-pi/pi-natives/package.json:61-64` | `"napi": { "binaryName": "pi_natives", "triples": {} }`（napi-rs 生成） |
| **[源码]** `build/ide/vendor/@oh-my-pi/pi-natives-win32-x64/package.json:11` | `"main": "./pi_natives.win32-x64-baseline.node"` |
| **[源码]** `v19.4.0 Cargo.toml:382` | `napi = { version = "3", features = ["napi10", "tokio_rt", "tokio_time"] }` |
| **[源码]** `v19.2.1 Cargo.toml`（同 `git show`） | 同上，**napi10 未变** |
| **[实测]** 二进制扫描 | `napi_register_module_v1` FOUND@100345039；`node_api_module_get_api_version_v1` absent；PE `machine=0x8664`（x64）、size=155,072,512 |
| **[实测]** 版本戳 | `PI_NATIVES_VERSION_STAMP:19.2.1` FOUND@108963760（说明该 `.node` 是 19.2.1 构建） |

结论：这是标准 **N-API 模块**（napi-rs cdylib），不是 NAN、不是 V8-ABI、不是 Node-API 之外的私有 C ABI。`node_api_module_get_api_version_v1` 缺席表示模块用编译期默认 API 版本（napi10）注册，由 `napi_register_module_v1` 在 `dlopen` 时注册函数表。

### 2.2 下游运行时矩阵（实测）

| 运行时 | 版本 | `process.versions.node` | `napi` | `modules`(V8 ABI) | 加载 19.2.1 addon |
|---|---|---|---|---|---|
| Node（开发/脚本） | 24.13.0 | 24.13.0 | **10** | 137 | ✅ 7 ms，183 导出，`__piNativesBuildVersion()=19.2.1` |
| Electron（`ELECTRON_RUN_AS_NODE`） | 42.11.3 | 24.19.0 | **10** | 146 | 未直接加载（见 §3 方案），napi10 兼容 |
| Bun（IDE worker 实际宿主） | 1.4.5 | 26.3.0 | **10** | 147 | ✅ 396 ms（冷启动），183 导出，版本戳 19.2.1 |

实测命令（可复现，只读）：

```powershell
node -p "JSON.stringify({node:process.versions.node,napi:process.versions.napi,modules:process.versions.modules})"
# {"node":"24.13.0","napi":"10","modules":"137"}

$env:ELECTRON_RUN_AS_NODE="1"; node_modules\electron\dist\electron.exe -e "console.log(process.versions.node, process.versions.napi, process.versions.modules)"
# 24.19.0 10 146

resources\binaries\win32-x64\bun.exe --version
# 1.4.5
```

**关键判断：** `modules`（137/146/147）不同正是 V8 ABI 不同的标志——NAN/V8 原生模块必须按 Electron ABI 重编；而 N-API 模块通过 `napi` 抽象层隔离 V8 ABI，故 **Electron 42 可直接加载为 Node 24 编译的 napi10 `.node`，无需 rebuild**。**前提**是宿主 N-API 实现版本 ≥ 10（三者均满足）。**[实测+源码]**

### 2.3 19.2.1 → 19.4.0 的 ABI/命名差异

| 维度 | 19.2.1 | 19.4.0 | 19.4.1（不采用） |
|---|---|---|---|
| napi 特性 | `napi10` | `napi10`（不变） | `napi10` |
| addon 文件名 | `pi_natives.<tag>-baseline.node` / `-modern.node` / `.node` | 同左（`getAddonFilenames`，`loader-state.js:133`） | 单一 `pi_natives.<tag>.node`（工作树 `loader-state.js:750`） |
| loader 行数 | 1040 | 1048 | 877 |
| 加载机制 | `import.meta.dir` + `createRequire` + `process.dlopen` | 同左 | 同左 |
| 版本戳 | `__piNativesBuildVersion()` + `PI_NATIVES_VERSION_STAMP:` | 同左 | 同左 |

结论：**本次升级在 ABI 与加载器层面无需改适配层**；唯一需要同步的是把 vendor 主包/leaf 从 19.2.1 换成 19.4.0（`scripts/bundle-ide-tool.mjs` 的 `bun install` + `natives-matrix` 版本门禁会自动收紧）。**[源码]**

---

## 3. 加载路径与 Electron 验证

### 3.1 生产加载链路（逐层）

1. **主进程解析入口**：`resolveIdeToolWorkerEntry()` 优先 `process.resourcesPath/ide/ide-tool-worker.js`，开发回退 `build/ide/dist/ide-tool-worker.js`（`workerPaths.ts:7-30`）。
2. **主进程 spawn Bun 子进程**：`spawn(bunPath, ['--no-env-file', entry], { cwd: dirname(entry), env: buildWorkerEnv(...), windowsHide: true })`（`IdeToolWorkerClient.ts:295-300`）。Bun 路径由 `resolveDshBunRuntime()` 解析并校验 `.bun-version`（`bunRuntime.ts`）。
3. **打包布局**：electron-builder 把 `build/ide/dist/` 拷到 `resources/ide/`（`package.json:958-959`），把 `build/ide/vendor/` 拷到 **`resources/ide/node_modules/`**（`package.json:962-963`）。因此 worker 的 `cwd=resources/ide`，其同级 `node_modules` 正好是 natives 目录。
4. **worker 内解析 natives**：bundle 时 `@oh-my-pi/pi-natives` 与其平台 leaf 被 `--external`（`bundle-ide-tool.mjs:214`），运行时由 Bun 从 `resources/ide/node_modules/@oh-my-pi/*` 解析。
5. **loader 定位 `.node`**（`native/loader-state.js`）：
   - `nativeDir = path.join(import.meta.dir, "..", "native")`（`v19.4.0:957`）；
   - `resolveLeafPackageDir` 先 `createRequire(import.meta.url).resolve('@oh-my-pi/pi-natives-<tag>/package.json')`，失败再扫 scope 目录（`v19.4.0:97`）；
   - 变体选择 `selectCpuVariant`（AVX2 → modern，否则 baseline；`v19.4.0:431`）；
   - 候选集 `resolveLoaderCandidates`（`v19.4.0:187`）；
   - **`openNativeAddon` 用 `process.dlopen(addonModule, candidate)`**，不用 `require`（`v19.4.0:1054/1058`）；
   - `validateLoadedBindings` 校验版本戳（`v19.4.0:705`），随后 `installNativeTokioRuntime`（`v19.4.0:884`）。
6. **入口即加载**：`native/index.js:23` 顶层 `const nativeBindings = loadNative();`——worker 一 `import` 就加载 addon（含 AVX2 探测、可能的 Windows staging）。

### 3.2 `import.meta.dir` 失效与 `createRequire`、asar 关系

- **`import.meta.dir` 是 Bun 扩展**；Node/Electron 主进程里为 `undefined`。若在 Electron 主进程直接 `import '@oh-my-pi/pi-natives'`，`path.join(import.meta.dir, ...)`（`loader-state.js:957` 与 `:82`）会抛 `TypeError: The "path" argument must be of type string. Received undefined`——R4-02 已实测到同一错误（`phase11-r4-02-rust-prototype.md` §8 第 1 条；R5-09 §7.1 第 5 条已登记风险）。
- **`createRequire` 只是加载器的一部分**（用于解析 leaf 与兜底），不能单独解决 `import.meta.dir` 未定义问题；在 Node 里需显式传 `overrides.nativeDir` 或改用 `import.meta.dirname`（Node 24 提供）。
- **asar**：pi-natives 的 `.node` **不在 asar 内**——它经由 `extraResources` 落盘到 `resources/ide/node_modules`（`package.json:962-963`），位于 asar 之外。因此**不涉及「asar 内 `.node` 解包/路径重写」**。`asarUnpack: ["**/*.{node,dll}"]`（`package.json:746`）针对的是打进 app 的其它原生模块（如 better-sqlite3），与 pi-natives 无关。
- **路径重写 / 陷阱**：loader 注释明确 `process.dlopen` 而非 `require`，因为 Bun 的 `require` 会在路径含 `?` 处截断，而 addon 目录可能受 `HOME`/`PI_NATIVES_DIR` 影响含该字符（`v19.4.0:1041-1044`）。
- **Windows staging 副作用**：`shouldStageNodeModulesAddon` 在 `nativeDir` 含 `\node_modules\` 且非编译二进制时返回真（`v19.4.0:164`），会把 `.node` 复制到 `~/.omp/natives/<version>/` 再加载（避免 bun 更新时锁文件）。生产 worker 正是此情形，故**首次启动会写用户目录**，需在只读/受限用户环境下确认可写。**[源码]**

### 3.3 两种加载验证方案（可执行）

**方案 A：Bun worker（与生产一致，推荐）**

```powershell
# 直接以生产同款 Bun 加载现有 vendor addon（只读，不落 staging：raw require 不经过 loader）
$tmp = "$env:TEMP\opencode\probe-bun.js"
@'
const { createRequire } = require("node:module");
const a = createRequire(__filename)(process.argv[2]);
console.log(JSON.stringify({
  bun: process.versions.bun, node: process.versions.node, napi: process.versions.napi,
  buildVersion: a.__piNativesBuildVersion?.() ?? null,
  exports: Object.keys(a).length,
  diff: typeof a.diffLines, grep: typeof a.grep, token: typeof a.countTokens,
}));
'@ | Set-Content $tmp -Encoding utf8
resources\binaries\win32-x64\bun.exe $tmp "build\ide\vendor\@oh-my-pi\pi-natives-win32-x64\pi_natives.win32-x64-baseline.node"
```

期望输出（本机实测）：
```json
{"bun":"1.4.5","node":"26.3.0","napi":"10","buildVersion":"19.2.1","exports":183,"diff":"function","grep":"function","token":"function"}
```

**方案 B：Electron 主进程（仅验证 ABI 兼容性，不推荐生产）**

```powershell
# 用 Electron-as-Node 证明 Electron 的 N-API 能加载同一 .node（不经过 import.meta.dir 的 ESM loader）
$env:ELECTRON_RUN_AS_NODE="1"
node_modules\electron\dist\electron.exe -e "const{createRequire}=require('module');const a=createRequire(process.cwd()+'/x.js')(process.argv[1]);console.log(process.versions.electron,process.versions.napi,typeof a.diffLines,a.__piNativesBuildVersion?.())" "build\ide\vendor\@oh-my-pi\pi-natives-win32-x64\pi_natives.win32-x64-baseline.node"
Remove-Item Env:ELECTRON_RUN_AS_NODE
```

期望：`42.11.3 10 function 19.2.1`。**注意**：这只能证明 ABI 兼容；若走 `native/index.js` 的 ESM loader 仍会因 `import.meta.dir` 失败，除非改用 `import.meta.dirname` 或注入 `nativeDir`。**[实测(版本)+源码]**

**完整 worker 握手验证**：`node scripts/bundle-ide-tool.mjs` 自带 spawn + ready/ping 自检（`bundle-ide-tool.mjs:310-372`），是最贴近生产的端到端探针。

---

## 4. 崩溃隔离选型

### 4.1 影响面与边界

| 故障 | 发生位置 | 当前后果 | 边界 |
|---|---|---|---|
| blocking 任务 panic | Rust `task::blocking` / `spawn_blocking` | `catch_worker_panic`（`task.rs:204`）→ `Error` → rejected Promise（`task.rs:225-236`） | 仅该调用失败，worker 存活 |
| sync 导出 panic（如 `diffLines`） | worker JS 线程 | `panic=unwind`（`Cargo.toml:74`）；若跨 FFI 不可恢复则进程 abort，crash hook 写盘 | **只杀 worker 进程** |
| segfault / 访问违规 | 任意原生代码 | worker 进程崩溃 | 只杀 worker |
| OOM | Rust 分配失败 / Bun JS 堆 | crash hook 记录后 abort，或 Bun 自身 OOM | 只杀 worker |
| hang（死循环 / 阻塞） | sync 原生调用卡住 worker 事件循环 | 主进程 `60s` 超时后发 `cancel`；连续 2 次超时 `shutdown()` 杀进程（`IdeToolWorkerClient.ts:438-448`） | 单次 hang 最坏约 `2×timeout` 后回收 |
| 协议损坏帧 | stdin/stdout | 解析器记录 warn、跳过（`IdeToolWorkerClient.ts:96-98`） | 不影响其它调用 |

### 4.2 选型对比

| 方案 | 隔离强度 | ABI | 适配成本 | 结论 |
|---|---|---|---|---|
| **Bun 独立子进程（现状）** | 进程级（最强之一） | Bun napi10 | 已实现 | **保留** |
| Electron 主进程（Node 24.19 / napi10） | 无（崩溃=整应用） | napi10 兼容 | 需绕 `import.meta.dir` | **禁止** |
| Electron `utilityProcess` | 进程级 | Node(napi10) 兼容 | 需绕 `import.meta.dir`；需 IPC 桥接 | 仅当改用 Node 承载时考虑 |
| `worker_threads`（主进程内） | 线程级，V8 崩溃可能拖垮进程 | napi10 | 中 | **不选** |

**结论：继续用 Bun 子进程作为唯一原生执行边界。** 原生 addon 只在 worker 里加载，主进程只经 JSONL RPC 交互；任一原生崩溃都等价于「worker 退出」，主进程按 `CRASHED`（recoverable）收口并在下次调用重建（`IdeToolWorkerClient.ts:405-427`）。

### 4.3 watchdog 与 kill 策略（建议增强）

现状：`shutdown()` 只 `child.kill()`（`IdeToolWorkerClient.ts:285-289`），无周期性心跳、无 RSS 采样、无进程树回收。建议：

1. **心跳**：主进程每 5–10s `ping`（已有 `ping()`，`IdeToolWorkerClient.ts:187-194`），连续 N 次无响应即 `shutdown()`；比 `2×60s` 更快发现「cancel 帧无法投递」的 hang。
2. **RSS 看门狗**：定期采样 worker 进程 RSS，超过阈值（如 2–3 GiB）先记录诊断再杀。Bun 侧无跨平台硬 RSS 上限的确定参数，**看门狗是主方案**（Bun 内存参数需以 1.4.5 文档实测确认，标 **[未确认]**）。
3. **进程树回收**：worker 若拉起浏览器/CDP 子进程，`killTree` 兜底；当前 native addon 本身不派生子进程，故原生崩溃只需等 worker 退出。
4. **防重复回收**：`shutdown` 与 timeoutStreak 已有节流（连续超时计数在成功应答后清零，`IdeToolWorkerClient.ts:461-473`），扩展 watchdog 时沿用同一收口。

---

## 5. 内存 / 并发 / 背压

### 5.1 Rust 侧线程与内存边界（源码）

| 资源 | 上限 | 位置 |
|---|---|---|
| Tokio async worker（Windows） | ≤ **4** | `v19.4.0 lib.rs:112` |
| Tokio blocking pool（Windows） | ≤ **8** | `v19.4.0 lib.rs:117` |
| Rayon 全局池（Windows） | ≤ **8** | `v19.4.0 lib.rs:124` |
| grep 单文件读取 | **4 MiB**（超出标记 `skipped_oversized` 或第二遍前缀扫描） | `crates/xfs/src/grep/mod.rs:54`、`run.rs:198-214` |
| grep 二进制判定 | 前 64 KiB 含 NUL 跳过；之后命中行含 NUL 记为 binary | `crates/xfs/src/grep/mod.rs:9-10` |
| grep 流式回调 | 队列 **4**、批 **1024** | `crates/natives/src/grep.rs`（`GREP_STREAM_QUEUE=4`/`STREAM_BATCH=1024`） |
| 正则编译体积 | **4 MiB**（`size_limit`，防恶意 pattern） | `crates/natives/src/line_match.rs:19` |
| Tokio 运行时安装 | `#[module_init]` 只装 crash hook；`__ompInstallTokioRuntime` 在 `dlopen` 返回后装（避免 loader 锁死锁） | `v19.4.0 lib.rs:335/370`；`loader-state.js:884` |

Windows 特有：运行时构建前用 `probe_spawnable_workers` 预探测可 spawn 的线程数，不足则退回 current-thread（`lib.rs` 说明），避免 commit-limit 下 `os error 1455` 直接 abort。**[源码]**

### 5.2 各工具的同步/异步与内存特征

| 工具 | 调用形态 | 线程 | 内存特征 | 风险 |
|---|---|---|---|---|
| `diffLines/diffWords/diffLineRuns/structuredPatchHunks` | **同步**（`index.d.ts:2084/2101/2158/4727`） | worker JS 线程 | 入参 `JsString`→`js::utf16` 复制成 `Vec<u16>`，出参 `Vec<DiffChange>` 含 owned 字符串（再复制） | 大输入 head-of-line 阻塞 + 瞬时 2× 内存 |
| `grep`/`glob` | **异步**（返回 `Promise`，`index.d.ts:2592/2669`） | Tokio 运行时 / blocking pool | grep 流式批次 + 4 MiB 文件上限 | glob 先全量收集再截断 |
| `search`/`hasMatch`/`countTokens` | **同步**（`index.d.ts:3994/2847/1714`） | worker JS 线程 | 内容已由调用方持有；pattern 编译受 4 MiB 限制 | 超大内存内容（调用方自行限制） |

实测性能/内存基线（引自 R4-02，win32-x64 baseline）：
- diff 10 MB：native 153 ms / JS heap 增量 5.53 MB（jsdiff 1859 ms / 40.14 MB）。
- grep 小语料：native 1.5–1.9 ms / heap ≈0（JS 递归实现 5.5 MB）。
- token：native 不构建 token 数组，heap ≈0。

### 5.3 并发与背压建议

1. **大 diff 单飞 + 有界**：`diff*` 是同步调用，必须串行化在 worker JS 线程。建议在 JS 适配层对输入做大小门限（例如 >4–8 MB 走 `diffLineRunsWithin(maxEdits)` 或分块），并**单并发**（同一时刻只允许 1 个大 diff），避免 head-of-line 拖垮同 worker 的 RPC。
2. **grep/glob 并发上限**：主进程侧对同一 worker 的 file 工具设并发上限（例如 2–4），配合已有 60s 超时；Rust 侧 blocking pool 已限 8。
3. **glob 内存**：`glob` 走 `walk::collect` 收集后再截断（`crates/xfs/src/glob.rs`），巨树会按条目数占内存。建议适配层强制 `maxResults`、`exclude`、并尽量用 JS 侧深度/忽略过滤；超大树拆分为多次子目录 glob。
4. **背压信号**：grep 已用 `mpsc::channel(4)` + `STREAM_BATCH(1024)` 做流式背压；主进程 `sendRequest` 无在途上限，建议对 `onUpdate` 流式工具加消费节流（不积压 partial）。
5. **worker 级内存看门狗**：见 §4.3，主进程 RSS 采样是跨平台最稳的硬上限手段（Bun 具体内存参数 **未确认**）。

---

## 6. 回退与 fail-loud

### 6.1 能力探测（运行时，而非只看 d.ts）

- 统一用 `typeof native.symbol === 'function'` 判定；`native/index.js` 对缺失符号导出 `missingNativeExport/missingNativeClass`（仅在「stale addon」时返回抛错桩，健康树返回 `undefined` 供 `typeof` 探测，`v19.4.0 loader-state.js:805/839`）。
- 适配层按能力分组：diff / token / fs 各自 `enabled` 开关（沿用 R3-08 设计）。任一能力缺失 → 该项回退 JS 实现，其余继续用原生。

### 6.2 版本不匹配：fail-loud（现状）

`validateLoadedBindings`（`v19.4.0 loader-state.js:705`）：
- 若 `bindings.__piNativesBuildVersion() !== package.json.version`，且不是「workspace dev」：
  - 磁盘文件带当前版本戳 → 判定「进程仍持有旧 addon，重启即可」（错误信息明确提示重启）；
  - 否则 → 「磁盘 `.node` 与 loader 版本不一致，重装」。
- 版本戳匹配逻辑见 `version-sentinel.js:33/68`（`PI_NATIVES_VERSION_STAMP:<version>\0`）。
- 平台不支持：`loadNative` 末尾抛 `Unsupported platform: <tag>` 并列出支持平台（`v19.4.0 loader-state.js:1111` 区域）。

### 6.3 平台缺 leaf 时的回退（**风险点**）

- 打包脚本对 win32-arm64 缺失目标版本时允许显式安装 19.2.0 暂用版本（`bundle-ide-tool.mjs:65/89-100`；矩阵门禁告警 `natives-matrix.mjs:253-258`）。
- **但运行时 loader 严格按版本戳校验**：若主包为 19.4.0、arm64 leaf 为 19.2.0，`__piNativesBuildVersion()` 返回 19.2.0 ≠ 19.4.0，且该 addon 带 release identity → `isCompatiblePreSentinelNativeAddon` 返回 false → `validateLoadedBindings` **抛错**，addon 无法加载。
- 结论：**「打包允许回退」与「运行严格拒绝」互相矛盾**。升级到 19.4.0 时若 arm64 leaf 仍只有 19.2.0，win32-arm64 将启动失败。**处置**：升级前确认 19.4.0 的六个平台 leaf 齐备；缺 arm64 时要么等待上游发布、要么让矩阵门禁直接 fail（而非 warn），不要带病发布。**[源码推断，未在 arm64 实机验证]**

### 6.4 用户提示与 JS 回退

- 加载失败属于 worker 启动失败，主进程握手失败 → `CRASHED`。对用户应给出可操作提示（「IDE 原生能力不可用，已回退 JS」或「请重启/重装」），而不是静默。
- **注意**：`native/index.js:23` 是**入口即加载**，一旦 addon 加载失败，整个 worker 启动失败——即 natives 失败会连带所有 IDE 工具，而非「仅原生路径降级」。若产品要求「原生失败、其余照常」，需把 natives 改为懒加载/按能力分组，并把失败降级为能力不可用（当前不是这样，列为待决）。

---

## 7. 探针与 CI

### 7.1 只读探针（可随时跑）

| 探针 | 命令 | 期望 |
|---|---|---|
| 运行时 ABI | `node -p "process.versions.napi+'/'+process.versions.modules"` | `10/137`（Node 24） |
| Electron ABI | `$env:ELECTRON_RUN_AS_NODE=1; electron.exe -e "console.log(process.versions.napi,process.versions.modules)"` | `10 146` |
| Bun ABI | `bun.exe -e "console.log(process.versions.napi,process.versions.modules)"` | `10 147` |
| addon 导出 | Bun/Node `createRequire(...)(addon)` 打印 `Object.keys().length` / `__piNativesBuildVersion()` | 183 / 对应版本 |
| 二进制 ABI 符号 | 扫描 `.node` 是否含 `napi_register_module_v1` | FOUND |
| 版本戳一致性 | 扫描 `.node` 是否含 `PI_NATIVES_VERSION_STAMP:<pkg.version>\0` | FOUND |
| 原生包矩阵 | `node scripts/natives-matrix.mjs --check` | 六平台 pass（arm64 可 warn） |
| 打包握手 | `node scripts/bundle-ide-tool.mjs` | 末尾 `握手自检通过` |

### 7.2 CI 矩阵建议

- **构建机矩阵**：win32-x64、win32-arm64、darwin-x64、darwin-arm64、linux-x64、linux-arm64（与 `natives-matrix.mjs:16-23` 对齐）。
- **每平台必跑**：`natives-matrix --check`（版本一致 + leaf 入口存在）、`bundle-ide-tool` 握手、上述 ABI/版本戳探针。
- **ABI 兼容门禁**：记录 `process.versions.napi` 与 addon 是否 `napi_register_module_v1`；低于 10 直接 fail。
- **运行期哨兵**：worker 启动后上一次 `ping` + 一次最小 native 调用（如 `diffLines("a","b")`、`countTokens("hi")`），失败即阻断该构建的「原生轨」灰度。
- **arm64 缺 leaf**：矩阵门禁应 **fail**（不是 warn），避免 §6.3 的启动失败。

### 7.3 建议新增的 TDD 用例（Jest，主进程侧，不依赖真 addon）

- 加载路径解析：`resolveIdeToolWorkerEntry` 生产/开发回退（已有 `engineVersion.test.ts` 参照）。
- 崩溃收口：`IdeToolWorkerClient` 模拟 `exit` 帧 → 在途请求全部 reject 为 `CRASHED(recoverable)`；连续 2 次超时触发 `shutdown`（可用注入 `spawnImpl`/假 child）。
- 版本探测：`natives-matrix` 对「JS 19.4.0 + leaf 19.2.0（x64）」判 fail；对 arm64 判定策略按 §6.3 决策固化。
- 能力探测回退：`typeof` 缺失时走 JS 实现分支（纯 TS 适配层单测）。

---

## 8. 风险与待决

### 8.1 风险

1. **win32-arm64 版本回退与运行时严格校验冲突（高）**：§6.3。升级 19.4.0 若 arm64 leaf 仅 19.2.0，worker 启动会被 sentinel 拒绝。处置：升级前确认六平台 leaf 齐备；矩阵门禁改 fail。
2. **native 入口即加载 = 全 worker 失败（中高）**：`index.js:23` 顶层 `loadNative()`，任一原生加载失败会拖垮所有 IDE 工具，而非局部降级（§6.4）。处置：按产品需求决定是否改懒加载/分组降级。
3. **大 diff head-of-line（中）**：sync `diff*` 在 worker JS 线程执行，10 MB ~153 ms（R4-02），会阻塞同 worker 其它 RPC。处置：单飞 + 大小门限 + `diffLineRunsWithin`。
4. **glob 全量收集内存（中）**：巨树先 `walk::collect` 再截断。处置：强制 `maxResults`/`exclude`/拆分目录。
5. **Windows staging 写用户目录（中低）**：首次加载复制 `.node` 到 `~/.omp/natives/<version>/`（`shouldStageNodeModulesAddon`，`v19.4.0:164`）。只读/受限用户目录下需验证可写或预置。
6. **无 RSS 看门狗 / 无进程树 kill（中低）**：`shutdown` 仅 `child.kill()`。处置：§4.3。
7. **打包 arm64 暂用版本常量需随升级更新（中低）**：`bundle-ide-tool.mjs:65` 与 `natives-matrix.mjs:26/28` 的 `19.2.0/19.2.1` 硬编码，升级目标变化时必须同步，否则矩阵/回退误判。

### 8.2 待决（未确认，禁止臆测）

1. **是否接受「原生失败即全 worker 失败」**：需产品/架构确认是否需要能力级降级（§6.4）。
2. **worker 内存硬上限手段**：Bun 1.4.5 是否有受支持的 RSS/heap 上限参数需查官方文档实测；否则以主进程 RSS 看门狗为唯一硬约束（**未确认**）。
3. **arm64 回退策略**：等待上游 19.4.0 arm64 leaf 齐备，还是允许 19.2.0 并在 loader 放宽 sentinel（放宽有 ABI/行为漂移风险，需安全评审）。
4. **是否在 Electron utilityProcess 承载原生**：当前无需求；若未来要在主进程侧直接用原生（而非经 worker），需先解决 `import.meta.dir`（改 `import.meta.dirname` 或注入 `nativeDir`）并评估崩溃隔离。
5. **staging 目录是否改名以脱敏**：`~/.omp/natives` 属上游品牌路径，若下游要求完全脱敏需自定义 `PI_NATIVES_DIR` 并确认 loader 覆盖逻辑（`getNativesDir`，`v19.4.0:57`）。

---

## 9. 结论

1. **ABI**：pi-natives 是 napi-rs / **N-API napi10** 模块（二进制含 `napi_register_module_v1`；`Cargo.toml:382`）。N-API 的 ABI 稳定性使 **Node 24.13 / Electron 42.11.3(Node 24.19) / Bun 1.4.5 三宿主可加载同一 `.node`，无需 electron-rebuild**；三宿主 `napi` 实测均为 10。19.2.1 → 19.4.0 ABI/loader 无变化，升级为 drop-in；「单 addon 去变体」属 19.4.1，本轮不采用。
2. **加载**：生产只在 **Bun 子进程**加载，`.node` 经 `extraResources` 落在 `resources/ide/node_modules`（**不在 asar**），loader 用 `process.dlopen` + `import.meta.dir` + `createRequire`。`import.meta.dir` 仅 Bun 有效，Electron/Node 主进程直接加载会失败——现有架构已规避；若需主进程加载须改 `import.meta.dirname` 或注入 `nativeDir`。
3. **崩溃隔离**：**保留 Bun 独立子进程**作为原生边界（进程级隔离，崩溃=worker 退出→主进程可恢复重启）。blocking panic 被 Rust `catch_unwind` 收口为 rejected Promise；sync panic/segfault/OOM 只杀 worker；hang 由 `60s×2` 超时回收。建议补心跳 + RSS 看门狗 + 进程树 kill。
4. **内存/线程**：Rust 侧 Tokio ≤4 / blocking ≤8 / Rayon ≤8，grep 单文件 4 MiB、流式批次 4×1024；缺口是 sync diff 的 head-of-line、glob 全量收集、主进程无并发上限/无 RSS 硬约束——列入待办。
5. **回退**：能力探测用 `typeof`；版本戳不匹配 **fail-loud**；**win32-arm64 的 19.2.0 回退会被运行时 sentinel 拒绝（高优先待决）**；native 入口即加载导致「加载失败=全 worker 失败」，是否改能力级降级需产品确认。
6. **验证**：已给出可复现的 Node/Bun/Electron 版本探针、addon 导出探针、二进制 ABI/版本戳扫描、矩阵门禁与握手自检，并建议六平台 CI + 每平台 ABI/版本戳 + 启动 ping 哨兵。
