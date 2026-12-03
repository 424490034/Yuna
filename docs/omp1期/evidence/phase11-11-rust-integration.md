# 第十一期证据 - 11 Rust 集成

> 轨道：round 11 Rust 集成专轨
> 上游：`D:\code\oh-my-pi`，HEAD `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1）
> 下游：`D:\code\me\yuan-platform`
> 约束：除本 evidence 文件外未改任何仓库源码；未执行 pnpm/typecheck/lint/Jest；仅做 Rust 工具链安装、Rust 构建/测试与只读探测。

---

## 环境探测与安装（命令+版本+结果）

### 初始探测（安装前）

| 命令 | 结果 |
|---|---|
| `rustc --version` | 未找到（`rustc` 不是可识别的 cmdlet） |
| `cargo --version` | 未找到 |
| `rustup --version` | 未找到 |
| `winget --version` | 未安装 winget（无法走 winget 路线） |
| `vswhere -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64` | 命中 `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools`（MSVC 工具链已具备） |
| `Get-Command cl.exe,link.exe` | 均不在 PATH（cc-rs 构建期可通过 VS 注册表自定位） |
| 网络 HEAD `static.rust-lang.org/.../rustup-init.exe` | 200，Content-Length 12839424 |

### 安装实测

| 步骤 | 命令 | 耗时 | 结果 |
|---|---|---|---|
| 下载 rustup-init | `Invoke-WebRequest .../rustup-init.exe` | 2.2s | 12,839,424 字节 |
| 安装 stable | `rustup-init.exe -y --default-toolchain stable --default-host x86_64-pc-windows-msvc --profile default` | 35.6s | 成功，`rustc 1.100.1 (20ddd0171 2026-11-25)` / `cargo 1.100.1 (3acc79c0c 2026-11-05)` / `rustup 1.29.3` |
| 安装上游钉版 nightly | `rustup toolchain install nightly-2026-11-08 --profile minimal --component rustfmt,clippy` | 成功 | `rustc 1.102.0-nightly (f5cedb83a 2026-11-07)`，满足上游 `rust-version = "1.101"` |

### 关键环境事实

- 上游 `rust-toolchain.toml` 钉 `channel = "nightly-2026-11-08"`；stable 1.100.1 低于 `rust-version 1.101`，直接在上游目录跑 cargo 会触发 rustup 自动切换该 nightly。已显式安装并存。
- VS 2022 BuildTools 自带 `cmake.exe` 与 `ninja.exe`，但**不在 PATH**：
  - `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe`
  - `...\CMake\Ninja\ninja.exe`
  - 上游 `.cargo/config.toml` 设 `CMAKE_GENERATOR = "Ninja"`、`PCRE2_SYS_STATIC = "1"`；`omp-ast` 默认 feature `wasm` 拉 wasmtime，需要 cmake。把上述两条目录加入 PATH 后默认构建通过。
- Node `v24.13.0`；**bun 未安装**；本机 Node 下 `import.meta.dir === undefined`（影响 pi-natives 的 ESM loader，见「阻塞与风险」）。
- `pkg-config` / `perl` 不在 PATH（当前显式检查的 crates 未依赖它们）。

---

## 上游 crates 工具面（表：crate|职责|公开面|平台|可复用度）

| crate | 职责 | 公开面（lib/README/napi） | 平台依赖 | 可复用度 |
|---|---|---|---|---|
| `omp-ast` | tree-sitter 解析、ast-grep 搜索/替换、代码块/outline/summary | `parse`/`search`/`ast-grep`、`SupportLang`、`outline`、`summary`、`block`；napi: `astGrep/astEdit/astMatch/blockRangeAt/getSupportedLanguages` | 多 grammar；默认 `wasm`(wasmtime+cmake) | 高（关 wasm 可 12.6s 编译） |
| `omp-builtins` | 嵌入式 shell 的进程内 coreutils + 进程内建（cat/grep/sed/ls/jq/find/diff/sort…约 50+） | `extras::run` + `Host` 契约；每命令一个 feature | unix/windows 分支；perl/rsync/tar 等重依赖默认开 | 中（体量大、需 Host 注入） |
| `omp-diff` | jsdiff v9 兼容的 Myers diff（行/词/结构化补丁，UTF-16/UTF-8 双入口） | `line_runs_str`/`diff_lines_u16`/`diff_words_u16`/`structured_patch_hunks_*`/`myers_diff*`；napi: `diffLines/diffWords/diffLineRuns/diffLineRunsWithin` | 仅 `xutf`，无平台 SDK | **极高（10.1s 编译，12 单测通过）** |
| `omp-edit` | 编辑引擎：apply_patch/patch/replace/hashline 解析匹配、流式 session、diff 生成 | `ModeEngine`/`EditMode`/`StagedFile`/`session::Session`；napi: `editInspect/editDiffString/EditSession/EditStore` | 依赖 ast/diff/xfs/vfs | 高 |
| `omp-iso` | 跨平台隔离/copy-on-write（APFS/overlayfs/ProjFS/Rcopy） | `IsolationBackend`、`cow` | macOS/Linux/Windows 各自后端 | 中（场景特定） |
| `omp-predict` | 词补全（ngram/SmolLM2/Apple） | `open`/`Predictor`/`Query`；napi: `TextPredictor` | macOS 可选 Metal/candle | 中 |
| `omp-shell` | 嵌入式 bash 5.3 + zsh 方言、持久会话、内置命令 | `Shell`/`execute_shell`/`execute_shell_streams`/`minimizer`/`Session`；napi: `executeShell/shellBuiltins/shellReservedCommandNames` | unix/windows；pcre2 | 高（但体量大） |
| `omp-vcs` | 进程内 git(gitoxide)/jj 抽象 | `GitRepo`/`JjWorkspace`/`detect`/`Repo`；napi: `vcsGitDiscover/vcsDiscover/vcsJjDiscover/vcsJoinPatches/vcsValidateHunkSelections` | unix/windows | 高（下游已用） |
| `omp-vfs` | 可注入异步文件系统（VFS/URL scheme） | `Fs`/`BlockingFs`/`FileSystem` | unix/windows（xattr/管道） | 高（基建层） |
| `omp-voice` | 麦克风采集/播放/WebRTC 实时对讲 | `audio`/`live::LivePeerCore`；napi 由 natives 包 `AudioCapture/AudioPlayback/LiveWebRtcPeer` | Linux/Win 音频后端；webrtc/opus | 中（重依赖） |
| `omp-web` | HTML 选取、正文/Markdown 渲染、sans-I/O reader | `reader`/`render`/`select`/`decode`/`feed`/`sites`/`Hidden` | 无平台 SDK（html5ever 等） | **高（14.9s 编译）** |
| `omp-xfs` | 并行遍历/glob/content search/文件变更通知 | `walk`/`glob`/`grep`/`pattern`/`ignore`/`watch`；napi: `grep/glob/search/fuzzyFind/DirectoryWatcher` | unix/windows（ReadDirectoryChangesW 等） | 高 |
| `omp-natives` | napi 聚合 cdylib `pi_natives.<platform>.node` | 183 个导出（grep/glob/diff/edit/shell/vcs/web/pdf/tokens/desktop/voice…） | Linux/macOS/Windows 全平台 SDK | 高（产物形态） |
| `crates/vendor/*` | grep-searcher 分块搜索补丁、jaq-* 取消语义、napi 隔离修复、tree-sitter-go 语法修复 | 随对应 crate 导出 | — | 中（补丁层） |
| `sdk/rust/omp-rpc` | Rust RPC SDK | RPC 客户端/服务 | — | 待评估（本轮未读） |

Native 产物：`crates/natives` 产出 cdylib，包名固定为 `pi_natives`，成品 `pi_natives.<platform>.node`（本机实测为 `pi_natives.win32-x64-baseline.node`）。分发由 `packages/natives`（`native/*.js`、`scripts/build-bindings.ts`、`embed-native.ts`、`gen-npm-packages.ts`）完成；`build-bindings.ts` 会通过 vswhere 自动补 cmake/ninja 到 PATH。

---

## 构建可行性实测

统一在 `D:\code\oh-my-pi` 下执行，cargo 走 `rust-toolchain.toml` 的 `nightly-2026-11-08`。

| 命令 | 耗时 | 结果 |
|---|---|---|
| `cargo metadata --no-deps --format-version 1` | 13.6s | exit 0；识别 19 个 workspace 包（13 业务 + 5 vendor + tree-sitter-go） |
| `cargo check -p omp-diff` | 10.1s | **exit 0** |
| `cargo test -p omp-diff` | 2.9s | **exit 0**，`12 passed; 0 failed` |
| `cargo check -p omp-vfs` | 15.9s | **exit 0** |
| `cargo check -p omp-iso` | 0.7s | **exit 0** |
| `cargo check -p omp-ast`（默认 wasm） | 15.9s | **exit 101**：`failed to spawn cmake: program not found`（wasmtime build.rs） |
| `cargo check -p omp-ast --no-default-features` | 12.6s | **exit 0**（关闭 wasm 后 17 个链接语法可用） |
| `cargo check -p omp-ast`（PATH 加 VS cmake/ninja） | 24.0s | **exit 0** |
| `cargo check -p omp-xfs` | 0.3s | **exit 0**（已被 ast 拉入，命中缓存；有 `unused_dependencies: serde_json` 警告） |
| `cargo check -p omp-web` | 14.9s | **exit 0** |
| `cargo check -p omp-natives` | 未执行 | 依赖 webrtc/opus/tokenizers/resvg/syntect/pdf-inspector + 三平台 SDK，最重；见「阻塞与风险」 |

结论：**本机 Rust 工具链完全可用**；轻/中量 crate（diff/vfs/iso/ast/xfs/web）均可编译，omp-diff 可跑测试。`omp-ast` 默认构建的唯一前置是把 VS 自带 cmake/ninja 加入 PATH。`omp-natives` 属重量级聚合，不建议本机重编，优先复用已发布产物。

---

## 下游 Rust 化候选（表：能力|现状|对应 crate|收益|方式|风险|工作量）

| 能力 | 现状（下游文件） | 对应 crate | 收益 | 集成方式 | 风险 | 工作量 |
|---|---|---|---|---|---|---|
| **diff** | `src/main/.../commit/changeLineDeltaCore.ts`、`selectiveAttributionCore.ts`、`src/renderer/.../yuna/utils/acpToolDiff.ts`、`editorInlineDiff.ts`、`useFileOperations.ts` 均用 npm `diff`(jsdiff) | `omp-diff` / napi `diffLines/diffWords/diffLineRuns` | 与 jsdiff v9 逐字节兼容的 Myers 核心，统一主/渲染侧算法，去掉 JS 大文本 diff 开销 | 复用 pi-natives（已验证导出可用）经 nodeServer 暴露；或独立 `yuan-diff` addon | 低（纯函数、无平台依赖） | 小 |
| **tokenizer 计数** | `src/renderer/.../GroupChat/utils/tokenCounter.ts`、`src/main/.../gateway/routes/messages.ts`、`nodeServer/router/openclaw/groupChat/orchestration.ts` 用 `gpt-tokenizer`(o200k_base) | napi `countTokens`（多编码：o200k/cl100k/claude/qwen/deepseek/kimi/glm/minimax/gemma…） | 一套本地多模型精确计数，替代多份 JS BPE/降级估算，归一到同一编码口径 | 复用 pi-natives `countTokens` | 中（主/渲染多处调用面；编码映射需对齐） | 中小 |
| **grep / 文本搜索** | `src/main/.../openclaw/grep/tool.ts` 自实现 `readdir` 递归 + 正则（非 ripgrep）；IDE worker 侧已是 ripgrep 语义（`searchMatchColumns.ts` 注释） | `omp-xfs` / napi `grep` | 并行遍历 + gitignore + SIMD 扫描，主进程 grep 大幅提速与一致化 | 复用 pi-natives `grep` | 中（参数/输出契约、编码、分页提示需对齐） | 中 |
| **glob / 文件遍历** | `src/main/.../openclaw/glob/tool.ts` 用 `globby`；多处 `fs.readdir` 手写遍历 | `omp-xfs` / napi `glob` | gitignore 级联 + 并行 walk，替代 globby 与手写递归 | 复用 pi-natives `glob` | 中（glob 方言、排序/上限语义） | 中 |
| **编辑 / apply_patch / hashline** | `src/main/.../openclaw/applyPatch/tool.ts`、`aiRuntime/ide/exec/{shellCommandCore,applyPatchShellCore}.ts` 自行解析/应用；IDE worker 侧已有 natives edit | `omp-edit` / napi `editInspect/editDiffString/EditSession/EditStore` | 编辑模式解析/预览/原子落盘统一到 Rust，错误文案与模型训练一致 | 复用 pi-natives edit | 中（hashline/replace 双形态、回执文案兼容） | 中大 |
| **AST / outline / ast-grep 条件** | `src/renderer/.../yuna/extensions/extHostEntry.ts`（Monarch/tokenization）、`aiRuntime/prompt/ruleTypes.ts` 的 `astCondition` | `omp-ast` / napi `astGrep/astEdit/astMatch/blockRangeAt` | 统一多语言 AST 搜索/替换/大纲 | 复用 pi-natives ast | 中（语法集合/版本） | 中 |
| **shell builtins** | `src/main/.../ide/exec/shellCommandCore.ts` 命令派发；IDE worker 侧执行 | `omp-shell`/`omp-builtins` / napi `executeShell/shellBuiltins` | 无 fork 的进程内 coreutils，跨平台一致 | 复用 pi-natives shell | 中高（会话/信号/取消语义） | 大 |
| **vcs / commit** | `src/main/.../commit/piNativesVcs.ts` **已在用** `@oh-my-pi/pi-natives` 的 vcs | `omp-vcs` | 已集成；剩余为版本升级（本地 leaf 19.2.1 → 19.4.1）与能力补齐（如 `analyzeBashApproval` 缺失） | 复用（已具备） | 低 | 小（升级/校验） |
| **sqlite 锁** | `src/main/.../openclaw/utils/plugin-install-index.ts`(better-sqlite3)、`src/server/history/sqliteDriver.ts` | napi `FileLock` / `sqlite-locks` | 跨进程文件锁正确性（OFD 等），减少 sqlite 锁竞争/损坏 | 复用 pi-natives `FileLock` | 中（锁语义/超时） | 小中 |
| **web reader** | `src/main/.../openclaw/webFetch/readabilityCore.ts`、`web/providers/api/FetchProvider.ts`、`repository/documentConvert.ts`(turndown) 用 `@mozilla/readability`+`linkedom`+`turndown` | `omp-web` | 纯 Rust HTML→正文/Markdown，减少 DOM 依赖与栈溢出风险 | 复用 pi-natives web | 中（站点规则/回退链差异） | 中 |
| **desktop / computer** | `src/native/desktop.cpp`、`monitor.cpp`、`capture.cpp`、`clipboard.cpp`（binding.gyp 旧 native） | `omp-natives` desktop（uiautomation/xcap） | 统一桌面窗口/截图/输入/无障碍 | 新 addon 或复用 | 高（平台 SDK/权限/ABI） | 大 |
| **voice** | `src/main/utils/aiAudio/*`（云 TTS/STT）、`src/native/microphone.cpp` | `omp-voice`（webrtc/opus） | 本地采集/播放/实时对讲 | 复用 pi-natives voice | 高（webrtc/opus/cmake 重依赖） | 大 |

补充：本机 `build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node` 实测导出 183 个符号，含 `grep/glob/fuzzyFind/search/countTokens/diffLines/diffWords/editInspect/editDiffString/executeShell/shellBuiltins/vcsGitDiscover/astGrep/astEdit/FileLock/DirectoryWatcher/EditSession/DiffStream` 等（`analyzeBashApproval` 在此 19.2.1 基线版为 undefined）。

---

## 最小 PoC 方案

### 推荐：diff 能力复用 pi-natives（已实测跑通）

**选择理由**：`omp-diff` 零平台依赖、可 10s 编译、12 单测通过；下游 `diff`(jsdiff) 使用点明确且为纯函数；pi-natives 已随 `build/ide` 安装，**无需本机重编 Rust 即可验证**。

**加载方式（实测有效）**：
- 产物：`D:\code\me\yuan-platform\build\ide\node_modules\@oh-my-pi\pi-natives-win32-x64\pi_natives.win32-x64-baseline.node`
- 直接 `createRequire(...)(addon)` 加载，实测：
  - `diffLines('a\nb\n','a\nc\n')` → `[{value:'a\n'},{value:'b\n',removed},{value:'c\n',added}]`
  - `diffWords('hello world','hello there world')` → 正确三段落
  - `countTokens('hello world')` → `2`

**接入路线**：
1. 主进程新增一个 nodeServer 路由（POST），内部按现有 `piNativesVcs` 的「根目录探测 + 动态加载」模式加载 addon，导出 `diffLines/diffWords`。
2. 渲染侧经 `useRequest` 调用，替换 `src/renderer/.../yuna/utils/acpToolDiff.ts` 与 `editorInlineDiff.ts` 的 `diff` 调用（**本轮不改**）。
3. 若 Node/Electron 下 ESM loader 不可用（当前 Node `import.meta.dir` 为 undefined），回退到 `createRequire` 直接加载 `.node`（已验证）。

**备选：独立轻量 addon `yuan-diff`**
- 新建 napi crate，`path` 依赖 `D:\code\oh-my-pi\crates\diff`（MIT，仅依赖 `xutf`；若跨仓不便则复制该 crate）。
- `cargo test -p omp-diff` + `cargo build --release` 后在 Node 侧 require 验证。

**验收命令（只读/临时目录，不触业务源码）**：
```powershell
# 1) Rust 侧
cd D:\code\oh-my-pi
cargo test -p omp-diff            # 期望 12 passed
# 2) 原生加载与功能
node C:\Users\1\AppData\Local\Temp\opencode\poc-diff2.cjs
#    期望 diffLines/diffWords/countTokens 均为 function 且输出正确
# 3) 与 jsdiff 对齐（后续任务）：固定 old/new 语料，断言结构等价（added/removed/value/count）
```

---

## 阻塞与风险

1. **loader 与 Node 运行时差异（高优先）**：pi-natives 的 `native/loader-state.js` 使用 `import.meta.dir`；本机 Node `v24.13.0` 下该值为 `undefined`，导致 `native/index.js` 动态导入抛 `ERR_INVALID_ARG_TYPE`。上游 `engines` 要求 `bun >= 1.4.4`。在 Electron 主进程是否正常需实测；否则统一走 `createRequire(.node)` 或修复 loader 兜底。
2. **版本偏斜**：本地已安装 leaf 为 `19.2.1`，上游 workspace 为 `19.4.1`；实测 `analyzeBashApproval` 在 19.2.1 基线 addon 缺失。直接依赖新导出会失败，需先升级 `pi-natives` 产物或做存在性判断。
3. **cmake/ninja 前置**：`omp-ast` 默认 `wasm` 与 voice/webrtc 构建依赖 cmake+ninja，VS 自带但不在 PATH；CI/新机需显式加入。
4. **omp-natives 全量重编成本高**：webrtc/opus/tokenizers/resvg/syntect/pdf + 全平台 SDK，本地不现实；应复用发布产物，仅对独立轻量 crate 做本地构建。
5. **跨平台矩阵**：本机仅验证 `win32-x64`；`win32-arm64/darwin/linux` 未验证，沿用现有 `scripts/natives-matrix.mjs` 门禁。
6. **bun 缺失**：`packages/natives/scripts/build-bindings.ts` 依赖 `bun`；本机无 bun，若要走上游构建脚本需先装 bun（本轮未装）。
7. **编码/语义漂移**：grep/glob/web 的方言与回退链、tokenizer 编码映射、edit 错误文案需逐项对齐，避免行为回归。

---

## 建议任务卡

| # | 任务 | 范围 | 验收 |
|---|---|---|---|
| T1 | 统一 diff 原生入口 | 新增 nodeServer 路由封装 `diffLines/diffWords`；渲染侧替换 jsdiff 调用点 | Jest 金样对拍 jsdiff；实测大文本不卡顿 |
| T2 | pi-natives 版本升级与加载兜底 | 升级 leaf 至 19.4.1；为 Node/Electron 增加 `createRequire(.node)` 兜底并校验 183+ 导出存在性 | 加载成功；缺失导出 fail-loud |
| T3 | tokenizer 计数统一 | 用 `countTokens` 替换 `gpt-tokenizer` 主/渲染多处；建立模型→编码映射表 | 计数误差与目标模型一致；回归对拍 |
| T4 | 主进程 grep/glob 原生化 | `openclaw/grep|glob/tool.ts` 改走 `grep/glob` natives | 结果集与旧实现等价；gitignore 级联正确 |
| T5 | web reader 原生化评估 | `webFetch` 回退链接入 `omp-web`，保留 Readability 供对拍 | 站点样本正文/Markdown 质量不下降 |
| T6 | sqlite 文件锁接入 | `plugin-install-index`/history 存储接入 `FileLock` | 多进程并发一致性测试 |
| T7 | 构建前置固化 | 文档/脚本固化 VS cmake+ninja PATH 注入；记录 nightly 钉版 | 新机一键 `cargo check -p omp-ast` 通过 |

> 本轮只产出上述方案与实测证据，不改业务源码。
