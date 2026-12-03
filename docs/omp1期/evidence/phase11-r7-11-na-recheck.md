# 第十一轮 R7-11：既有 N/A 项复核与「逻辑可搬运性」提取

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-11。
> 上游只读：`D:\code\oh-my-pi`，`v19.2.1`（`b55cd1bb`）→ `v19.4.0`（`b28a3d93`）；`v19.4.1`（`4d358eb9`）仅作分析，交付目标仍是 19.4.0。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`）；工作区存在其他会话改动，本文**只写本文件**，未改业务代码、未提交、未改上游、未安装/构建/跑测试。
> 输入：`66` §4/§5.2、`67` §6、`phase11-r6-11` §2/§4、`phase11-r5-05`，辅以 R3/R4/R5 相关证据与上游 tag 只读 `git diff/ls-tree/grep`。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **复核 18 项**（66 §4 + 67 §6 + R6-11 §4 的 N/A/延后项）：`整体 N/A 10`、`UI N/A + 逻辑可搬 3`、`已消费/非独立 N/A 3`、`方向冲突非 N/A 1`、`环境延后 1`。
2. **核心修正**：66/67 把 Rust 工具面（shell/edit/AST/desktop/web reader）普遍描述为「下游自研、Rust 化大工程延后」，但实际多数能力**已由 worker 的 `@oh-my-pi/pi-coding-agent` 通过 `pi-natives` 传递消费**；W0 升级 worker/natives 后会自动带入新版逻辑，真正需要的不是「重写 Rust」，而是**行为验证 + UI 呈现 + 少量独立接线**。
3. **真正的逻辑可搬切面 3 项（+1 弱）**：collab 协议 v1→v3、web reader 站点规则/升级链（供下游自有 `webFetch`）、shell 审批 AST / RunTrace（需接线）；TUI transcript 搜索/选中状态机价值弱、暂不搬。
4. **过时结论 6 处**：`collab-web 无对应物`、`desktop 旧 C++/延后`、`voice 无语音链路`、`web reader 需 19.4.1/独立 Rust 候选`、`Rust shell/edit/AST 大工程延后`、`Bazel 零变更`。
5. **重要负结论**：`shellMinimizer` 在 19.2.1 已存在且默认开启（`crates/shell/src/minimizer` 区间仅 2 行改动），**不是本轮新增**；不应作为搬运候选。
6. **待决 6 项**（collab v3 是否对齐、web reader 双路径收敛、审批 AST 接线、19.4.1-only 能力、站点规则搬迁范围、多平台 natives 环境）。

---

## 2. N/A 复核表

> 判定口径：`整体 N/A`=UI 与底层逻辑均无落点；`UI N/A + 逻辑可搬`=UI 不搬但可提取独立逻辑；`已消费`=逻辑已通过 worker/native 使用，仅需版本验证；`非 N/A`=原判据不成立；`延后`=能力成立但受环境阻塞。
> `up:` 指上游 `D:\code\oh-my-pi`，`down:` 指下游 `D:\code\me\yuan-platform`。

| # | 项 | 66/67 原结论 | 复核判定 | 依据（可验证） | 建议 |
|---|---|---|---|---|---|
| 1 | `packages/tui` 全部 | 永久排除（架构不消费） | **整体 N/A**（弱逻辑亦不搬） | 区间 148 文件变更（`git diff --shortstat v19.2.1 v19.4.0 -- packages/tui`）；下游已有 chord keybinding（`down:src/renderer/packages/ide/src/features/yuna/components/editor/grid/__tests__/editorCommands.test.ts:141`）与聊天搜索（`down:.../components/shell/EditorChatRail.tsx:170`）；TUI 快捷键状态机见 `up:packages/tui/src/term/keymap.ts:17`、`up:packages/tui/src/dispatch.ts:12` | 维持 N/A；只记录 transcript 搜索/选中状态机为弱候选 |
| 2 | CLI flag 面 / `omp mv/toks/debug` | 永久排除（无 CLI 载体） | **整体 N/A** | `up:packages/coding-agent/src/cli/args.ts:181`（`parseArgs`）、`up:.../cli/completion-gen.ts:169`；下游为 Electron IDE，无 CLI 入口；R5-05 §2.6 仅证明下游 import `cli/browser-relay-cli` 子路径，非 flag 面 | 维持 N/A；命令解析/补全无可搬落点 |
| 3 | `collab-web` | 无对应物 | **UI N/A + 逻辑可搬（协议）** | 原判据不成立：下游有完整 collab 子系统（`down:src/main/utils/aiRuntime/ide/collab/collabRegistry.ts:131`、`relayGuestSession.ts`、`nodeServer/server/ideAsync/collabRpc.ts`、renderer `components/settings/collab/CollabSharedSessionView.tsx`）；但协议落后：下游 `COLLAB_PROTOCOL_VERSION = 1`（`down:.../collab/types.ts:7`）vs 上游 `COLLAB_PROTO = 3`（`up:packages/wire/src/index.ts:433`） | 仅看 web 前端 N/A；协议 v3 作为候选（见 §5-N1） |
| 4 | `metaharness` | 无对应物 | **整体 N/A** | 上游为内部评测台：`up:packages/metaharness/package.json`（"Unified benchmark runners … web dashboard"）、`up:.../src/compaction/fresh.ts:1-20`、`benchmarks.ts:20-40`；下游无 agent benchmark 服务，产品不消费 | 维持 N/A；benchmark prompt 非产品逻辑 |
| 5 | Bazel 平台改名 | 下游无 Bazel；区间零变更 | **整体 N/A（依据部分过时）** | 下游根目录无 Bazel 文件；但「零变更」仅对 `BUILD.bazel/.bazelrc/.bazelversion` 成立；`MODULE.bazel`、`MODULE.bazel.lock`、`bazel/patches/opusic-sys-install-libdir.patch`、`bazel/toolchains/msvc/cc.bzl` 有变更（`git diff --name-only v19.2.1 v19.4.0 -- bazel MODULE.bazel MODULE.bazel.lock`） | 维持 N/A；修正「零变更」措辞 |
| 6 | `robomp` / CI / `Dockerfile` | 下游自有发布链 | **整体 N/A** | `.github/`、`Dockerfile*`（含 `Dockerfile.robomp`）区间 `git diff --name-only` 为空；下游仅根 `Dockerfile`，与 robomp 无关 | 维持 N/A |
| 7 | 语音（xAI STT、local parakeet/gigaam、TTS、Codex live voice） | 下游无对应语音链路 | **整体 N/A（native）；适配层已具备** | 原判据不成立：下游有完整 STT/TTS（`down:src/main/utils/aiRuntime/ide/voice/xaiSttRunner.ts:204`、`xaiTtsRunner.ts`、`src/shared/ide/discussionVoiceSettings.ts:46`），且已接 xAI STT/TTS；上游 `crates/voice` 为 native 采集/播放/WebRTC live peer（`up:crates/voice/src/lib.rs:1-8`），下游未用 native 采集/live peer | native WebRTC 仍 N/A；适配层无需搬 |
| 8 | desktop（`omp-natives` 桌面/语音） | 旧 C++ native，大工程延后 | **已消费 / 非独立 N/A** | 下游 IDE computer 已通过上游 `ComputerSupervisor` + `createComputerPrelude` 消费 native 桌面（`down:src/main/utils/ai/tools/ide/worker/computerDesktopWorker.ts:5`、`computerCapabilityTool.ts:35`）；上游 `up:packages/natives/native/index.d.ts:33`（`DesktopSession`）；区间桌面后端 8 文件/268 行变更（Wayland/win32/macos） | 无需移植；W0 后验证桌面后端变更（见 §5-N5） |
| 9 | Rust shell / builtins | 大工程，延后 | **UI N/A + 逻辑可搬（审批/追踪）** | 下游 bash 由 worker 上游 `bash` 工具消费 native `Shell`（`up:packages/coding-agent/src/tools/bash.ts:33` 引 `pi-natives`）；区间 `crates/shell` 101 文件/6934 行，新增 `approval.rs` 1569 行（`up:crates/shell/src/approval.rs:1`）；`RunTrace` 只在 native 暴露（`up:packages/natives/native/index.d.ts:811`、`up:packages/wire/src/shell-trace.ts`）；下游未调用 `analyzeBashApproval`/`RunTrace`；**`shellMinimizer` 19.2.1 已存在**（`up:packages/coding-agent/src/exec/settings.ts:259`，区间仅 `minimizer/filters/node_tests.rs` 2 行） | 不重写 shell；审批 AST / RunTrace 作为候选（见 §5-N3）；minimizer 不列候选 |
| 10 | Rust edit | 大工程，后续轮次 | **已消费（随 W0 验证）** | 下游 IDE 用上游 `edit` 工具经 `EditSession` native（`up:packages/coding-agent/src/edit/index.ts:399`、`up:packages/natives/native/index.d.ts:212`）；区间 sloppy 解析 +636、hashline patcher +159、store 关闭等（`git diff --stat ... crates/edit/src`） | 不移植；W0 后验证 edit 行为与错误文案 |
| 11 | Rust AST | 中期 | **已消费（随 W0 验证）** | 下游 catalog 已含 `ast_grep`/`ast_edit`（`down:src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json:159/188`）；上游 `up:packages/coding-agent/src/tools/ast-edit.ts:11` 引 native `astEdit`；区间仅 ast-grep/tree-sitter 版本与 wasm grammar 加载（`git diff --stat ... crates/ast` 18/27 行） | 不移植；W0 后验证 wasm 语法包与 outline/summary |
| 12 | web reader（R5） | W0 后质量对拍 / 独立 Rust 候选（R3-11 曾称需 19.4.1，R6-11 已修正） | **UI N/A + 逻辑可搬（站点规则/升级链）** | `Reader`/`renderHtml` 在 19.4.0 已存在（`up:packages/natives/native/index.d.ts:794`、`:4174`）；worker `read`/`fetch` 在 W0 后自动改用 native Reader（`up:packages/coding-agent/src/web/read.ts:54`，19.2.1 仍用 `htmlToMarkdown`）；站点处理器 19.2.1 为 78 个 TS scraper，19.4.0 迁入 `crates/web/src/sites`（顶层 75 个 .rs） | 不再作独立 Rust 候选；W0 验证 + 下游自有 `webFetch` 站点规则补齐（见 §5-N2） |
| 13 | 依赖版本盲目跟随（Babel8/OTel3/zod4/js-yaml5/React/Vite/puppeteer/TS7） | 明确排除 | **整体 N/A** | R5-04 §3.3；宿主与 worker bundle 独立栈，仅 worker 随包；下游未 import 被删符号（R5-05 §5.1） | 维持 N/A |
| 14 | `images.autoResize`→`noAutoResize` | 下游无该设置 | **整体 N/A** | 下游 `src` 无 `autoResize/noAutoResize` 设置（仅 browser controller 的窗口 `setAutoResize` 测试替身，`down:src/main/utils/aiRuntime/mcp/builtins/browser/__tests__/controller.test.ts:99`） | 维持 N/A |
| 15 | prompt Handlebars→Jinja2 | 下游自有 prompt 装配 | **整体 N/A** | 下游 88 个内置 prompt（`resources/builtin-prompts` 计数 88）与自有 Handlebars 子集渲染（`down:src/main/utils/aiRuntime/prompt/skillRender.ts:48`） | 维持 N/A；只按语义挑选行为变化 |
| 16 | 上游 Skills/MCP 发现源收缩 | 与 57 号「广覆盖」冲突，只吸收信任分级 | **非 N/A（方向冲突）** | `66:64`；`67:189` | 维持「只吸收信任分级」，不照搬收缩 |
| 17 | 上游安装/发布/CHANGELOG 脚本、`docs/` 79 文件 | 下游发布链自持 | **整体 N/A** | R6-11 §2.11 #85；`git diff --name-only ... -- docs`=79、`scripts` 13 文件 | 维持 N/A |
| 18 | 真实多平台 natives（win32-arm64/darwin/linux） | 需对应构建环境 | **延后（环境）** | `67:193`；R4-09 | 保持延后；不属架构 N/A |

**复核计数**：整体 N/A 10（#1/2/4/5/6/7/13/14/15/17）；UI N/A + 逻辑可搬 3（#3/9/12）；已消费/非独立 N/A 3（#8/10/11）；非 N/A 冲突 1（#16）；环境延后 1（#18）。合计 18。

---

## 3. 可搬运逻辑切面

> 只列「可提取为独立逻辑」的切面；`随 W0 消费` 不重复造轮子，但必须在 W0 验收中覆盖；`弱` 表示价值/落地都需产品确认。

| ID | 切面 | 类型 | 上游证据 | 下游落点 | 价值 | 工作量 | 风险 | 建议 |
|---|---|---|---|---|---|---|---|---|
| S1 | collab 协议 v1→v3：`writeToken`、welcome 仅元数据 + `snapshot-chunk`、resume/deliverQueue/followUp、自动重连上限 | 可搬（强） | `up:packages/wire/src/index.ts:364`（writeToken）、`:389/:403`（snapshot-chunk）、`:433`（PROTO=3）、`:478/:485`（room key/write token 字节）、`:600-670`（48 字节 full link）；`up:packages/collab-web/src/lib/client.ts:1-40`（快照/流式节流模型） | `down:src/main/utils/aiRuntime/ide/collab/`（`types.ts:7`、`relayGuestSession.ts`、`snapshotCore.ts`、`relayClientCore.ts`、`relayProtocolCore.ts:18`）；renderer `settings/collab/useCollabGuestStream.ts` | 高：协作已是下游功能，协议落后会导致与上游 guest/relay 不互通；writeToken 提升权限模型 | M（协议层 + 兼容矩阵 + 迁移） | 破坏性握手（v1 guest 被拒）；relay 兼容；安全（write token 泄露面） | **后续**：先确认协作功能产品状态；若在线则单独立项，按 v3 做握手协商与灰度 |
| S2 | web reader 站点规则 + 升级链：75 个站点提取器、UA 阶梯、墙/拒绝、feed/llms.txt、render/markdown 协商 | 可搬（强，子集） | `up:crates/web/src/reader.rs:1-21`（sans-I/O 状态机与升级顺序）；`up:crates/web/src/sites`（顶层 75 个 .rs）；`up:crates/web/src/select/pipeline.rs`（2568 行） | 下游自有 `webFetch` 仅 3 站（`down:src/main/utils/ai/tools/openclaw/webFetch/siteReadersCore.ts:8`）；升级链已有 site→readability→firecrawl→basic→plain（`readerChainCore.ts:8/159`） | 高：下游 `webFetch` 站点覆盖与网页质量明显落后于 worker `read` | L（全量）/ M（Top-15 站点） | 站点选择器易腐；维护成本；与 native Reader 双路径结果不一致 | **后续**：先做 Top-15 高价值站点（GitHub/arXiv/Reddit/HN/Wikipedia/npm/PyPI/MDN/StackOverflow/YouTube 等），统一升级链 |
| S3 | shell 审批 AST + 结构化 trace：`analyzeBashApproval`（1569 行）、`RunTrace`/`ShellRunResult.exited·movedCwd·errexit` | 可搬（中，需接线） | `up:crates/shell/src/approval.rs:1`（Bash5.3/Zsh5.9 AST 审批）；`up:packages/coding-agent/src/tools/bash.ts:900/1003` 调用；`up:packages/natives/native/index.d.ts:811`（`RunTrace`）、`:4784/:4795/:4809/:4814`（`ShellRunResult`）；`up:packages/wire/src/shell-trace.ts` | 下游审批链：`down:src/main/utils/aiRuntime/ide/chat/shellPermissionRuleCore.ts`、`toolPermissionRuleEngine.ts`、`agentApprovalCore.ts`；UI `components/panel/ToolApprovalCard.tsx`；bash 结果卡 | 中：更准确的命令审批/风险分段；结构化退出/目录变化呈现 | M（native API → 主进程路由 → 规则消费） | 主进程不直接加载 addon（R6-07），需走 worker/nodeServer；规则差异可能误判 | **后续**：先接 `ShellRunResult.exited/movedCwd`（G-01），再评估审批 AST 路由 |
| S4 | TUI transcript 搜索/选中/指针状态机 | 可搬（弱） | `up:packages/tui/src/term/transcript-search.ts:1-90`（增量搜索/匹配/分词）；`transcript-pointer.ts:1-60`（Intl.Segmenter 词边界、cell/word/row 选择） | 下游聊天面板（React）；现有聊天搜索是「会话列表搜索」而非消息内搜索（`down:.../EditorChatRail.tsx:170`） | 低-中：消息内查找/选中复制体验 | M | React 渲染模型不同，需重写交互；与现有搜索重复 | **仍 N/A/按需**：除非产品明确要消息内搜索 |
| S5 | edit sloppy/hashline/fuzzy 匹配更新 | 随 W0 消费 | `up:crates/edit/src/modes/sloppy/parse.rs`（+636）；`hashline/patcher.rs`（+159）；`fuzzy.rs:18`（阈值）；`store.rs`（close/no-op） | 下游 worker `edit` 工具（native `EditSession`，`up:.../edit/index.ts:399`） | 中：编辑成功率/错误恢复 | S（验证） | 错误文案/匹配行为变化可能影响提示词训练预期 | **W0 验证**：跑 edit 回归用例 + 失败文案对拍 |
| S6 | AST wasm grammar / outline / summary | 随 W0 消费 | `up:crates/ast/src/lib.rs`、`language/wasm_grammars.rs`；`natives CHANGELOG` wasmGrammarFor/missingGrammars | 下游 catalog `ast_grep`/`ast_edit`（`ide-tool-catalog.json:159/188`） | 中：多语言覆盖与解析稳定性 | S（验证） | wasm grammar 未随包则静默跳过；需检查 grammar 目录 | **W0 验证**：`ast_grep` 多语言 + `missingGrammars` 呈现 |
| S7 | desktop 平台后端变更（Wayland/win32/macos） | 随 W0 消费 | `up:crates/natives/src/desktop/**`（8 文件/268 行） | 下游 `computerDesktopWorker.ts:5` / `computerCapabilityTool.ts:35` | 中：桌面操作稳定性/平台兼容 | S（验证） | 平台相关，需实机；19.4.1-only 能力不可用 | **W0/后续验证**：Windows 实机 computer use 冒烟 |
| S8 | CLI 命令解析/补全 | 不搬 | `up:packages/coding-agent/src/cli/args.ts:181`、`completion-gen.ts:169`、`flag-tables.ts:121` | 无 CLI 载体 | 低 | — | — | **仍 N/A** |

**可搬逻辑计数**：S1/S2/S3 为可搬（3 项强），S4 为弱可搬（不计入强项）；S5/S6/S7 属随 W0 消费，不是「重写移植」。

---

## 4. 过时结论修正

> 只修正判据，不改 66/67 原文。

| ID | 位置 | 原表述 | 复核结论 | 依据 |
|---|---|---|---|---|
| O1 | `66:62`、`67:191`、R6-11 `#86` | `collab-web` 无对应物 / 永久排除 | **判据不成立**：下游有完整 collab（host/guest/relay/加密/快照/UI），只是 web 前端形态不同；缺的是协议 v3 对齐 | `down:.../collab/collabRegistry.ts:131`、`relayGuestSession.ts`、`components/settings/collab/*`；`types.ts:7` vs `up:packages/wire/src/index.ts:433` |
| O2 | `66:93`、`67:192` | desktop/voice 属「旧 C++ native，大工程延后」 | **desktop 已消费**：下游 computer 走上游 `ComputerSupervisor`/`DesktopSession`，只需版本验证；「旧 C++」描述已不符合 19.4.0 的 Rust natives | `down:.../computerDesktopWorker.ts:5`、`computerCapabilityTool.ts:35`；`up:packages/natives/native/index.d.ts:33` |
| O3 | R6-11 §4「语音」 | 下游无对应语音链路 | **判据不成立**：下游有 STT/TTS/xAI 完整链路；仅缺 native 采集/WebRTC live peer | `down:.../voice/xaiSttRunner.ts:204`、`xaiTtsRunner.ts`、`src/shared/ide/discussionVoiceSettings.ts:46` |
| O4 | `66:88`（R5）、`67:151` | web reader 需等 19.4.1 / 独立 Rust 候选 | **部分过时**：R6-11 已修正 19.4.0 可用；进一步确认 worker `read`/`fetch` 在 W0 后自动用 native `Reader`，不是「另起 Rust 移植」 | `up:packages/coding-agent/src/web/read.ts:54`；`up:packages/natives/native/index.d.ts:794/4174`；19.2.1 仍是 `htmlToMarkdown`（`up:packages/coding-agent/src/tools/fetch.ts:702`） |
| O5 | `66:89-93`、`67:151`、R6-11 `#81` | Rust shell/edit/AST 大工程、后续轮次 | **描述需修正**：三者主要逻辑已由 worker 经 native 消费；W0 后自动升级，工作重点是验证与 UI 呈现，不是重写 | `up:packages/coding-agent/src/tools/bash.ts:33`、`edit/index.ts:399`、`tools/ast-edit.ts:11`；下游 catalog `ast_grep/ast_edit:159/188` |
| O6 | R6-11 `#84`「Bazel 零变更」 | `BUILD.bazel/.bazelrc/.bazelversion` 零变更 | **部分过时**：这三个文件零变更，但 `MODULE.bazel`、`MODULE.bazel.lock`、`bazel/patches/opusic-sys-install-libdir.patch`、`bazel/toolchains/msvc/cc.bzl` 有变更；结论仍 N/A | `git diff --name-only v19.2.1 v19.4.0 -- bazel MODULE.bazel MODULE.bazel.lock` |

**过时结论计数**：6（O1-O6）。

---

## 5. 新发现候选

> 供 R7 总排序使用；均需 95% 置信度与产品拍板后进 W0/W1/W2。

| ID | 候选 | 类型 | 证据 | 价值/工作量 | 建议 |
|---|---|---|---|---|---|
| N1 | collab 协议 v1→v3 对齐（writeToken、snapshot-chunk、resume/deliverQueue/followUp、auto-rejoin 上限） | 协议/安全 | 见 §3-S1；`down:.../types.ts:7` v1 vs `up:wire/index.ts:433` v3 | 高 / M | 若协作在线则优先于其它 P2；否则登记 |
| N2 | 下游自有 `webFetch` 站点规则从 3 → Top-N（与 worker native Reader 解耦） | 能力/质量 | `down:.../siteReadersCore.ts:8`（3）；`up:crates/web/src/sites`（75）；升级链已有 `readerChainCore.ts:8/159` | 高 / M-L | 先 Top-15，按真实抓取失败样本驱动 |
| N3 | shell 审批 AST（`analyzeBashApproval`）+ `RunTrace` 接线 | 安全/呈现 | `up:crates/shell/src/approval.rs:1`（+1569）；`up:.../bash.ts:900/1003`；下游未调用；审批链 `shellPermissionRuleCore.ts` | 中 / M | 先接 `ShellRunResult.exited/movedCwd`，再评估 AST |
| N4 | W0 后 `read`/`fetch` URL 路径切换到 native Reader（19.2.1 用 `htmlToMarkdown`） | 行为变更/质量 | `up:web/read.ts:54`；`up:natives/index.d.ts:794/4174`；`up:tools/fetch.ts:702`（19.2.1） | 高（质量）/ S（验证） | 纳入 W0 冒烟：同 URL 新旧输出对拍、站点抓取回归 |
| N5 | 下游 computer 已消费 native `DesktopSession`，19.4.0 桌面后端变更随 W0 进入 | 版本/平台 | `down:computerDesktopWorker.ts:5`；`up:crates/natives/src/desktop`（8 文件） | 中 / S | W0 后 Windows 实机冒烟；19.4.1-only 能力剥离 |
| N6 | `ast_grep`/`ast_edit` 已在 catalog，AST native 升级随 W0 进入 | 版本/能力 | `down:ide-tool-catalog.json:159/188`；`up:tools/ast-edit.ts:11`；`up:crates/ast` | 中 / S | W0 后验证多语言 grammar 与 `missingGrammars` |
| N7 | edit sloppy/hashline 大幅更新随 W0 进入（+636/+159） | 版本/正确性 | `up:crates/edit/src/modes/sloppy/parse.rs`、`hashline/patcher.rs` | 中 / S | W0 后跑 edit 回归与失败文案对拍 |
| N8 | TUI transcript 消息内搜索/选中状态机 | UX（弱） | `up:packages/tui/src/term/transcript-search.ts:1`、`transcript-pointer.ts:1` | 低-中 / M | 按需；不纳入本轮 |
| N9 | native live peer（WebRTC 双工语音）为下游缺口 | 能力缺口（大） | `up:crates/voice/src/lib.rs:1-8`；下游仅 MediaRecorder/文件转写（`useGptSovitsRecording.ts:34`） | 低（当前）/ 大 | 仍 N/A；不立项 |
| N10 | `shellMinimizer` 无区间增量（负结论） | 否决候选 | 19.2.1 已默认开启（`up:packages/coding-agent/src/exec/settings.ts:259`）；`git diff --stat ... crates/shell/src/minimizer` 仅 2 行 | — | **不列候选**，避免误排期 |

---

## 6. 排序建议

1. **W0 必做验证（立即，随 worker 19.4.0）**
   - N4：`read`/`fetch` URL 改 native Reader，同 URL 对拍；关注站点抓取、PDF、图片；
   - N6/N7：`ast_grep/ast_edit` 多语言与 edit sloppy/hashline 回归；
   - N5：Windows computer use 实机冒烟；
   - 给 bash 结果卡补 `ShellRunResult.exited/movedCwd/errexit` 渲染（G-01）。
2. **W1 后评估（后续）**
   - N2：`webFetch` Top-15 站点规则（按真实失败样本排序）；
   - N3：审批 AST（先做是否启用的产品决策）。
3. **单独立项（取决于产品）**
   - N1：collab 协议 v3；若协作功能在线则优先，否则仅登记。
4. **维持 N/A**
   - TUI 全部（含 N8 弱候选）、CLI flag、metaharness、Bazel/robomp、voice native/live peer、依赖跟随、多平台 natives 实机。
5. **不再作为候选**
   - `shellMinimizer`（N10 负结论）。

---

## 7. 风险与待决

### 7.1 风险

| # | 风险 | 说明 | 缓解 |
|---|---|---|---|
| R1 | W0 行为面被低估 | `read/fetch`、edit、AST、desktop、shell 都会随 worker/natives 变化，文档原把其列为「延后」，验收易漏 | W0 冒烟增加「URL 读取、ast_grep、edit 失败文案、computer use、bash 退出语义」五项 |
| R2 | 双 web 读取路径分裂 | worker `read`（native Reader）与下游 `webFetch`（readability + 3 站）结果不一致 | 明确两工具定位；短期在提示词/工具描述中区分；中期收敛站点规则 |
| R3 | collab 协议破坏性升级 | v1 guest 会被 v3 host 拒绝；下游已有 v1 用户/数据 | 先做版本协商/灰度；保留 v1 读路径 |
| R4 | 审批 AST 接线成本 | 主进程不直接加载 addon（R6-07），需 worker/nodeServer 路由 | 先做 `ShellRunResult` 字段（低成本），AST 作为二期 |
| R5 | 站点选择器腐化 | 75 个站点规则是长期维护负担 | 只搬高价值 Top-N，建立失败样本回归 |

### 7.2 待决项

1. **D1 collab**：下游协作功能是否在线/对外？决定 v3 是否本轮对齐。
2. **D2 web 双路径**：`read` 与 `webFetch` 是否保留双实现，还是统一到 native Reader？
3. **D3 审批 AST**：是否值得把 `analyzeBashApproval` 接入主进程审批链？
4. **D4 19.4.1-only**：`ShellAccess`/`HighlightStream.preview`/单 addon 仍等发版，本轮不采用。
5. **D5 站点范围**：`webFetch` 搬迁全量 75 还是 Top-N（建议 Top-15 起步）。
6. **D6 多平台 natives**：darwin/linux/arm64 构建环境仍未就绪，保持延后。

### 7.3 未确认（禁止臆测，单列）

- 未实机验证 W0 后下游 `read` 工具 URL 路径是否在所有入口都走 native Reader（代码路径成立，运行时未跑）。
- 未实机验证 downstream collab 与上游 v3 relay/guest 的互通性（仅比对协议常量与帧形状）。
- 未验证 `ast_grep/ast_edit` 在 19.4.0 natives 下是否默认启用全部 wasm grammar（需看 grammar 目录与 `missingGrammars`）。
- 未验证 minimizer 在下游 worker 中是否被 `shellMinimizer.enabled` 覆盖为关闭（默认 true，但下游设置未核查）。
- 上游 19.4.1 未发版，所有 19.4.1-only 结论不作为交付依据。

---

## 8. 结论

1. 66/67 的 N/A 大方向仍成立，但**判据需要分层**：真正的「整体 N/A」是 TUI/CLI/metaharness/Bazel/robomp/依赖跟随/images/prompt/发布脚本；而 collab、desktop、voice、Rust shell/edit/AST、web reader 属于「下游已有对应物或已通过 worker/native 消费」，不能再用「无对应物/大工程延后」概括。
2. **可搬运逻辑的价值集中在 3 处**：collab 协议 v3（协议互通/权限）、web reader 站点规则（`webFetch` 质量）、shell 审批 AST/Trace（安全与呈现）；TUI transcript 搜索为弱候选。
3. **W0 的真实工作量包含行为验证**：native Reader、edit sloppy/hashline、AST grammar、desktop 后端、bash 退出语义都会随 worker 19.4.0 进入，必须在 W0 冒烟中覆盖，否则会把「自动升级带来的行为变化」误判为无事发生。
4. **建议**：W0 按 §6-1 加五项验证；W1 后按产品状态决定 collab v3 与 webFetch 站点补齐；其余维持 N/A 或延后。

---

*证据边界：本文仅只读比对上游 `v19.2.1..v19.4.0`（辅以 19.4.1 tag 参考）与下游现有源码/文档；未运行应用、测试、安装或构建，未修改业务代码、上游仓库或 66/67。所有 `文件:行号` 均来自本次 `git show/git grep/git diff` 或下游现存文件；「未确认」项已在 §7.3 单列。*
