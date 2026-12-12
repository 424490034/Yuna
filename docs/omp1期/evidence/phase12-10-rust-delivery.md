# 第十二期证据 - 10 Rust crates / natives / 交付构建 / SDK / python

> 轨道：round 12 T10（Rust crates / natives / 交付构建 / SDK / python）
> 上游：`D:\code\oh-my-pi`，HEAD `ec6b512c22`；区间 `2c974c4c29..HEAD`（`v19.4.1-636-g2c974c4c29` → HEAD）
> 交付目标：**v19.5.1**（tag `1260b67459`，`chore: bump version to 19.5.1`）；tag 后 34 个提交，仅无争议者登记
> 下游：`D:\code\me\yuan-platform`（分支 `vite`）
> 约束：**只读分析**。未建 worktree、未编译 Rust、未跑 build/test、未改任何源码；唯一写入为本 evidence 文件。
> 分级：P0 交付阻断 / P1 高优先 / P2 中 / P3 低 / N-A 不适用（下游无对应落点）

---

## 1. 变更概览

### 1.1 区间与 tag 位置

| 项 | 值 |
|---|---|
| 下游同步基线 | `2c974c4c29`（= `v19.4.1-636`，上一轮 phase11 已确认的 19.4.1 基线） |
| 目标 tag | `v19.5.1` = `1260b67459232c47a4bfacc979d95c929f6e3525` |
| HEAD | `ec6b512c22`；`v19.5.1..HEAD` = 34 commits |
| 本轨文件总量 | 353（`crates/**` 289 + 非 crates 64） |
| 全 crates 规模 | 289 files, **+47471 / -14139** |

### 1.2 本轨文件分布（按目录）

| 目录 | 文件数 | 备注 |
|---|---|---|
| `crates/shell` | 76 | +6382/-1169；bash VM、spawn、tools、testkit |
| `crates/natives` | 57 | +10694/-2460；desktop/chromium/ipc/touch/vcs/shell 主体 |
| `crates/vendor` | 49 | +21515；**新增 candle-metal-kernels**（Metal 4.1 着色器回移），其余为既有补丁 |
| `crates/builtins` | 37 | grep/sed/lsof/rsync/mv/touch/mkdir/rm 等内建 |
| `crates/edit` | 34 | hashline/sloppy/apply_patch/notebook；**-8570 行（归一/裁剪）** |
| `crates/web` | 11 | reader/render/select/remote/compress |
| `crates/vcs` | 10 | git diff/filter/mutate/open/patch/read；+2009/-277 |
| `crates/vfs` | 7 | msys/touch_server/changes/native |
| `crates/xfs` | 5 | glob/walk（遍历、并行、tree） |
| `crates/iso` | 2 | overlayfs/diff |
| `crates/ast` | 1 | block |
| `packages/natives` | 16 | index.d.ts/js、vcs.d.ts、loader-state、package.json、test |
| `scripts` | 18 | CI/release/codesign/install/nix/run-rs-task/session-stats/web-bench |
| `sdk` | 14 | go/python/rust 三套 `omp-rpc` |
| `python` | 11 | `robomp`（PR 评审机器人） |
| `nix` | 2 | bun.nix / package.nix |
| `patches` | 1 | `pe-library@2.0.3.patch` |
| `.github` | 1 | `ci.yml` |

### 1.3 crate 版本 / edition / MSRV（关键结论：**无 bump**）

`Cargo.toml`（workspace）`2c97..HEAD` 差异：

```diff
-version = "19.4.1"
+version = "19.5.1"
 edition = "2024"      # 不变
 rust-version = "1.101" # 不变
+ members: crates/vendor/candle-metal-kernels
+ [patch.crates-io] candle-metal-kernels = { path = ... }   # Metal 4.1 着色器回移
+ uuid = { version = "1.29.3", features = ["v4"] }
- xutf = "2.4"
+ xutf = "2.4.1"
 rustfmt.toml: ignore += "crates/vendor/candle-metal-kernels/**"
```

- **edition 仍为 2024、rust-version 仍为 1.101、`rust-toolchain.toml` 仍钉 `nightly-2026-11-08`** → 无 MSRV/edition/工具链变化。
- 仅 4 个 per-crate `Cargo.toml` 变动：`crates/edit`、`crates/shell`、`crates/vfs`、`crates/vendor/candle-metal-kernels`。
- 下游 `rust/ide/Cargo.toml` 现状：`version = "19.4.1"`，edition 2024、rust-version 1.101、toolchain `nightly-2026-11-08` —— **与上游基线一致，仅版本号需上抬**。

### 1.4 natives addon 导出/加载面（`packages/natives/native`）

`index.d.ts` 209KB，`2c97..HEAD` **+509/-115**。新增/改动/移除：

| 类别 | 变更 |
|---|---|
| 新增导出 | `chromiumDeviceId` `chromiumExit` `chromiumProcesses` `ChromiumProcess`（Windows 原生 Chromium 进程控制） |
| 新增导出 | `ConsoleInputReader` `ConsoleInputChunk` `startConsoleInputReader`（Windows 控制台批量输入） |
| 新增导出 | `TouchBroker` `TouchOwner` `TouchSession` `FileChangePrivacy` `isCredentialFileName`（touch 通道重构） |
| 新增导出 | `PipeStreamLineRequest` `PipeStreamLines` `ShellJobEvent` `ShellJobExit` `ShellJobInfo`（后台作业跟踪） |
| 新增导出 | `editDiffPreview`（编辑预览新入口） |
| 新增导出 | `VcsLogEntry` `VcsLogOptions` `VcsTreeDirEntry` `VcsTreeEntryInfo` `VcsGitDiscoverOptions` `VcsTreeNodeKind`（vcs log/tree） |
| 破坏改动 | `applyBinaryPatch(old,patch,out)` → `applyBinaryPatch(old,patch,out,expectedSize)` |
| 破坏改动 | `killProcessFamily(pids, options?)` → `killProcessFamily(pids)`（移除 options/KillProcessFamilyOptions） |
| 破坏移除 | `TtyWriter`（类）、`TouchScope`/`resolveTouchScope` |
| vcs.d.ts | `git(dir, options?)` / `requireGit(dir, options?)` 新增可选 options |

`native/index.js`（loader）同步：删 `TtyWriter`/`resolveTouchScope`；加 `ConsoleInputReader`/`TouchBroker`/`TouchOwner`/`chromium*`/`editDiffPreview`/`isCredentialFileName`/`startConsoleInputReader`/`VcsTreeNodeKind`。

---

## 2. P0（交付阻断）

### P0-1 worker 版本单一来源仍锁 19.4.0 —— 必须升至 19.5.1

- 证据（下游）：
  - `build/ide-tool-poc/package.json` → `"@oh-my-pi/pi-coding-agent": "19.4.0"`（**唯一版本源**，`scripts/lib/engine-version.mjs` 的 `ENGINE_VERSION_MANIFEST` 指向此文件）
  - `build/ide/package.json` → 同为 `19.4.0`（staging 复核入口）
  - `build/ide/dist/engine-version.json` → `{ "version": "19.4.0" }`
- 机制：`scripts/gen-engine-version.mjs` 由 `resolveEngineVersion()` 生成 `engineVersion.generated.ts`；`scripts/bundle-ide-tool.mjs` 在打包时按 `resolveEngineVersion()` 覆写 staging `package.json` 并写 `dist/engine-version.json`。
- 必改点：`build/ide-tool-poc/package.json` 的 `@oh-my-pi/pi-coding-agent` → **19.5.1**（单一源），随后 `build/ide/package.json`、`engine-version.json`、`engineVersion.generated.ts` 由脚本再生，**禁止手改多处造成漂移**。

### P0-2 `rust/ide` 需从 v19.5.1 重导并上抬工作区版本

- 证据（下游）：`rust/ide/Cargo.toml` `version = "19.4.1"`；`rust/ide/crates/natives/src/lib.rs` **仍含 `pub mod tty_writer;`，缺 `chromium`/`nonce`（`Test-Path` 均 False）**；`rust/ide/crates/vendor` **无 `candle-metal-kernels`**。
- 同步机制：`scripts/ide-rust/import-upstream.ts`（源 `D:/code/oh-my-pi` → `rust/ide`，拷 `Cargo.toml`/`Cargo.lock`/`crates`/`packages/natives` 等）+ `rename-map.ts`（`omp-`→`yuna-`、`pi_natives`→`yuna_natives`、`@oh-my-pi/pi-natives`→`@yuna-platform/ide-natives` 等脱敏）。
- 必改点（重导后自动/半自动落地，需逐项核对）：
  1. `Cargo.toml` 版本 `19.4.1`→`19.5.1`；新增成员/补丁 `crates/vendor/candle-metal-kernels`；新增 `uuid 1.29.3`；`xutf 2.4.1`。
  2. `crates/natives/src/lib.rs`：新增 `chromium`、`nonce`；**移除 `tty_writer`**。
  3. 新增 `crates/natives/src/chromium.rs`、`nonce.rs`；新增整目录 `crates/vendor/candle-metal-kernels/**`（含 `.metal`）。
  4. `Cargo.lock` 重生成；`rustfmt.toml` `ignore` 追加 candle 目录。
  5. `packages/natives`（`native/*.js|*.d.ts`、`package.json`）同步到 19.5.1。

### P0-3 natives 双变体重建到 19.5.1 并保持版本一致

- 下游**双变体**现状：
  - `build/ide/node_modules/@yuna-platform/ide-natives`（自建，`napi.binaryName = yuna_natives`，产物 `native/yuna_natives.win32-x64.node`，148MB）→ **19.4.1**
  - `build/ide/node_modules/@oh-my-pi/pi-natives` 及 `build/ide/vendor/@oh-my-pi/pi-natives` → **19.4.1**
- 一致性门禁：`scripts/bundle-ide-tool.mjs` 的 `replaceWorkerNatives`/`validateInternalNatives` 要求 `internalManifest.version === aliasManifest.version`；`scripts/natives-matrix.mjs` 校验各平台 leaf 同版本 fail-loud；`scripts/verify-worker-staging.ts` 探测 leaf addon 主入口+握手。
- 必改点：`scripts/ide-rust/build.ts`（`pnpm rust:build`）重编 `yuna_natives`，`pnpm natives:matrix` 全平台一致性，`bundle-ide-tool` 重新 vendor 两个包并保持 19.5.1 对齐。**未对齐将 fail-loud，阻断打包。**

---

## 3. P1（高优先）

### P1-1 vcs natives 新能力对账（`crates/vcs` +2009/-277）

- 上游新增：`VcsGitRepo.logCommits`（commit range/path/message 过滤）、`treeEntryInfo`/`readTreeDir`/`readTreeBlob`（不 checkout 读树）、`VcsDiffOptions.maxBytes` 拆分 `maxInputBytes`+`skipLargeFiles`、reftable numstat/hasDiff 修复、unborn HEAD/畸形 rename 报错、`vcsGitDiscover(options)`。
- 下游现状：`src/main/utils/aiRuntime/ide/chat/commit/ideNativesVcs.ts` 仅声明 5 个能力 `commitReconciled/diffBlobs/operationKind/readTreeKeepingSparse/applyPatch`，`assertRepoCapabilities` 硬校验这 5 个；`openPiVcsRepo` 走 `vcsGitDiscover(dir)`。
- 结论：新 API 为**增量**，不破坏现有 5 能力；但下游若要落地 `read(path, rev)` / `git://show`（post-tag `de03322b35` 替换 read rev 参数）需扩展 `PiVcsRepo` 接口与能力探测。
- 必改/待决：升级后回归 `ideNativesVcs.test.ts`、`selectiveCommitGuards.test.ts`；评估是否接入 `logCommits`/`readTree*`。

### P1-2 fs capability 原生行为变更影响下游 grep/glob

- 下游直连 fs capability：`src/main/utils/aiRuntime/native/nativeFsCore.ts` 调用 `getNativeApi('fs').grep/glob/search/hasMatch`（`nativeTypes.ts` 仅声明 diff/token/fs 三能力）。
- 上游相关变更：`crates/xfs`（glob 逗号无关 `{name}` 按字面处理、walk 256-listing 预读预算）、`crates/natives` 文本/搜索、`crates/builtins`（grep/sed 反向引用跨分支、lsof overlayfs 等，主要随内建 shell 生效）。
- 结论：`grep/glob` 行为在 19.5.1 有细节修正，下游 `nativeFsCore` 无需改签名，但需**对拍回归**（结果集/gitignore 级联/上限语义）。

### P1-3 addon 导出/加载破坏面

- 上游 `native/index.js` 删 `TtyWriter`、`resolveTouchScope`；loader-state 侧 `import.meta.dir` 相关（下游 `ideNativesVcs.ts` 已有 `patchNativeJs` 将 `import.meta.dir`→`import.meta.dirname` 的兜底）。
- 下游影响评估：`TtyWriter` 全仓 **无引用**（grep 空）；`resolveTouchScope`/`TouchScope` 下游无直连；新增 `TouchBroker/Owner/Session` 属上游内部演进。
- 必改：重导入后 `nativeTypes.ts` 无需变（仅用 diff/token/fs）；但若 `nativeAddonLoader` 的 `REQUIRED_EXPORTS` 将来扩到 shell/desktop，需同步新增导出名。

### P1-4 Windows Chromium 原生进程控制（browser-relay）

- 上游新增 `chromiumProcesses/chromiumExit/chromiumDeviceId`（`crates/natives/src/chromium.rs`，Windows browser-relay 进程控制/清理）。
- 下游现状：`src/main/utils/aiRuntime/ide/browser/v2/**` 自带 nativeHost/reclaim，回收逻辑在 JS 侧。可采纳原生能力以对齐回收/退出语义。
- 结论：机会型 P1（对齐能力，非交付阻断）。

---

## 4. P2 / P3 / N-A

### 4.1 P2（中）

| # | 项 | 说明 |
|---|---|---|
| P2-1 | `killProcessFamily` 去 options | 下游 `src/main/utils/aiRuntime/ide/eval/processTreeKillCore.ts` 声明 `killProcessFamily?: (pid:number)`（单参、无 options），与上游去 options 后兼容；但**上游入参为 `number[]`，下游按 `number` 断言**，属既有偏差，建议升级时复核真实调用。 |
| P2-2 | `applyBinaryPatch` +`expectedSize` | 下游未直连原生 `applyBinaryPatch`（`applyPatchShellCore.ts` 无该引用，走 worker），随 worker 19.5.1 自动生效；若 worker 内部调用需自洽。 |
| P2-3 | `PipeStreamInfo.kind` / `ShellJob*` | 后台作业/管道类型在 worker 内嵌 shell；下游 `ideChatService.ts` 未见 `PipeStreamInfo`/`.kind` 直用。升级 worker 后回归 shell 输出换行/作业跟踪。 |
| P2-4 | `DesktopCapabilities.displayCount?` 可选 | 下游 computer 为自有实现（`computer/types.ts` `displayCount: number` 由 `capabilities.ts` 探针生成，缺省 0），**不依赖原生 desktop 输出形状**；仅当透传 worker desktop 结果时需处理可选。 |
| P2-5 | `editDiffPreview` | 下游 `editorInlineDiff.ts` 用 jsdiff；可评估接原生预览，非必需。 |
| P2-6 | `packages/natives` windows-staging 测试 | 上游 `windows-staging.test.ts` +60、`tty-writer.test.ts` -54；下游有 `scripts/verify-worker-staging.ts`，建议对齐 staging 断言。 |
| P2-7 | `predict` candle-metal-kernels | 新增 vendor 仅当启用本地预测（Metal）时相关；下游未启用 predict 则纯增量。 |

### 4.2 P3（低 / 参考）

| 项 | 说明 |
|---|---|
| `scripts/**`（18） | `ci-build-upload`/`ci-release-build-binaries`/`ci-update-brew-formula`/`codesign*`/`release.ts`/`install.sh|ps1`/`gen-nix-bun`/`run-rs-task`/`session-stats`/`web-bench` —— 上游发布/签名/装包流水线，下游为自有 electron-builder + `scripts/ide-rust`，仅作参考。`run-rs-task.ts` 与下游 `scripts/ide-rust/build.ts` 职责重叠，可对照。 |
| `.github/ci.yml` | 上游 CI 触发条件（`.ts` 共享配置变更也触发），下游无对应 workflow。 |
| `nix/**`、`patches/pe-library@2.0.3.patch` | 下游非 Nix/非 Bun 打包链，无落点。 |

### 4.3 N-A（不适用）

| 项 | 理由 |
|---|---|
| `sdk/go|python|rust/omp-rpc`（14） | 下游无 `sdk/` 目录；RPC 由 worker 协议承载。**post-tag `70a428cdf5`、`b4245732f1` 仅改三套 `wire`（go/python/rust）**，为事件/字段增量，无争议，仅登记不搬运。 |
| `python/robomp`（11） | 下游无 PR 评审机器人等价物。 |
| `bazel/`、`infra/` | 无文件变更/无下游落点。 |
| `crates/shell|edit|web|ast|iso|vfs` 内部逻辑 | 下游主进程**不直连**原生 shell/edit/web/ast（`nativeTypes.ts` 仅 diff/token/fs）；这些改动随 `@yuna-platform/ide-natives` 重编与 worker 的 `@oh-my-pi/pi-natives` 一并带入，行为由 worker 消费，无需下游改码。 |

---

## 5. 破坏性 / 协议 / 依赖

### 5.1 natives 破坏性变更（基线 19.4.1 → 19.5.1）

| 版本 | 破坏项 | 下游直连影响 |
|---|---|---|
| 19.4.2 | `TouchOwner` 直接从 `TouchSession` 收报；移除 `reportTouch()`/JSON touch socket；移除 `resolveTouchScope()`/`TouchScope`；新增 `FileChangePrivacy`；`resolveSnapcompactFont()` 改 Promise | 无直连（N-A） |
| 19.4.3 | 移除 `TtyWriter`；新增 `ShellRunResult.outputIncomplete` | 无引用（N-A） |
| 19.4.5 | `DesktopCapabilities.displayCount` 变为可选 `number?` | 自有 computer 模型（P2-4） |
| 19.4.10 | `PipeStreamInfo.kind` 取代 `file`（`output`/`pipe`/`file`）；新增 `setsid`、后台作业按 id 跟踪/取消、按绝对行号读输出 | worker 内部（P2-3） |
| 19.4.11 | `applyBinaryPatch` 增加 `expectedSize`（写前校验） | 走 worker（P2-2） |
| 19.5.1 | vcs `maxBytes`/`maxInputBytes`/`skipLargeFiles` 语义调整；reftable numstat 修复 | 下游 5 能力不含 diff option（P1-1） |

### 5.2 协议 / 依赖

- 协议：`vcsGitDiscover(dir, options?)`、`git/requireGit(dir, options?)` 新增可选参数（向后兼容）；`read(path, rev)` / `git://show`（post-tag）需下游 vcs 适配层扩展。
- 依赖：workspace 增 `uuid 1.29.3`、`xutf 2.4→2.4.1`、新增 vendored `candle-metal-kernels`（Metal 4.1 回移，仅 predict/Metal 相关）。
- 下游 re-import 后 `Cargo.lock` 会随之重生成，须核对 `uuid`/`xutf`/candle 一致性。

---

## 6. 测试与验收（只读规划，本轮未执行）

> 遵守硬约束：未编译 Rust、未跑 build/test。以下为升级实施后的建议门禁与验收点。

| 步骤 | 命令（下游） | 期望 |
|---|---|---|
| 1 | `pnpm rust:build` | 从 `rust/ide` 重编 `yuna_natives`（19.5.1）成功；本机 `win32-x64` |
| 2 | `pnpm natives:matrix` | 全平台 leaf 版本一致 fail-loud 通过；本机仅 `win32-x64` 有产物 |
| 3 | `pnpm verify:worker-staging` | staging 安装、native 主入口、RPC 握手、leaf addon 校验通过 |
| 4 | `node scripts/bundle-ide-tool.mjs` | `internalManifest.version === aliasManifest.version`（19.5.1）；vendor 两包落地 |
| 5 | Jest：`ideNativesVcs.test.ts`、`nativeAddonLoader.test.ts`、`nativeFsCore` 对拍 | 5 能力探测/错误映射/grep-glob 结果集等价 |
| 6 | `pnpm rules:check` | 脱敏/注释/依赖放置/`localhost`/SSE/rust sanitized 全通过 |

对齐 phase11 结论：轻中量 crate 可编译、`omp-natives` 属重量级聚合不建议本机全量重编；本轮升级应**复用上游 19.5.1 产物 + 下游 `rust:build` 自建**，不新增全平台本机编译。

---

## 7. 风险与待决

1. **版本漂移风险（高）**：`build/ide/package.json` 与 `build/ide-tool-poc/package.json` 当前**都写 19.4.0**，但 `@yuna-platform/ide-natives` 与 `@oh-my-pi/pi-natives` 为 19.4.1 —— 已存在 worker/natives 版本错位。升级必须让三者同达 19.5.1，且以 `ide-tool-poc/package.json` 为唯一源再生其余。
2. **双变体一致性（高）**：`bundle-ide-tool` 的 `internalManifest==aliasManifest` 与 `natives-matrix` 会 fail-loud；漏改任一包即阻断打包。
3. **post-tag 登记边界（中）**：交付目标锁定 `v19.5.1`；`v19.5.1..HEAD` 34 提交中仅 `70a428cdf5`、`b4245732f1` 触达本轨（且仅 SDK wire 三件），无争议，**建议以 tag 为交付基线、对此二项仅登记不搬运**。
4. **平台矩阵（中）**：本轮只读、未实测其它平台；`win32-arm64/darwin/linux` 依赖 `natives-matrix` 门禁与上游产物。
5. **candle-metal-kernels（低）**：仅 predict/Metal 路径；若下游不启用本地预测可忽略，但 vendored 目录须随 re-import 带入以免 workspace 成员缺失报错。
6. **fs 行为回归（中）**：xfs glob/walk 与 builtins grep 的语义修正需对拍，避免结果集/级联静默变化。
7. **待决**：本轮是「仅登记必改点」还是「直接执行升级」？升级实施窗口是否与其它并行会话的 `src/main/**` 编辑隔离（按 AGENTS worktree 规则，长时调试须独立 worktree）。

---

## 8. 建议摘要

- **交付口径**：以 `v19.5.1` 为基线；post-tag 仅 SDK wire 增量登记。
- **3 个 P0**：① worker 版本单一源 19.4.0→19.5.1；② `rust/ide` 从 v19.5.1 重导并上抬版本（+candle-metal-kernels、+chromium/nonce、-tty_writer、uuid/xutf）；③ natives 双变体重建并保持版本一致。
- **4 个 P1**：vcs 新能力对账、fs（grep/glob）行为对拍、addon 导出/加载破坏面、Windows Chromium 原生进程控制采纳。
- **无 MSRV/edition/toolchain 变化**；破坏性集中在 natives TS 面（`applyBinaryPatch`、`killProcessFamily`、`PipeStreamInfo.kind`、`displayCount?`、`TtyWriter`/`TouchScope` 移除），下游直连面仅 diff/token/fs/vcs，绝大部分破坏项随 worker 升级消化。
- **N-A 明确**：sdk/{go,python,rust}、python/robomp、nix、bazel/infra、patches，以及 shell/edit/web/ast/iso/vfs 的 crate 内部逻辑（下游不直连）。
