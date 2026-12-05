# 第十一轮 R8-10：crates/Rust 未搬逻辑再扫描（R1-R4、R6-R7 之外）

> 角色：第十一轮 OMP 同步第八轮（R8）探索代理 R8-10。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`）→ 交付目标 `v19.4.0`（`b28a3d93`）；分析 HEAD `2c974c4c29`（`git describe` = `v19.4.1-636-g2c974c4c29`，2026-12-02；tag `v19.4.1` 视为**未发版、不可做**）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，`@oh-my-pi/pi-natives@19.2.1`，工作区有未提交改动，本文件不触碰业务代码）。
> 性质：**只读静态扫描 + 只写本文件**；未安装、未 `cargo build/test`、未改上游/下游源码、未改 lock。
> 输入：`66` §5、`67` §4、`68` §3、`phase11-r4-02/11`、`phase11-r6-07/08`、`phase11-r7-06/10/11`。
> 口径：**新候选** = 不属于 R1-R4（diff/token/grep/glob）、R6/R7（edit/AST），且未被 66/67/R7 证据单独登记的可搬逻辑；「边界」= 与已登记域相邻、单列不混入主新候选数；`文件:行号` 为静态定位；未确认项集中在 §6.3。

---

## 1. 结论摘要

1. **14 个 crate 全部扫描**（ast、edit、shell、builtins、vcs、iso、predict、voice、web、vfs、xfs、diff、natives、vendor）。**主新候选 16 项 + 边界 1 项（MessageCounter，R2 token 相邻）**；建议**立即 4 项**（均 `19.2.1` 已可用、纯逻辑/低风险）：N01 `vcsValidateHunkSelections`、N02 VCS 元数据原语、N03 `pdfToMarkdown`、N08 进程树终止原语。
2. **版本闸门（实测）**：`index.d.ts` 导出数 `v19.2.1=161`、`v19.4.0=165`、tag `v19.4.1=165`、HEAD=169。`v19.4.0` 相对 `v19.2.1` 新增 7 个导出（`analyzeBashApproval`/`listProcessesWithEnvPrefix`/`MessageCounter`/`Reader`/`renderHtml`/`resolveSnapcompactFont`/`spawnBreakaway`），删除 3 个（`htmlToMarkdown`/`listProcessesWithEnv`/`snapcompactSupportedChars`）。**tag `v19.4.1` 相对 `v19.4.0` 无导出变化**；HEAD 相对 tag 新增 `hasSeccompTracking`/`resolveTouchScope`/`ShellDeadline`/`TouchSession`，属 **post-19.4.1 不可做**（§5）。
3. **shell 审批/最小化的真实结论**：`analyzeBashApproval` 是 **19.4.0 新增**（`approval.rs` 在 19.2.1 不存在），但 **已被 R7-11 S3/N3 登记**，不重复计入新候选；`shellMinimizer` 在 **19.2.1 已存在且默认开启**（R7-11 N10 负结论），不列候选。shell 域本轮**无新增可做项**。
4. **VCS 提交归一化已覆盖**：下游 `freezeWorktreeBlob` 已用 `git hash-object --path` 实现 clean filter/EOL/LFS（`selectiveBlobCore.ts:224`），与上游 `worktree_to_git`（`crates/vcs/src/git/filter.rs:114`）等价；`vcsJoinPatches` 下游已在用（`selectiveCommitCore.ts:153`）。真正**新**的 VCS 缺口是 **hunk 选择校验**、**仓库元数据/派生物归一去耦**、**JJ 支持**。
5. **web Reader/renderHtml 已登记**（R7-06 C-05 / R7-11 S2，19.4.0 可用），不重复；**新**的是 **`pdfToMarkdown`**（19.2.1 可用，下游仍用 `pdfjs-dist`）。
6. **voice/predict/vfs/iso**：voice 主体已覆盖（R7-11 N9），仅 `PhononTts`/native 采集播放可低优先登记；predict、iso 为低价值/重叠；vfs 是内部基础设施（无独立 napi），无独立候选。
7. **最高价值不是「再 Rust 化一个工具」，而是补三个安全/正确性原语**：进程树终止（去 `taskkill` 依赖）、hunk 校验、原生 PDF；其次才是工作区扫描/模糊查找/目录监听等性能项。

---

## 2. 逐 crate 扫描

### 2.1 能力总表

| crate | 主要能力 | 下游已用/已搬 | 剩余可搬（本轮判定） | 证据 |
|---|---|---|---|---|
| `ast` | tree-sitter 解析、ast-grep、块范围、outline/summary、wasm grammar | catalog 已含 `ast_grep`/`ast_edit`（worker 消费）；下游自有 `astSummary.ts` | outline/summary/wasm 随 W0 验证（R7-11 S6），**无新独立候选** | `crates/ast/src/lib.rs`；`index.d.ts:1498/1769` |
| `edit` | EditSession/Store、replace/patch/apply_patch/hashline/sloppy、diff 展示 | R4-11 + R6/R7 已设计/消费 | 无（R6/R7 范围） | `crates/edit/src/engine.rs`；`index.d.ts:212/237` |
| `shell` | 内嵌 bash/zsh、executeShell、RunTrace、PipeStreams、最小化器、审批 AST | worker 经 native `Shell` 消费；审批 AST 未接；最小化器默认开启 | **审批 AST 已登记（R7-11 S3）**；最小化器负结论（N10）；**仅 ShellDeadline/TouchSession/hasSeccomp 属 post-19.4.1** | `crates/shell/src/approval.rs:58/1168`；`minimizer.rs:1`；`index.d.ts:1325/811` |
| `builtins` | 内嵌 coreutils、awk/perl/jq/sed/rsync、ast-grep CLI | 下游用 OS/Node 实现，不走 native shell | 仅 `shellBuiltins`/`shellReservedCommandNames`（名称面）；大件需 native shell，**不立项** | `crates/builtins/src/lib.rs`；`index.d.ts:4845` |
| `vcs` | Git 读写/提交/补丁/worktree/JJ、filter 归一化 | 下游用 5 个方法（`commitReconciled`/`diffBlobs`/`operationKind`/`readTreeKeepingSparse`/`applyPatch`）+ `vcsJoinPatches` | **hunk 校验、detach/repoInfo/clone、JJ**（新）；归一化已覆盖 | `crates/vcs/src/git/patch.rs:636/652`；`mutate.rs:245/1501`；`filter.rs:114` |
| `iso` | 跨平台 COW 隔离（APFS/btrfs/overlayfs/ProjFS/reflink/rcopy）+ diff | 下游自有 `copyTreeWithReflink`（`FICLONE_FORCE`） | `isoProbe/isoResolve/isoStart/isoStop/isoDiff`（新，低-中） | `crates/iso/src/lib.rs:1`；`index.d.ts:3157-3272` |
| `predict` | ngram/SmolLM/Apple 词级补全 | 无（0 命中） | `TextPredictor`（新，低） | `crates/predict/src/lib.rs:1`；`index.d.ts:946/5213` |
| `voice` | 原生麦克风采集/扬声器播放/WebRTC live/PhononTts | 云 STT/TTS + 渲染侧 WebAudio；native 0 | `PhononTts`/`AudioCapture`/`AudioPlayback`（新，低；live peer 仍 N/A） | `crates/voice/src/lib.rs:1`；`index.d.ts:8/16/603` |
| `web` | Reader（站点规则/升级链）、renderHtml、PDF、feed/sniff | 下游 readability+linkedom+turndown、pdfjs | **Reader/renderHtml 已登记**；`pdfToMarkdown`（新） | `crates/web/src/reader.rs:367/425/519`；`index.d.ts:800/3782/4235` |
| `vfs` | 可注入异步 FS、URL scheme、变更收集（ChangeCollector/FileAccess） | 内部基础设施，无独立 napi；下游自有 fs | **无独立候选**（随 shell/xfs 消费） | `crates/vfs/src/lib.rs:1` |
| `xfs` | grep/glob（R3/R4）、ignore、walk、watch、fuzzy、workspace | grep/glob 已搬（R3/R4）；自有 fuzzyPath/workspace 扫描 | **fuzzyFind、listWorkspace、DirectoryWatcher**（新） | `crates/xfs/src/lib.rs:5`；`index.d.ts:193/2682/3349` |
| `diff` | 行/词 diff、hunk、流式 diff、二进制补丁 | R1 diff 已用（diffLines/words/runs/structuredPatch） | `applyBinaryPatch`/`DiffStream` 属 **R1 边界**，不列新候选 | `crates/diff/src/lib.rs`；`index.d.ts:2084+` |
| `natives` | napi 总装：message/process/clipboard/desktop/keys/sixel/tts/vectors/file_lock/pty/transcripts | 下游用 vcs/desktop/ast/diff/token/grep/glob/edit 子集 | **MessageCounter（边界）、Process.killTree/killProcessFamily、向量原语、snapcompact 渲染**（新） | `crates/natives/src/*.rs`；`index.d.ts` 各节 |
| `vendor` | grep-searcher/jaq/napi/tree-sitter-go 本地 patch | 经 natives 间接使用 | **无独立搬运**（供应链/可复现性，见 R6-08） | `Cargo.toml` `[patch.crates-io]`；R6-08 §3.2 |

### 2.2 关键 crate 复核（带证据）

- **shell 审批**：`crates/shell/src/approval.rs:1`（Bash 5.3/Zsh 5.9 AST 审批）、`:58` `BashApprovalAnalysis`、`:1168` `analyze_approval`；napi `index.d.ts:1325`。下游只有正则/分词启发式（`src/main/utils/aiRuntime/ide/chat/shellSegmentCore.ts`、`shellPermissionRuleCore.ts`），`analyzeBashApproval` 全仓 0 命中。**已登记 R7-11 S3/N3，不重复计入新候选**；但需注意其真实依赖是 **19.4.0**（19.2.1 无此导出）。
- **shell 最小化**：`crates/shell/src/minimizer.rs:1`（opt-in 输出压缩，111 文件）；`MinimizerOptions` 在 `ShellRunOptions`/`ShellExecuteOptions`（`index.d.ts:3553/4461/4828/4900`）。**19.2.1 已有**（`minimizer.rs` 在 19.2.1 存在，区间仅 2 行改动，见 R7-11 N10）。下游走 Node `spawn`（`executeCommandShell.ts`/`executeCommandProcess.ts`），无 native shell，故最小化器**不可直接用**；不列候选。
- **VCS 归一化**：`worktree_to_git`（`crates/vcs/src/git/filter.rs:114`，EOL/`core.autocrlf`/`ident`/clean filter/LFS）在下游由 `freezeWorktreeBlob`（`selectiveBlobCore.ts:224-252`，`git hash-object -w --path=`）等价实现；`vcsJoinPatches` 下游已用（`selectiveCommitCore.ts:153`）。**已覆盖**。
- **web Reader/renderHtml**：`crates/web/src/reader.rs:367/425/519`；`Reader`/`renderHtml` 在 19.4.0 才有（19.2.1 无），已登记 R7-06 C-05 / R7-11 S2。**不重复**。`pdfToMarkdown` 在 19.2.1 已有（`crates/natives/src/pdf.rs:32`），下游仍用 `pdfjs-dist`（`documentConvert.ts:11/36-43`），是真正新缺口。
- **xfs 扩展**：`fuzzyFind`（`index.d.ts:2682`，`crates/natives/src/fd.rs:388`）、`listWorkspace`（`index.d.ts:3349`，`crates/natives/src/workspace.rs:301`）、`DirectoryWatcher`（`index.d.ts:193`，`crates/natives/src/dir_watch.rs:60/72`）均 **19.2.1 可用**，下游 0 命中（自有 `fuzzyPath.ts:205`、`workspaceDiscoveryCore.ts`、`fs.watch` 系）。
- **VCS 新面**：`vcsValidateHunkSelections`（`index.d.ts:5761`，`crates/vcs/src/git/patch.rs:652`）；`vcsDetachGitDir`（`index.d.ts:5615`，`mutate.rs:1501`）；`vcsGitRepoInfo`（`index.d.ts:5650`）；`vcsGitClone`（`index.d.ts:5644`）；JJ：`vcsJjDiscover`/`vcsIsPureJj`/`VcsRepo`（`index.d.ts:5635/5686/5689`）。下游 0 命中，只有 Git 的 `resolveGitCommonDir`（`worktreeGit.ts:49`）。
- **natives 新面**：`Process.killTree`/`killProcessFamily`/`reapChild`（`index.d.ts:673/705/3293/4232`，19.2.1 已有），下游用 `taskkill`（`executeCommandProcess.ts:307`，全仓 34 处）；`vectorIndexTopK`/`cosineSimilarityPairs`/`mmrRerankIndices`（`index.d.ts:5810/1841/3642`，19.2.1 已有，下游 0）；`MessageCounter`（`index.d.ts:561`，**19.4.0 新增**）。

---

## 3. 新可搬运候选（表格）

> 说明：表格只列 **R1-R4/R6-R7 之外、且未在 66/67/R7 单独登记** 的候选。`版本` 列：`19.2.1`=当前 addon 即可；`19.4.0`=需 W0 升级。`下游落点` 为主进程/Node 侧建议路径（需先扩展 native loader，见 §6）。「未确认」行为一律标 `[未确认]`。

### 3.1 19.2.1 已可用

| ID | crate | 能力 | 导出/签名证据 | 下游缺口 | 价值 | 工作量 | 风险 | 建议 | 测试 |
|---|---|---|---|---|---|---|---|---|---|
| **N01** | vcs | hunk 选择校验 | `vcsValidateHunkSelections(rawDiff, selections): VcsHunkSelectionError[]`（`index.d.ts:5761`；`crates/vcs/src/git/patch.rs:652`；`VcsHunkSelection` `:5671`） | 下游 `vcsValidateHunkSelections` 0 命中；选择性提交/行级暂存已有（`diffHunks.ts`、`useScmLineStage.ts`）但无原生校验 | P2 | S | 低（纯函数；需与 TS 选区结构对齐） | **立即** | Jest 表驱动：非法 path/index/区间、多文件、无尾换行、与 `vcsJoinPatches` 组合 |
| **N02** | vcs | Git 元数据/工作树原语 | `vcsDetachGitDir`（`:5615`；`mutate.rs:1501`）、`vcsGitRepoInfo`（`:5650`；`VcsGitRepoInfo` `:5653`）、`vcsGitClone`（`:5644`；`VcsCloneOptions` `:5562`） | 下游仅 `resolveGitCommonDir`（`worktreeGit.ts:49`），无 detach/repoInfo/clone 原生；`vcsDetachGitDir`/`vcsGitRepoInfo` 0 命中 | P2 | S | 低-中（win32 `.git` 文件/realpath、reftable） | **立即** | Jest：linked worktree、`.git` 文件、reftable、clone ref/sha、超时 |
| **N03** | web | 原生 PDF→Markdown + OCR 页标记 | `pdfToMarkdown(input: Uint8Array): Promise<PdfMarkdownResult>`（`index.d.ts:3782`；`PdfMarkdownResult` `:3759` 含 `pageCount`/`pagesNeedingOcr`/`hasEncodingIssues`；`crates/natives/src/pdf.rs:32`） | 下游 `pdfToMarkdown` 0 命中；`documentConvert.ts:11/36-43` 用 `pdfjs-dist` | P2 | S/M | 中（PDF 质量/加密/大文件对拍；native 只在 worker 加载） | **立即**（先对拍再替换） | Jest：样例 PDF 与 pdfjs 输出对拍、加密/损坏、OCR 页、内存上限 |
| **N04** | xfs | 原生模糊路径查找 | `fuzzyFind(options): Promise<FuzzyFindResult>`（`index.d.ts:2682`；`FuzzyFindOptions` `:2695` 含 `hidden/gitignore/cache/maxResults`；`crates/natives/src/fd.rs:388`） | 下游自有 `fuzzyFindPaths`（`src/main/utils/aiRuntime/ide/chat/tools/fuzzyPath.ts:205`）；native 0 | P2 | S | 中（排序/大小写/gitignore 需对拍；缓存语义） | W1 增量（性能） | Jest：排序对拍、hidden/gitignore、`maxResults`、cache 冷/热 |
| **N05** | xfs | 单趟工作区扫描 + AGENTS.md 发现 | `listWorkspace(options): Promise<ListWorkspaceResult>`（`index.d.ts:3349`；`ListWorkspaceOptions` `:3352` 含 `maxDepth/pruneExcludedDirs/collectAgentsMd`；`crates/natives/src/workspace.rs:301`） | 下游自有 `workspaceDiscoveryCore.ts`/`ovnfsWorkspaceWalkScan.ts`；native 0 | P2 | S/M | 中（AGENTS.md 深度 1..=4、不可读目录、截断口径） | W1 增量 | Jest：深度/隐藏/gitignore/prune、AGENTS.md 上限 200、不可读目录 |
| **N06** | xfs | 原生递归目录监听（Windows） | `DirectoryWatcher.start(dir, recursive, cb): Promise<DirectoryWatcher>`（`index.d.ts:193/201`；`crates/natives/src/dir_watch.rs:60/72`） | 下游 `DirectoryWatcher` 0；依赖 fs.watch/chokidar 类 | P2 | S | 中（Windows-only；批量/重命名事件；网络盘） | W1 增量 | Jest/实机：add/remove/modify/rename 批、`close`、非 Windows reject |
| **N07** | iso | COW 隔离 PAL（探测/解析/启停/差异） | `isoProbe/isoResolve/isoStart/isoStop/isoDiff/isoBackend`（`index.d.ts:3157-3272`；`crates/iso/src/lib.rs:1`） | 下游 `copyTreeWithReflink`（`cloneBackend.ts:89/111/211`，`COPYFILE_FICLONE_FORCE`）+ worktree；iso 0 命中 | P2/P3 | M | 中（overlayfs/ProjFS 权限；与现有 reflink 重叠） | 条件（按隔离需求） | 单测：后端探测/回退、`isoDiff` 与 git diff 对拍、非 git 树 |
| **N08** | natives | 进程树终止/回收原语 | `Process.killTree`/`Process.terminate`（`index.d.ts:705/712`）、`killProcessFamily`（`:3293`）、`reapChild`（`:4232`）、`Process.fromPid/fromPath`（`:675/677`） | 下游无 `killProcessFamily`；`executeCommandProcess.ts:307` 用 `taskkill /T /F`（全仓 34 处） | **P1**（支撑 R7-10 C07 eval 探针安全） | S | 低-中（Windows `TerminateProcess` 语义、pid 复用保护） | **立即** | Jest：挂起进程树 10s 被杀、`spareHangupIgnoring`、pid 复用、`reapChild` 退出码 |
| **N09** | natives | 向量检索/相似度/MMR 原语 | `vectorIndexTopK`（`:5810`）、`cosineSimilarityPairs`（`:1841`）、`mmrRerankIndices`（`:3642`） | 下游 0 命中；记忆嵌入/检索未接 | P2/P3 | S | 低（纯数值；需与 TS 向量维度/精度对齐） | W2 增量（记忆） | Jest：top-k/阈值/dim 边界、与 JS 实现逐元素对拍 |
| **N10** | predict | 词级补全引擎 | `TextPredictor`（`:946`；构造 `:954`、`ready/complete/observe/feedback/persist` `:961-989`；`TextPredictorOptions` `:5213`；`crates/predict/src/lib.rs:1`） | 下游 0 命中 | P3 | M/L | 中（模型权重、状态目录、TUI 定位） | 延后/按需 | 单测：ngram 确定性、observe/feedback、状态持久化 |
| **N11** | voice | 本地 TTS/原生采集播放 | `PhononTts`（`:603/612/625`）、`AudioCapture`（`:8`）、`AudioPlayback`（`:16`）；`crates/voice/src/lib.rs:1` | 下游云 STT/TTS + WebAudio（`voiceAudioCapture`），native 0 | P3 | L | 高（设备/WebRTC/opus；live peer 仍 N/A） | 延后 | 实机：采样率/gain/结束排空/设备缺失回退 |
| **N12** | natives/web | Mermaid→ASCII | `renderMermaidAscii(text, options)`（`:4261`；`MermaidRenderOptions` `:3496`） | 下游 0 | P3 | S | 低（TUI/终端定位；IDE 渲染用别的引擎） | 延后 | 单测：flowchart/sequence/未知 direction |
| **N13** | builtins | 引擎命令名集合 | `shellBuiltins`（`:4406`）、`shellReservedCommandNames(): string[]`（`:4845`） | 下游自有 `SHELL_EXECUTION_TOOL_NAMES`/allowlist（`shellSegmentCore.ts`） | P3 | S | 低（需 native shell 才有完整集合；静态名可用） | 延后/按需 | 单测：保留字/内置/工具名快照 |
| **N14** | vcs | Jujutsu/多后端仓库 | `vcsJjDiscover`（`:5689`）、`vcsIsPureJj`（`:5686`）、`VcsRepo`（`:1238`）、`vcsDiscoverForDisplay`（`:5641`） | 下游无 jj；仅 Git | P3 | M | 中（下游无 jj 用户；产品未定） | 不立项/登记 | 单测（若做）：jj ws 探测、display 优先级 |

### 3.2 19.4.0 才可用（需 W0 升级）

| ID | crate | 能力 | 导出/签名证据 | 下游缺口 | 价值 | 工作量 | 风险 | 建议 | 测试 |
|---|---|---|---|---|---|---|---|---|---|
| **N15** | natives | 进程发现/脱离启动 | `listProcessesWithEnvPrefix(name, prefix)`（`index.d.ts:3340`，替代 19.2.1 的 `listProcessesWithEnv`）、`spawnBreakaway(options)`（`:5076`） | 下游 0；现有用 `tasklist`/`taskkill` 系 | P3 | S | 中（detach 语义、Windows 进程发现） | W0 后评估 | Jest：env 前缀匹配、脱离进程存活、pid 回收 |
| **N16** | natives | snapcompact 原生渲染 | `renderSnapcompactPng`（`:4267`）、`resolveSnapcompactFont`（`:4306`） | 下游有 `snapcompact`（30 处），无 native 渲染 | P3 | S | 中（字体内嵌/裁剪；下游已渲染） | W0 后评估 | 单测：字形解析、PNG 尺寸/裁剪 |

### 3.3 边界候选（R2 token 相邻，单列不计入主新候选数）

| ID | crate | 能力 | 导出/签名证据 | 下游缺口 | 价值 | 工作量 | 风险 | 建议 | 测试 |
|---|---|---|---|---|---|---|---|---|---|
| **N17** | natives | 按角色消息计费 | `MessageCounter.count(message, plan?)`（`index.d.ts:561/582`；`MessageCounterOptions` `:3522` 含 `encoding/estimate/image/frame/demote/keepsThinking/json`；`v19.4.0:crates/natives/src/tokens.rs` 文件头 `MessageCounter ([messages])`） | 下游仅 `estimateTextTokens`/`truncateToTokens`（`src/shared/ai/tokenCore.ts:86/146`），无按角色/thinking/frame 记账；`MessageCounter`/`ReplayPlan` 0 命中 | P2 | M | 高（`ReplayPlan` 语义映射复杂；CJK 短文本 native 可能更慢，R4-08） | W0 后 shadow 对拍 | 表驱动：user/assistant/toolResult/summary/bashExecution/fileMention × 文本/图片/frame/demote/签名门控 |

### 3.4 已登记/已覆盖（**不**计入新候选，避免重复排期）

| 项 | 归属 | 说明 |
|---|---|---|
| `analyzeBashApproval` + `RunTrace` | R7-11 S3/N3 | 19.4.0 新增；下游仅 `shellPermissionRuleCore.ts` 启发式；已登记，待接线 |
| shell minimizer | R7-11 N10 | 19.2.1 已存在且默认开启，负结论 |
| `Reader`/`renderHtml` | R7-06 C-05 / R7-11 S2 | 19.4.0 可用；下游 readability 链，W0 后对拍 |
| `worktreeToGit` | 本轮复核 | 下游 `freezeWorktreeBlob`（`selectiveBlobCore.ts:224`）等价 |
| `vcsJoinPatches` | 本轮复核 | 下游已用（`selectiveCommitCore.ts:153`） |
| `FileLock`/`installSqliteLockShim` | 66 §5.2 R9 | sqlite 锁已登记 |
| `NativeOAuthCallback` | 66 P0-08 | OAuth 生命周期已登记 |
| `getWindowsShortPath`/`expandWindowsLongPath` | 66 R4-P1-6 | Windows 8.3 短名已登记 |
| `summarizeCode`/`nodeChainAt`/`enclosingBlockBoundaries` | R7-11 S6 / 下游 `astSummary.ts` | AST outline/summary 随 W0/已自有 |
| `applyBinaryPatch`/`DiffStream` | R1 diff 范围 | 属 R1 边界，不列 |
| `AudioCapture` live peer | R7-11 N9 | native WebRTC 仍 N/A |

---

## 4. Top 10 排序（按价值）

> 价值口径：P1=安全/正确性；P2=高价值能力/性能；P3=次要。排序同时考虑「不阻塞 W0」与「下游缺口明显」。

| 排名 | ID | 名称 | 价值 | 版本 | 理由 |
|---:|---|---|---|---|---|
| 1 | N08 | `Process.killTree`/`killProcessFamily`/`reapChild` | P1 | 19.2.1 | 直接替代 `taskkill /T /F`，为 eval 有界探针（R7-10 C07）、shell 取消提供进程树保证；纯能力、低风险 |
| 2 | N01 | `vcsValidateHunkSelections` | P2 | 19.2.1 | 选择性提交正确性；纯函数、S，可与现有 `vcsJoinPatches` 组合 |
| 3 | N03 | `pdfToMarkdown` | P2 | 19.2.1 | 原生 PDF 转换 + OCR 页标记；下游仍 pdfjs，质量/包体可对拍 |
| 4 | N02 | `vcsDetachGitDir`/`vcsGitRepoInfo`/`vcsGitClone` | P2 | 19.2.1 | 去 `git` CLI 依赖、worktree 派生元数据归一去耦；与现有 worktree 基线互补 |
| 5 | N05 | `listWorkspace` | P2 | 19.2.1 | 单趟扫描 + AGENTS.md 发现，替代多趟自研；性能与一致性 |
| 6 | N04 | `fuzzyFind` | P2 | 19.2.1 | 原生模糊路径（排序/gitignore/cache），替代自研 `fuzzyPath.ts` |
| 7 | N06 | `DirectoryWatcher` | P2 | 19.2.1 | Windows 原生递归监听，补 fs.watch 的批/重命名语义 |
| 8 | N07 | iso 家族 | P2/P3 | 19.2.1 | `isoProbe/isoResolve` 可提升隔离后端选择；`isoDiff` 可替代 mtime 走树（与现有 reflink 部分重叠） |
| 9 | N09 | 向量检索/相似度/MMR | P2/P3 | 19.2.1 | 记忆/检索的数值原语，纯计算、零依赖；待记忆功能落地 |
| 10 | N17 | `MessageCounter`（边界） | P2 | 19.4.0 | 按角色/thinking/frame 的请求计费，补下游 `tokenCore` 只估不记的缺口；需 W0 + ReplayPlan 映射 |

> 未入 Top10 但可登记：N15/N16（19.4.0）、N10 predict、N11 voice、N12 mermaid、N13 builtins 名称、N14 JJ。

---

## 5. 19.4.1 依赖与不可做项

### 5.1 导出差值（实测）

| 对比 | 新增导出 | 删除导出 |
|---|---|---|
| `v19.2.1 → v19.4.0` | `analyzeBashApproval`、`listProcessesWithEnvPrefix`、`MessageCounter`、`Reader`、`renderHtml`、`resolveSnapcompactFont`、`spawnBreakaway` | `htmlToMarkdown`、`listProcessesWithEnv`、`snapcompactSupportedChars` |
| `v19.4.0 → v19.4.1`（tag） | **无** | 无 |
| `v19.4.1 → HEAD(2c974c4c)` | `hasSeccompTracking`、`resolveTouchScope`、`ShellDeadline`、`TouchSession` | 无 |

### 5.2 post-19.4.1 / 不可做（明确排除）

- **`ShellDeadline`**（`index.d.ts:922`，仅 HEAD）：可在审批等待时暂停 shell 超时；依赖 `ShellRunOptions.deadline`（`:4861`），HEAD 才有。**不可做**。
- **`TouchSession`**（`:999`）：eval cell 的 touch 通道；HEAD 才有，且与 `resolveTouchScope`（HEAD）配套。**不可做**。
- **`hasSeccompTracking`**（HEAD）：Linux seccomp 追踪开关。**不可做**。
- **`resolveTouchScope`**（HEAD）：touch 作用域解析。**不可做**。
- 说明：tag `v19.4.1` 自身**没有**新增导出，但其内部改动（`edit` +842/-109、`shell` +1293/-242、`builtins` +415/-32、`vcs` +140/-3、`predict` +86/-14、`vfs` +1240/-221、`natives` +4642/-9920）属未发版行为，**不得**作为本轮交付依据；本轮只认 `v19.4.0`。

### 5.3 `19.2.1` 已可用（本轮可直接做，无需 W0）

N01、N02、N03、N04、N05、N06、N07、N08、N09、N10、N11、N12、N13、N14 均在 `v19.2.1` 的 `index.d.ts` 中存在（逐项实测：`vcsValidateHunkSelections`/`vcsDetachGitDir`/`vcsGitRepoInfo`/`pdfToMarkdown`/`fuzzyFind`/`listWorkspace`/`DirectoryWatcher`/`isoProbe`/`isoStart`/`isoDiff`/`Process`/`killProcessFamily`/`reapChild`/`vectorIndexTopK`/`cosineSimilarityPairs`/`mmrRerankIndices`/`renderMermaidAscii`/`TextPredictor`/`PhononTts`/`AudioCapture`/`AudioPlayback`/`shellReservedCommandNames` 全部 `YES`）。

---

## 6. 风险与待决

### 6.1 风险

| # | 风险 | 说明 | 缓解 |
|---|---|---|---|
| R1 | **主进程 native 加载面** | 下游目前只有 `piNativesVcs.ts` 在**主进程**做运行时副本 + `createRequire` 加载；其余 native 仅在 Bun worker。N01/N02/N08 等需主进程直调，必须先抽通用 `nativeAddonLoader`（R4-02 §7.2 已给骨架）。 | 复用 `piNativesVcs.ts` 的 runtime 副本/`import.meta.dirname` 改写；能力探测 + fail-loud + 开关 |
| R2 | **入口即加载** | `pi-natives` 入口 `import` 即 `loadNative()`，任一缺失导出会拖垮整 worker（R6-07 §6.4）。新增能力组需按组 `typeof` 探测，不可假设全量。 | 能力探测分组；主进程独立 loader，不影响 worker |
| R3 | **N17 语义复杂** | `MessageCounter` 依赖 `ReplayPlan`/thinking 门控/图片/frame 计费；映射错误会导致成本/上下文统计偏差。CJK 短文本 native 可能更慢（R4-08）。 | W0 后先 shadow 对拍，不直接替换；保留 `tokenCore` 回退 |
| R4 | **N03 质量对拍** | 原生 PDF 与 `pdfjs-dist` 在加密/扫描件/表格/编码上可能不同；`pagesNeedingOcr` 口径需确认。 | 固定样例集对拍；失败回退 pdfjs |
| R5 | **N04/N05/N06 重复建设** | 下游已有 `fuzzyPath.ts`、`workspaceDiscoveryCore.ts`、fs.watch 系；整包替换可能引入排序/事件语义回归。 | 只做性能路径 + 开关 + 对拍，不删旧实现 |
| R6 | **N07 与 reflink 重叠** | 下游 `copyTreeWithReflink` 已覆盖 APFS/linux-reflink/windows-block-clone（`cloneBackend.ts:56-89`），iso 的 overlayfs/ProjFS/rcopy 才有增量。 | 先只接 `isoProbe/isoResolve` 做后端诊断，不替换 copy |
| R7 | **N11 voice 平台重** | 设备/WebRTC/opus 平台差异大，且 R7-11 已判 live peer N/A；`PhononTts` 依赖模型权重。 | 保持延后；除非产品明确要本地 TTS |
| R8 | **N14 JJ 无需求** | 下游无 jj 用户；直接接会扩维护面。 | 仅登记，不立项 |
| R9 | **AGENTS 交互铁律** | 新增工具/设置若接入 UI，必须节流/loading、styled-components、主题令牌。 | 本轮仅文档；实施时按 AGENTS 核验明暗双主题 |

### 6.2 待决

1. **是否扩展主进程通用 native loader**：N01/N02/N03/N08 需要；否则只能放 worker（改变调用链）。
2. **VCS 方向**：只做 N01/N02，还是连 N14 JJ 一起支持？
3. **PDF 方向**：N03 替换 `pdfjs-dist`，还是双路径对拍后按文档类型选择？
4. **workspace/fuzzy/watch**：N04/N05/N06 是否值得替换现有自研（性能收益 vs 回归面）？
5. **iso**：是否只接 `isoProbe/isoResolve` 诊断，COW 仍用 `FICLONE_FORCE`？
6. **MessageCounter**：是否在 W0 后引入按角色记账，还是继续 `tokenCore` 估算？

### 6.3 未确认（禁止臆测，单列）

- 本轮**未运行** `cargo build/test`、未加载 `19.4.0` addon、未跑 Jest；所有行为结论均为静态比对 `index.d.ts`/`lib.rs`/`git diff`。
- `vcsValidateHunkSelections`/`vcsDetachGitDir`/`vcsGitRepoInfo`/`pdfToMarkdown`/`fuzzyFind`/`listWorkspace`/`DirectoryWatcher`/`iso*`/`Process.*`/向量原语均**未在本机 19.2.1 运行时实测**（仅确认 d.ts 存在 + 上游实现）。
- `MessageCounter` 在 `v19.4.0` 的存在依据为 `index.d.ts:561/3522` 与 `v19.4.0:crates/natives/src/tokens.rs` 文件头；**未在 19.4.0 addon 实测**（本机为 19.2.1）。
- `pdfToMarkdown` 与 `pdfjs-dist` 的输出差异、`pagesNeedingOcr` 准确率未验证。
- `DirectoryWatcher` 仅 Windows 可用（`index.d.ts:199`），darwin/linux 行为未验证。
- `iso` 各后端（overlayfs/ProjFS/rcopy）在 Windows 本机的可用性未实测（`isoProbe` 未跑）。
- 下游 `listWorkspace` 22 处命中为下游自有同名函数，非 native；未逐处确认是否可替换。
- 上游 tag `v19.4.1` 虽存在但按任务口径视为未发版；若最终改用 19.4.1，§5.2 的 4 个 HEAD-only 导出仍需再核（tag 不含）。

---

## 7. 结论

1. **R1-R4（diff/token/grep/glob）与 R6/R7（edit/AST）之外，仍有 16 项主新候选 + 1 项边界候选**；其中 **9 项在 19.2.1 即可用**，不依赖 W0。
2. **本轮最有价值的三件事不是「再造工具」，而是补安全/正确性原语**：进程树终止（N08，去 `taskkill`）、hunk 选择校验（N01）、原生 PDF（N03）；其次才是工作区扫描/模糊查找/目录监听（N05/N04/N06）。
3. **已登记项不重复**：shell 审批 AST（R7-11 S3，19.4.0）、shell 最小化器（N10 负结论）、web Reader/renderHtml（R7-06 C-05）、VCS 归一化（下游 `freezeWorktreeBlob` 已等价）、`vcsJoinPatches`（已用）。
4. **19.4.1-only 明确不可做**：`ShellDeadline`、`TouchSession`、`hasSeccompTracking`、`resolveTouchScope`（均 HEAD 有、`v19.4.0` 无）；tag `v19.4.1` 无新增导出但其内部改动属未发版，不作为交付依据。
5. **建议**：先做 N08/N01/N03/N02 四项（19.2.1、低风险、缺口明确），同时把「主进程通用 native loader」作为共同前置；N05/N04/N06/N07/N09 列为 W1/W2 增量；N10/N11/N12/N13/N14/N15/N16 仅登记；N17 待 W0 后 shadow 对拍。
