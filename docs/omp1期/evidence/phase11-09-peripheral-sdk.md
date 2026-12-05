# 第十一期 OMP 同步 · 轨道 09 只读分析（python/robomp + browser-relay + packages/natives + sdk/rust + bazel）

> 上游：`D:\code\oh-my-pi`，基线 `0ba99d7b35`（19.2.1）→ HEAD `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1），3560 commits。
> 下游：`D:\code\me\yuan-platform`，落点 `src/main/utils/aiRuntime/`（browser/browserRelay、computer、native 加载）、`ide/chat/commit/piNativesVcs.ts`、`scripts/`、`build/ide/`。
> 约束：本轮只读分析，未运行 pnpm/build/test，未编译 Rust；本文件为唯一写入产物。

---

## 1. 范围与方法

- 范围：`python/robomp`、`packages/browser-relay`、`packages/natives`（JS 包装层 / loader / build 脚本 / 站台包生成，Rust crate 内部交由 Rust 轨道）、`sdk/rust`、`MODULE.bazel` + `bazel/toolchains`。
- 方法：
  1. `git log/diff 0ba99d7b35..2c974c4c` 限定上述路径，抓取 275 条提交与 111 文件、约 13k 行变更。
  2. 精读 natives loader/embed/gen-npm-packages、browser-relay protocol/rpc-sessions/panel、sdk/rust wire.rs、bazel platforms/variants 与 robomp db/queue/host_tools/sandbox。
  3. 下游以 `rg`/`Select-String`/`Read` 核对现状：`build/ide/package.json`、`build/ide/bun.lock`、`build/ide/vendor/@oh-my-pi/*`、`scripts/natives-matrix.mjs`、`scripts/bundle-ide-tool.mjs`、`scripts/verify-worker-staging.ts`、`src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts`、`ide/browser/v2/protocol.ts`。
- 下游客观事实：**不存在** `python/`、`sdk/`、`packages/browser-relay/`、`MODULE.bazel`；无 bazel 工程。natives 通过 npm 预编译包进入 `build/ide`，非本地编译。

---

## 2. 改动概览

### 2.1 natives（最高价值）

- `25a1c0e12e refactor(natives)!: shipped one x86-64-v2 addon per x64 platform`：x64 取消 `baseline`/`modern` 双变体，统一为单一 `pi_natives.<platform>-<arch>.node`，以 x86-64-v2 为 ISA 下限、运行时 CPU 特性分派 AVX2。
  - `native/loader-state.js`：删除 `getAddonFilenames`、`selectCpuVariant`、AVX2 探测、变体缓存 `__PI_NATIVE_VARIANT_CACHE`；`extractEmbeddedAddons`→`extractEmbeddedAddon`（单文件，返回 `string|null`）；`pruneStaleEmbeddedAddons` 的 `keepHashes[]`→`keepHash`，并新增 10 分钟清理宽限（`2daa12ed17`/`7ab7038564`）。
  - `native/embedded-addon.js`/`loader-state.d.ts`：内嵌清单 `files: EmbeddedAddonFile[]`→`file: EmbeddedAddonFile`（variant 字段删除）。
  - `scripts/embed-native.ts`：只为目标平台嵌入一个 `*.node.zst`；`scripts/gen-npm-packages.ts`：站台包只认 `pi_natives.<tag>.node`；`scripts/build-bindings.ts`：x64 固定 `-C target-cpu=x86-64-v2 -Z tune-cpu=generic`；`scripts/host-detect.ts`：`resolveLocalHostAddon` 去掉 `avx2`，删除 `detectHostAvx2Support`。
  - `python/robomp/src/natives_cache.py`：`target_triple()` 去掉 `-<variant>` 后缀（same breaking）。
- 新增/变更 JS 导出（`native/index.js`、`index.d.ts`）：`MessageCounter`、`ShellDeadline`（可暂停的 shell 截止时间，`2496d03e18`）、`TouchSession`、`analyzeBashApproval(command,dialect)` + `BashApprovalAnalysis`（原生 AST 审批分析，`5497f12fbc`）、`hasSeccompTracking`、`spawnBreakaway`、`resolveSnapcompactFont`、`resolveTouchScope`、`ShellAccess`（read/write/execute）、`ThinkingReplay`（0..4）、`Encoding` 增 `Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4`；**删除** `snapcompactSupportedChars`；**重命名** `listProcessesWithEnv`→`listProcessesWithEnvPrefix(name,prefix)`。
- 其他：Mermaid 路由/标签多项修正（`f635be4a95`,`12f7499604`,`6ffd6e08e0`,`95b33d62a4` 等）、`AbortSignal` `napi_wrap(null)` 修正（`d8314fa496`）、Bun SQLite 锁 shim 经 `dl_iterate_phdr` 安装（`e84d6ccc6e`）、mini-max/gemini tokenizer（`b086cbe7e3`）、`snapcompact` 改用系统字体（`9dd4882ad6`/`2fafa60967`）、Linux D-Bus 改用共享 portal runtime（`9d88dc47d1`）、`gix 0.90`/`jj-lib 0.47` 端口（`47b1173ef5`，Rust 轨道）、内置 pty 替换 `portable-pty`（`af951e8c44`，Rust 轨道）。`packages/natives/THIRD-PARTY-NOTICES.txt` 1.2 万行重排，属法务文本，不深读。

### 2.2 browser-relay

- `7a6e28a5bd feat(browser-relay): added previous chats and new chat tab handover`（19.4.0 CHANGELOG）：
  - `protocol.ts`：`PanelCall` 增 `{ op:"pastSessions"; cwds }`；新增 `PanelPastSession{path,id,cwd,title,prompt,modified}`；`ToNativeHost.open` 增可选 `resume`；`RpcSessionInfo` 增可选 `sessionId`；`send` 请求抽出 `CdpMessage`（线上形状不变，仅类型重排）。
  - `worker/rpc-sessions.ts`：`open({...,resume})`；新增 worker 私有 `get_state`（id `omp-worker:identify`）解析 `sessionId`；新会话接管 `tabIds`（从其他运行中会话剥除）。
  - `worker/panel-handlers.ts` + `panel/app.tsx`/`header.tsx`：`pastSessions` 转发、会话切换器“Previous chats”、`freshTab` “New chat here / Open chat”双动作。
  - 版本：`packages/browser-relay` 19.2.0→19.4.0；`OVERLAY_PROTOCOL_VERSION`/`PANEL_PROTOCOL_VERSION` 仍为 1（向后兼容新增）。另有 `2c0f6bf34f` 修工作行重复、`65f7a64518` 测试精简。

### 2.3 sdk/rust（omp-rpc wire）

- `wire.rs` 新增/扩展：`Usage.aiu` + `aiuMissing`；`ToolResultMessage.noop`；`BashResult.exited`；`SessionAiu{nano,unknownCalls}` 与 `SessionStats.aiu`；`LogoutAccount.connection` + `LogoutAccountConnection/LogoutAccountLink`；`ClearContextCommand`/`ClearContextResult{droppedCount}`（`cee0ace9bb`）；`LogoutResult.signOutError`（`bb8504a76e`）；`DataUiResponse.data` 支持 `<booldeck>` 布尔值（`0119e37f39` 配套）。`smoke.rs` 小幅跟随。

### 2.4 robomp（下游无对应物）

- `c516564b3e`：事件表增 `crash_count`/`resume_on_start`；`reset_stuck_running(max_retries,retry_delay)` 区分“编排器崩溃”与“主动中断”，崩溃按次数预算重试、耗尽置 failed；`queue.py` 停机时先 `mark_event_for_resume` 再中断，dispatcher 不再被 cancel（避免孤立 running 行）。
- `8766055050`：新增 `gh_close_duplicate`（`Duplicate of #N` / `Fixed in <sha>`，打 duplicate 标签并按 `duplicate`/`completed` 关闭，拒绝 `state_reason=reopened` 的复核）；`issue_index.duplicate_candidates` + `persona.duplicate_close_comment`；`kickoff` 增加候选列表。
- `068535f989`：用户自致问题不参与 bug 分类；`4cba41ba55`：回收 slot 时清理 `/tmp` 中 slot UID 拥有的文件（含防符号链接逃逸）；`b886e84355`：`gh_push_branch` 接受 `base` 覆盖；`issue_index`/`db.search_issue_index`：FTS5 由 AND 改 OR，标题权重 3x；`natives_cache.target_triple` 去变体后缀。

### 2.5 bazel / toolchains

- `bazel/platforms/BUILD.bazel` 平台名去变体：`linux-x64-baseline/modern`→`linux-x64`，`linux-musl-x64-baseline`→`linux-musl-x64`，`darwin-x64-baseline`→`darwin-x64`，`win32-x64-baseline`→`win32-x64`；删除 `bazel/variants/BUILD.bazel`；`bazel/defs.bzl` 文档示例改为 `pi_natives.linux-x64.node`。
- `MODULE.bazel`：删除 `nix 0.28` 与 `psm` 两条 msvc 注解；`opusic-sys` 0.7.5→0.7.7；`bazel/toolchains/msvc/cc.bzl` aarch64 opus 缓存变量改 `FORCE`（0.7.7 会自带 `-DOPUS_MAY_HAVE_NEON=ON`）。

---

## 3. P0 / P1 / P2 一览

| 级别 | 主题 | 上游改动 | 下游现状 | 判定 | 影响 |
|---|---|---|---|---|---|
| P0 | x64 单 addon 打包 + 引擎版本 | `25a1c0e12e` 去 baseline/modern，站台包只产 `pi_natives.<tag>.node` | `build/ide/vendor` 为 19.2.1，leaf 只有 `pi_natives.win32-x64-baseline.node`；`build/ide/package.json`/`bun.lock` 锁 `pi-coding-agent@19.2.1` | **部分（源码脚本不硬编码，但包版本/产物未升级）** | 升到 19.4.1 后旧 leaf 文件名与新 loader 期望不一致将硬失败 |
| P0 | loader-state 运行时链路 | 单文件 manifest、`extractEmbeddedAddon`、`keepHash`+宽限、移除变体缓存 | `piNativesVcs.ts` 复制整包 JS + symlink 平台 leaf，`PI_NATIVES_DIR` 语义未变 | **已有（接缝兼容，需升级后实机复验）** | 逻辑随包自动更新；需验证新 loader 在 junction/运行时副本下工作 |
| P1 | natives 版本哨兵 / 矩阵 | 版本戳/legacy sentinel 未变，embed 单文件 | `natives-matrix.mjs`+`bundle-ide-tool.mjs` 固定 `19.2.1→19.2.0` arm64 回退 | **部分（常量需更新）** | 升级后回退常量过期会导致误判/运行时哨兵拒绝 |
| P1 | browser relay 协议 | `pastSessions` / `rpcOpen.resume` / `RpcSessionInfo.sessionId` / `CdpMessage` | 下游 `ide/browser/v2/protocol.ts` 为独立分叉，`PanelCall` 仅 collabHosts/collabLink/installs | **缺失（功能级）** | 无历史会话切换与 tab 接管；非破坏性，需决定是否移植 |
| P1 | 新 native 能力接入 | `analyzeBashApproval`/`ShellDeadline`/`ShellAccess`/`TouchSession`/`MessageCounter`/`ThinkingReplay` | 下游直接只用 vcs/basic 导出（`piNativesVcs.ts`、`verify-worker-staging.ts`） | **缺失/部分（多由受托引擎内部消费）** | 审批、计费/统计、shell 截止时间与上游行为可能漂移 |
| P1 | SDK RPC wire 字段 | `clear_context`、`aiu/aiuMissing`、`noop`、`exited`、`signOutError`、`LogoutAccountConnection` | 下游无 `sdk/rust`，`aiRuntime` 未出现对应字段 | **缺失（无直接消费方）** | 若下游自建 wire 类型需同步，否则仅文档登记 |
| P2 | bazel 平台/变体改名 | 去 `-baseline/-modern`、删 `bazel/variants` | 下游无 bazel 工程 | **不适用** | 仅影响上游 Rust 构建 |
| P2 | robomp 机器人/CI | 崩溃恢复、`gh_close_duplicate`、`/tmp` 清扫、FTS OR | 下游无 `python/robomp` | **不适用** | 概念可借鉴，不移植 |
| P2 | 独立二进制内嵌单 addon | `embed-native.ts` 单帧 | 下游用 electron vendor，不做 standalone 内嵌 | **不适用** | 若未来打 standalone 需按新 manifest |

---

## 4. 破坏性与协议变更

1. **native 站台包命名（硬破坏）**：`pi_natives.<tag>-baseline.node` / `-modern.node` 不再发布；loader 仅查找 `pi_natives.<tag>.node`。任何仍带旧文件名或旧 loader 与旧 leaf 混搭的组合都会 `Failed to load pi_natives native addon`。
2. **loader-state 公共纯函数（硬破坏）**：`getAddonFilenames`、`selectCpuVariant` 删除；`ResolveLoaderCandidatesInput.addonFilenames[]`→`addonFilename`；`NativeLoaderContext` 去 `selectedVariant/addonFilenames/addonLabel`；`ExtractEmbeddedAddonsInput.files[]`→`ExtractEmbeddedAddonInput.file`；`pruneStaleEmbeddedAddons.keepHashes[]`→`keepHash`。下游若直接 import 这些符号会编译失败（当前下游仅经 `index.js` 间接使用，未命中）。
3. **native 导出改名/删除**：`listProcessesWithEnv`→`listProcessesWithEnvPrefix`；`snapcompactSupportedChars` 删除。下游未直接引用（已核对），但受托引擎/未来代码需注意。
4. **环境变量**：`PI_NATIVE_VARIANT` 与 `__PI_NATIVE_VARIANT_CACHE` 失效（不再读取）；`PI_NATIVES_DIR` 保留。下游仅设 `PI_NATIVES_DIR`，兼容。
5. **browser relay 协议**：均为**向后兼容新增**（`pastSessions`、`resume?`、`sessionId?`、`CdpMessage` 类型重排）；`OVERLAY_PROTOCOL_VERSION`/`PANEL_PROTOCOL_VERSION` 未变。分叉实现若断言 `PanelCall` 穷尽或序列化 exact shape，需放开可选字段。
6. **SDK wire**：新增均为可选字段/新命令，读旧数据兼容；`clear_context` 是新命令，旧端不识别会报未知命令。
7. **bazel**：平台 label 改名 + 删除 `//bazel/variants:*`，任何引用旧 label 的 target 会解析失败（仅上游 Rust 构建受影响）。

---

## 5. 下游映射与冲突

- **native 包获取链路**：`build/ide/package.json`（`@oh-my-pi/pi-coding-agent@19.2.1`）→ `bun install` 装 `pi-natives` + 当前平台 leaf → `scripts/bundle-ide-tool.mjs`（`detectNativePackages` 动态探测、arm64 回退常量 `19.2.0`）→ 复制到 `build/ide/vendor` 与 `dist/node_modules` → `validateNativesMatrix` 校验主包/leaf 版本与 leaf `main` 存在 → 运行时 `piNativesVcs.resolvePiNativesEntry` 读 `native/index.js`，`prepareRuntimeEntry` 复制 JS 包并 symlink `pi-natives-<tag>` leaf，`preparePiNativesDir` 固定 `PI_NATIVES_DIR`。
- **冲突点**：`natives-matrix.mjs` 只校验版本与 `leaf.main`，不校验 addon 文件名——升级到 19.4.1 后 leaf `main` 应为 `./pi_natives.<tag>.node`，脚本自洽；但 arm64 常量（`ARM64_FALLBACK_VERSION='19.2.0'`,`ARM64_FALLBACK_JS_VERSION='19.2.1'`）与 `bundle-ide-tool.NATIVES_ARM64_FALLBACK_VERSION` 过期，且旧二进制会被新版本哨兵拒绝（`omp-phase13-natives-matrix.md` 已注明）。
- **loader 冲突点**：`build/ide/vendor/@oh-my-pi/pi-natives/native/loader-state.js` 当前仍是旧变体版；升级包后自动换成新单 addon 版。下游 `patchNativeJs` 的 `import.meta.dir`→`import.meta.dirname` 改写仍有效（新 loader 仍用 `import.meta.dir`）。
- **browser relay 冲突点**：下游 `ide/browser/v2/protocol.ts` 是独立分叉，`PanelCall` 无 RPC 会话，`ToNativeHostMessage.open` 无 `resume`；与上游新增功能方向不同，属“产品能力缺口”而非编译冲突。
- **SDK/robomp/bazel**：下游无对应目录，属概念对齐，无代码冲突。

---

## 6. 建议任务卡

### T09-01（P0）升级 natives 打包矩阵到单 x64 addon

- 将 `build/ide/package.json` 引擎 pin 升至 19.4.1（`bun install` 更新 `build/ide/bun.lock`；不改根 `pnpm-lock.yaml`）。
- 复核 `build/ide/vendor/@oh-my-pi/pi-natives-<tag>` 中 addon 名为 `pi_natives.<tag>.node`，`leaf.main` 与文件一致；删除任何 `-baseline/-modern` 残留。
- 更新 `scripts/natives-matrix.mjs` 与 `scripts/bundle-ide-tool.mjs` 的 arm64 回退常量（或改为“目标版本存在即要求一致，缺失时显式失败并提示”）。
- 验收：`node scripts/natives-matrix.mjs --root build/ide/vendor --platform <当前> --check --json` 通过；`scripts/verify-worker-staging.ts` 能 `import { diffLines, hashlineFileHash }` 且真实加载成功。

### T09-02（P0）复验运行时 native 加载（junction/哨兵/清理）

- 在 `piNativesVcs` 运行时副本（`PI_NATIVES_DIR`、junction leaf）下实机加载新包，确认 `resolveLeafPackageDir` 经 `@oh-my-pi/pi-natives-<tag>/package.json` 解析到单一 addon。
- 核对版本哨兵：19.4.1 JS 只接受同版本二进制；`extractEmbeddedAddon` 单文件、`pruneStaleEmbeddedAddons(keepHash)` + 10 分钟宽限在 Electron 多进程/多窗口下不误删。
- 增加 Jest 回归：`piNativesVcs`/`natives-matrix` 对“单 addon leaf”“旧变体 leaf 缺失”给出预期结果（不 mock 原生，必要时用临时目录夹具）。

### T09-03（P1）移植 browser relay 历史会话与 tab 接管（按产品取舍）

- 若需要侧栏历史会话：在 `ide/browser/v2/protocol.ts` 增 `PanelPastSession`、`PanelCall.pastSessions`、`ToNativeHostMessage.open.resume?`、`RpcSessionInfo.sessionId?`；worker 侧按上游 `rpc-sessions.ts` 增 `get_state` 识别与 tab 剥除；面板增“Previous chats”。
- 验收：明暗双主题下新增会话切换器无空白/重复；旧会话可 `resume` 继续；tab 归属不串会话。

### T09-04（P1）接入新 native 能力，消除与受托引擎的行为漂移

- 审批：以 `analyzeBashApproval` + `BashApprovalAnalysis` 替换/对齐本地命令审批扫描器（若下游自有实现）。
- shell/统计：评估 `ShellDeadline`（等待用户时暂停）、`ShellAccess`/`TouchSession`/`resolveTouchScope`（文件访问归因）、`MessageCounter`/`ThinkingReplay`（token 计费重放）是否需在 `aiRuntime` 侧消费。
- 注意 `listProcessesWithEnv`→`listProcessesWithEnvPrefix` 改名与 `snapcompactSupportedChars` 删除；全仓检索调用点。

### T09-05（P1）同步 SDK RPC wire 字段（若下游有等价类型）

- 在 `aiRuntime` 相关 wire/协议校验中补齐 `clear_context`/`ClearContextResult`、`aiu`/`aiuMissing`/`SessionAiu`、`BashResult.exited`、`noop`、`signOutError`、`LogoutAccountConnection`；若下游不消费则仅在文档标注“无需移植”。

### T09-06（P2）登记“不移植”项

- bazel 平台/变体改名、`bazel/variants` 删除、msvc aarch64 opusic FORCE、robomp 崩溃恢复/`gh_close_duplicate`/`/tmp` 清扫/FTS OR——下游无 python/bazel/robomp，登记为不移植并在验收文档注明。

---

## 7. 未纳入与风险

- **未纳入**：Rust crate 内部（builtins sed/grep、pty spawn、portal runtime、`gix 0.90`/`jj-lib 0.47` 端口、`portable-pty` 替换）；`packages/natives/THIRD-PARTY-NOTICES.txt` 全文；browser-relay 测试与面板 CSS 细节；robomp 测试夹具；`bazel/patches` 与 `bazel/toolchains/msvc/NOTES.md` 细节。以上交 Rust/构建轨道或下游无对应。
- **风险**：
  1. arm64 站台包在 19.4.1 是否发布未知（本轮无网络）；若缺失，旧 `19.2.0` 二进制会被 19.4.1 版本哨兵拒绝，回退等于不可用。
  2. 下游 `natives-matrix.mjs` 只校验 `leaf.main` 存在，不校验 `.node` 真实可 dlopen；需 `verify-worker-staging.ts`/握手补足。
  3. 下游 browser relay 为独立分叉，直接照搬上游协议可能与现有 `PanelCall`/session-store 冲突，需先确认产品是否采用 RPC 会话模型。
  4. 新 native 导出（审批 AST、`ShellDeadline`）改变 shell 语义，若下游自建工具层未同步，可能出现审批/超时行为不一致。
  5. 未运行任何构建/测试，全部结论基于静态比对；升级落地须以实机加载与六平台矩阵为最终验收。
