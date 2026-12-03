# 第十一期第三轮深挖 - R3-11 Rust 扩展可行性评估

> 轨道：round 11 第三轮并行深挖 · Rust 专轨（R3-11：R5-R10 扩展可行性）
> 上游：`D:\code\oh-my-pi` @ `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1）
> 下游：`D:\code\me\yuan-platform`，已安装 `@oh-my-pi/pi-natives@19.2.1` leaf（addon 可加载，183 导出）
> 约束：只读；允许 `cargo check`；未改仓库源码；除本 evidence 外未写仓库文件；未执行 pnpm/typecheck/lint/Jest。

---

## 1. 背景与前置事实

- 上游 workspace 版本 `19.4.1`，`edition = "2024"`，`rust-version = "1.101"`，`rust-toolchain.toml` 钉 `nightly-2026-11-08`。
- 本机 Rust 工具链可用（前两轮已装 stable 1.100.1 + nightly-2026-11-08）；VS 2022 BuildTools 自带 cmake/ninja，默认不在 PATH。
- 下游 `build/ide/node_modules/@oh-my-pi/pi-{natives,coding-agent,agent-core}` 均为 **19.2.1**；IDE worker 通过 `@oh-my-pi/pi-coding-agent` 已间接加载 pi-natives。
- **关键结论（本轮实测）**：已安装的 19.2.1 addon 已具 `htmlToMarkdown`、`editInspect/editDiffString/EditSession/EditStore`、`astGrep/astEdit/astMatch/blockRangeAt`、`executeShell/shellBuiltins`、`FileLock`、`DesktopSession/AudioCapture/AudioPlayback/LiveWebRtcPeer`；**缺** 19.4.1 新增的 `renderHtml` 与 `Reader` 类。即 R5-R10 的多数能力**无需本机重编 Rust 即可落地**，瓶颈在「版本对齐 + 语义适配」而非「编译」。
- napi addon 为 Node-API（ABI 稳定）产物，Electron 主进程可直接 `createRequire(.node)` 加载（前两轮已验证）。

---

## 2. 各 crate 评估

### 2.1 `omp-web`（R5 web reader）
- Cargo 依赖：`html5ever 0.40`、`quick-xml 0.41`、`flate2`、`zstd`、`encoding_rs`、`regex`、`url`、`jiff`、`base64`、`memchr`、`smallvec`、`unicode-width`。**无平台 SDK、无 cmake、无 napi**。
- 模块面：`reader`(2224 行 sans-I/O Reader)、`render`、`select`(pipeline/rules)、`sites`（约 90 个站点规则：github/reddit/arxiv/wikipedia/npm/...）、`feed`、`decode`、`sniff`、`wall`、`embedded`、`write{mardown,text}`。
- 关键 API：
  - `render::render(html, page_url, &Options) -> Rendered`（`Format::{Markdown,Text}`，`Mode::{Auto,Full}`，`Hidden::{Drop,Reachable,All}`）。
  - `reader::Reader::{open,resolve}`；`Step::{Fetch,Browse,Done}`，`Output::{Page,Blob,Failed}` —— **所有网络/浏览器 I/O 由宿主执行**。
- napi 绑定在 `omp-natives`：19.4.1 暴露 `renderHtml` + `Reader` 类（sans-I/O 协议）；19.2.1 仅有 `htmlToMarkdown(html, {cleanContent,skipImages}) -> Promise<string>`，**无选定式正文提取**。
- 可复用度：高；集成成本取决于是否升级到 19.4.1（见 §5）。

### 2.2 `omp-edit`（R6 edit）
- 依赖：`omp-ast`（**默认 features = wasm**）、`omp-diff`、`omp-xfs`、`xutf`、`xxhash-rust`、`async-trait`、`parking_lot`、`thiserror`。
- 模式：`EditMode::{Replace,Patch,ApplyPatch,Hashline,Sloppy}`；`ModeEngine`、`StagedFile`、`session::Session`、`stream_json`（流式预览）、`EditStore`（快照/哈希/seen-lines）。
- napi：`editInspect(mode,argsJson)`、`editDiffString(old,new,path)`、`EditSession`(push/setArgsJson/finish/close)、`EditStore`(recordSnapshot/recordSeenLines/headText/byHashText/...)、`editGrammar/editDescription/editErrorKinds`。**19.2.1 已全部具备**。
- 注意：`omp-edit` 依赖 `omp-ast` 默认 wasm，**独立源码构建需 cmake/ninja**；但通过 pi-natives 使用则无此前置。错误文案与 TS 版逐字节一致（模型训练口径）。

### 2.3 `omp-ast`（R7 AST）
- 依赖：`ast-grep-core 0.41`、17 个 tree-sitter grammar（bash/c/cpp/css/diff/go/html/java/js/json/md/python/regex/rust/toml/typescript/yaml）+ 可选 `wasm`（wasmtime+cranelift，需 cmake）。
- `--no-default-features` 仅关闭 wasm（17 个链接语法可用）；默认 wasm 用于动态加载额外 grammar。
- 模块：`parse`/`search`/`ops`(ast-grep)/`outline`/`summary`/`block`/`parse_cache`/`language::{SupportLang,grammar}`。
- napi：`astGrep(AstFindOptions)`、`astEdit(AstReplaceOptions)`、`astMatch(AstMatchOptions)`、`blockRangeAt`、`warmBlockParse`、`enclosingBlockBoundaries`、`AstMatchStrictness`(cst/smart/ast/relaxed/signature/template)。**19.2.1 已具备**。

### 2.4 `omp-shell` + `omp-builtins`（R8 shell）
- `omp-shell`：嵌入式 bash 5.3 / zsh 方言、持久会话、minimizer；依赖 `pcre2-sys`（静态 PCRE2，需 C 工具链）、`omp-builtins`、`omp-vcs`(gix/jj-lib)、`postcard`、`windows-sys`(win)/`libc`(unix)。
- `omp-builtins`：约 50+ 进程内 coreutils（cat/grep/sed/ls/jq/find/diff/sort/awk/perl/rsync/tar...）；依赖 `uucore 0.8`、`onig`(C)、可选 `pcre2-sys`、`icu_*`、`jaq-*`、`rustix`、`nix`、`windows-sys`。**体量巨大（约 70k 行第三方移植）**。
- napi：`executeShell`、`runShellMain`、`shellBuiltins`、`shellReservedCommandNames`、`analyzeBashApproval`(19.4.1 新)、`ShellDeadline`(19.4.1 新)、`ShellVisualization`、`Shell`。**19.2.1 已有 executeShell/shellBuiltins**，缺 `analyzeBashApproval/ShellDeadline`。
- 可复用度：高但集成语义重（会话/信号/取消/超时），且会替换下游 Windows PowerShell 语义。

### 2.5 `omp-voice`（R10 voice）
- 依赖：`webrtc 0.21.1`（`webrtc-rs`，纯 Rust，无需 cmake）、`rtc 0.21.1`、`opus 0.4.0`（libopus C 绑定，需 C 工具链）、`windows-sys`(win)/`libc`(linux，dlopen Pulse/ALSA)。
- napi（在 natives）：`AudioCapture`(Float32 回调)、`AudioPlayback`(write/setGain)、`LiveWebRtcPeer`(pushAudio/setMuted/...)。**19.2.1 已具备**。
- 可复用度：中；重依赖主要在 opus 编解码与实时链路，非平台 SDK 矩阵那么夸张。

### 2.6 `omp-natives`（聚合 + R9/R10 载体）
- cdylib `pi_natives.<platform>.node`，183 导出；依赖 `omp-{ast(wasm),builtins,diff,edit,xfs,iso,predict,shell,vfs,voice,web}` + `webrtc/opus/tokenizers/resvg/syntect/pdf-inspector/xcap/uiautomation` + 三平台 SDK。**全量重编成本高，应复用发布产物**。
- `file_lock`：`FileLock`（Windows 命名互斥体 / Linux OFD 记录锁 / 其它 Unix flock）。**`installSqliteLockShim()` 仅 Linux 且针对 Bun SQLite**（实测 Windows 返回 `false`）。
- `desktop`：`DesktopSession`(listDisplays/listWindows/observe/menu/holdKeys/...)、`desktopWindowRoster`、`translateWindowsAltGrSequence` 等；`xcap`/`uiautomation`(win)、objc2(mac)、atspi/x11rb(linux)。

---

## 3. 编译实测

统一在 `D:\code\oh-my-pi`，cargo 走 `nightly-2026-11-08`；命令前注入 `%USERPROFILE%\.cargo\bin` + VS cmake/ninja。**注意：target 目录含历史产物，下列耗时为暖缓存，非冷编译。**

| 命令 | 耗时 | 结果 | 备注 |
|---|---:|---|---|
| `cargo check -p omp-web` | 7.5s | **exit 0** | 纯 Rust，无 cmake |
| `cargo check -p omp-edit` | 7.1s | **exit 0** | 经 `omp-ast` 默认 wasm 间接需 cmake/ninja（暖缓存已命中） |
| `cargo check -p omp-ast --no-default-features` | 0.4s | **exit 0** | 关闭 wasm，17 链接语法可用 |
| `cargo check -p omp-shell` | 未执行 | — | 依赖 pcre2-sys(C)+omp-builtins(巨量)，评估见 §2.4 |
| `cargo check -p omp-voice` | 未执行 | — | opus(C)+webrtc(纯 Rust)；按任务仅评估 |
| `cargo check -p omp-natives` | 未执行 | — | 聚合全平台，成本过高，复用发布产物 |

环境版本（实测）：`rustc 1.102.0-nightly (f5cedb83a 2026-11-07)`；cmake `3.31.6-msvc6`；ninja `1.12.1`；Node `v24.13.0`。
原始日志：`%TEMP%\r311-web.log`、`r311-edit.log`、`r311-ast.log`。

结论：**web/edit/ast 三 crate 本机可编译**；`omp-edit` 冷编前置是 cmake/ninja（因 omp-ast wasm）；`omp-shell/voice/natives` 不重编、走已发布 addon。

---

## 4. 下游落点（rg/实测）

| 能力 | 下游现状（文件） | 已原生？ | 落点性质 |
|---|---|---|---|
| web reader | `src/main/utils/ai/tools/openclaw/webFetch/*`（tool.ts 38.6KB、readabilityCore、readerChainCore 站点规则 reddit/readthedocs/sec-edgar、streaming* 流式解码、webExtractWorker 线程、botWall/renderedWall 浏览器兜底）+ `utils/webFetchUtils.ts`(turndown/linkedom/Readability) + `repository/documentConvert.ts`(turndown) | 否 | 新增「native 提取级」或替换 readability/basic 链 |
| edit | `openclaw/edit/tool.ts`（203 行，oldText/newText 精确替换）、`openclaw/applyPatch/tool.ts`（249 行，**unified diff** 自解析）；IDE worker 侧 edit 走 pi-natives | IDE 侧是；openclaw 侧否 | openclaw 的 replace/apply_patch 映射 `EditMode::{Replace,Patch}` |
| AST | `aiRuntime/prompt/ruleTypes.ts` 的 `astCondition`、`ide/chat/streamRules/*`（astCondition 注册但**无流匹配行为**）、`ai/tools/ide` 的 `ast_grep/ast_edit`（worker 原生） | worker 侧是；astCondition 否 | 用 `astMatch` 落地 astCondition 判定；openclaw ast |
| shell | `ai/tools/basics/executeCommand{Shell,Process}.ts`（spawn OS shell，Windows 优先 PowerShell 7）；IDE bash 在 worker 走 pi-natives | worker 侧是 | 替换主进程 OS-shell spawn 为嵌入式 bash |
| sqlite 锁 | `ai/tools/repository/{KnowledgeIndexStore,JobStore,VectorSearchDriver}`、`server/history/sqliteDriver`、`openclaw/utils/plugin-install-index` 等大量 better-sqlite3；已有自研文件锁 `ide/disasm/fileLock.ts`、`ide/stats/statsStoreLock.ts`、`ide/chat/ideSecurityScanStoreCore.ts:withSecurityScanFileLock` | 否 | 用 `FileLock`（Windows 命名互斥体）；`installSqliteLockShim` 不适用 |
| desktop/voice | `src/native/*.cpp`（binding.gyp `web-manage-pci`：desktop/capture/monitor/clipboard/microphone/speech...）；IDE worker computer 走 pi-coding-agent `ComputerSupervisor`→pi-natives `DesktopSession`；`aiAudio/{gptAudio,index}.ts` 为云 TTS/STT | desktop worker 侧是；C++ 遗留否；voice 本地否 | C++→`DesktopSession` 迁移；voice 本地采集按需 |

---

## 5. 可行性表（收益/方式/风险/工作量/建议轮次）

| 编号 | 能力 | 收益 | 集成方式 | 依赖/平台风险 | 工作量 | 建议轮次 |
|---|---|---|---|---|---|---|
| R5 | web reader | 高：纯 Rust 正文/MD、去 linkedom/readability/turndown、抗深嵌套栈溢出、~90 站点规则 | ①升级 19.4.1 用 `renderHtml`/`Reader` 插入 readerChain 新 stage；②或独立 `omp-web` napi 包装 crate | 中：19.2.1 无 renderHtml/Reader；Reader 需宿主实现 fetch/browse 循环；站点规则与现有 3 站点/回退链存在差异 | 中（renderHtml）/ 中大（全套 Reader） | 版本升级后；R5 紧随其后 |
| R6 | edit | 中高：openclaw replace/apply_patch 统一到 Rust、错误文案对齐模型训练 | 复用 pi-natives `editInspect/editDiffString/EditSession/EditStore`，`Replace`/`Patch` 模式 | 中：schema 差异（oldText/newText vs argsJson）、回执文案、hashline 双形态 | 中 | 版本升级后 |
| R7 | AST | 中：补 `astCondition` 流匹配（当前注册无行为）、openclaw 结构化搜索 | 复用 `astGrep/astEdit/astMatch` | 中：语法集合/版本、pattern 方言、Miss 语义 | 中 | 版本升级后；可与 R6 并行 |
| R8 | shell | 中：进程内 bash/coreutils、跨平台一致、无 fork | 复用 `executeShell/shellBuiltins` | **高**：替换 Windows PowerShell 语义、会话/信号/取消/超时、编码 | 大 | 最后 |
| R9 | sqlite 锁 | 低-中：跨进程正确性 | 复用 `FileLock` | 中：`installSqliteLockShim` 仅 Linux/Bun，Windows 无效；downstream 已有多处自研锁 | 小中 | 低优先，按需 |
| R10 | desktop/voice | desktop 中（统一窗口/截图/输入/无障碍）；voice 低（云端 TTS/STT 已够） | desktop 走 worker 已具备；C++ 迁移用 `DesktopSession`；voice 用 `AudioCapture/Playback/LiveWebRtcPeer` | **高**：平台 SDK/权限/ABI；C++ legacy 与 pi-natives 并存 | 大 | 最后 |

---

## 6. 优先级重排建议

### 6.1 对 R5-R10 的推荐顺序
原序 R5→R10 按「web→edit→AST→shell→锁→desktop/voice」基本合理，但基于本轮实测，建议插入「版本升级」并微调：

1. **R0'（前置，独立任务）**：pi-natives/pi-coding-agent 19.2.1 → 19.4.1 升级 + `createRequire(.node)` 兜底 + 导出 fail-loud 能力探测。这是 R5（Reader/renderHtml）、R8（analyzeBashApproval/ShellDeadline）的硬前置。
2. **R5 web reader（升级后立即做）**：先只接 `renderHtml` 作为 readability 的**并行/可选 stage**（保留旧链对拍），验收站点样本正文/MD 不降级；再评估升级到完整 `Reader` 的 fetch/browse 协议。
3. **R6 edit → R7 AST（可并行）**：均只做「openclaw 主进程工具对齐到已存在 natives」，不改 worker 路径。R7 顺带落地 astCondition 流匹配。
4. **R9 sqlite 锁（按需小补丁）**：仅把自研文件锁统一到 `FileLock`（Windows 命名互斥体），**不引入** `installSqliteLockShim`（Linux/Bun 专属）。
5. **R8 shell**：暂缓；除非要「无 OS shell 的跨平台一致执行」硬需求。
6. **R10 desktop/voice**：C++ 桌面迁移与本地语音均属大工程，列为长尾。

### 6.2 特别判断
- **R5 是否值得在 R1-R4 后立即做？** 值得，但**必须先完成 19.4.1 升级**；否则 19.2.1 只有 `htmlToMarkdown`（无选定式正文/站点规则），收益不足以替换现有 webFetch 链。建议「升级 → renderHtml 并行 stage 灰度」两步走，禁止一次性删除 Readability/站点链。
- **edit/AST 是否应等 worker 19.4.x 稳定？** 不必等「稳定」，但**应与版本升级同批**：edit/ast 在 19.2.1 addon 已完整可用，真正风险是「worker 与主进程两份 natives 版本不一致」；统一到 19.4.1 后再接入可避免二次适配。若升级受阻，可先在 19.2.1 上做 openclaw edit/ast，但需在加载层做导出探测。

---

## 7. 风险

1. **版本偏斜（高）**：主进程 leaf 与 worker 均为 19.2.1，上游 19.4.1；`renderHtml/Reader/analyzeBashApproval/ShellDeadline` 缺失。直接调用缺失导出会 `undefined is not a function`，必须能力探测。
2. **web reader 行为漂移（中高）**：上游 ~90 站点规则 + 回退策略与下游现有 3 站点（reddit/readthedocs/sec-edgar）+ readability/basic/plain/firecrawl + botWall/browser 兜底差异大；需金样对拍，保留可回退开关。
3. **Reader sans-I/O 协议成本（中）**：完整 `Reader` 要求宿主自己执行 `Fetch/Browse` 步骤并回填响应；下游已有 fetch/浏览器能力，但接线与超时/重试语义需重建。
4. **edit schema 不兼容（中）**：openclaw `edit` 是 oldText/newText+行范围；`omp-edit` 是 argsJson（replace/patch/apply_patch/hashline/sloppy）。`applyPatch` 是 unified diff → `Patch` 模式，而非 `ApplyPatch`(Codex `*** Begin Patch`)，映射需明确。
5. **构建前置（中）**：`omp-edit` 经 `omp-ast` 默认 wasm 需 cmake/ninja；独立 `omp-web` addon 需新增 napi 包装 crate 与跨平台矩阵。
6. **shell 语义替换（高）**：下游 Windows 明确以 PowerShell 7 执行并处理编码/CVE-2024-27980 cmd 包装；改用嵌入式 bash 会改变命令方言、脚本与输出。
7. **sqlite 锁不通用（中）**：`installSqliteLockShim` 仅 Linux + Bun SQLite；Windows/Electron 下无效。只有通用 `FileLock` 可移植。
8. **仅验证 win32-x64**：arm64/darwin/linux 未验证，沿用 `natives-matrix` 门禁。
9. **napi 加载路径**：Node v24 下 `import.meta.dir` 为 undefined；统一 `createRequire(.node)`（已验证）。
10. **desktop C++ 与 pi-natives 并存（中高）**：`src/native/*.cpp`（binding.gyp）仍承载 wallpaper/系统监控/麦克风等；迁移到 `DesktopSession` 需逐能力替换，不能一刀切。

---

## 8. 本轮只读声明

- 仅执行了只读探测与 `cargo check`；未修改上游或下游源码；未重编 `pi_natives`；未写除本文件外的仓库文件。
- 编译耗时含暖缓存，冷编需按 §3 前置注入 cmake/ninja。
