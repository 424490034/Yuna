# R7-10：工具链 / 构建 / 交付 / daemon / archive / VCS / eval 只读探索

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-10。
> 上游只读：`D:\code\oh-my-pi`（交付目标 v19.4.0；本地 HEAD 为 `2c974c4c29`，tag v19.4.1，未发版）。下游只读：`D:\code\me\yuan-platform`（分支 `vite`；工作区含其他会话改动）。
> 约束：只写本文档；未改业务代码、未提交、未改上游、未安装/构建。
> 口径：`文件:行号` 为静态定位；「已登记」指 66/67 或既有 phase11 证据已覆盖；「未登记」为本文新发现或未被单独登记的搬运逻辑。所有结论均为只读静态分析，未跑 build/test/install。

---

## 1. 结论摘要

1. **本域真正“未登记且值得立即搬”的纯逻辑只有 3 项**：conventional commit 的 Unicode/格式归一化子集（C01）、commit 校验规则子集（C02）、eval 解释器有界探针（C07）。三者都不依赖上游 worker，可在下游主进程直接落地。
2. **commit 不能整包照搬**：上游是英文过去时、22 种类型、agentic + changelog 全流程；下游仓库规范是中文描述、7 种类型（`conventionalCommitCore.ts:9-27`）。因此只搬「归一化/校验」的纯函数子集，并参数化到下游 7 类型；`normalizeSummaryVerb`（`normalization.ts:185`）等英文时态逻辑明确 N/A。
3. **大量能力下游已有等价实现，不应重复搬运**：选择性提交行级归因（下游 `selectiveAttributionCore.ts` / `selectiveAttributionClassifyCore.ts`）、会话归档搜索词查询（下游 `sessionArchiveSearchCore.ts` + `sessionSearchQueryCore.ts`）、子代理请求预算与结构化 yield（下游 `subagentRequestBudgetCore.ts` / `subagentSchemaCore.ts`）、daemon 退避状态机（下游 `daemonStateCore.ts:78,98`）。
4. **daemon / OVNFS / 自更新 / 构建矩阵属于“架构或环境绑定”**：上游单用户 daemon 的 build identity、lease、adopt、sqlite 持久库，与下游“每模块守护进程 + 状态机”模型不同；native 版本戳、spoof 版本漂移检查、Bazel、metaharness 在下游分别无构建链/无消费方，当前 N/A 或仅作参考。
5. **版本单一来源、native 交付矩阵、自更新安全已在 R4/R5/R6 登记**（`R4-05 10-P1-a`、`R5-04 §6.1`、`R6-08 §6.2`、`R6-11 #6`），本文只做复核与残留登记，不重复立项。
6. **建议**：立即搬运 C01/C02/C07；条件性快速跟进 C06/C08/C12；C03/C04/C11 待产品/架构决策；其余登记为已覆盖或 N/A。

---

## 2. 上游能力盘点

### 2.1 commit / VCS

| 能力 | 上游落点 | 说明 |
|---|---|---|
| 规范化后处理 | `packages/coding-agent/src/commit/conventional/normalization.ts:135` `normalizeCommitUnicode`、`:143` `estimateCommitTokens`、`:148` `capCommitDetails`、`:217` `postProcessCommitMessage`、`:263` `formatConventionalCommit` | Unicode NFKD/NFC 折叠、箭头/分数/全角/空格映射、摘要去尾标点、正文首字母大写与句号、按 token 预算保留高优先级 details |
| 英文时态归一 | `normalization.ts:185` `normalizeSummaryVerb`；`:44` `presentToPast`、`:88` `isPastTenseFirstWord` | 英文 present→past，含 re- 前缀与 refactor→restructured；中文提交不适用 |
| 校验规则 | `commit/conventional/validation.ts:116` `validateCommitMessage`、`:162` `validateScope`、`:181` `validateSummary`、`:236` `validateSummaryContent`、`:289` `validateBody`、`:345` `typeScopeConsistency` | 类型/scope/摘要长度/正文句号/filler/meta phrase/项目名 scope；docs/test/style/build/ci/refactor/perf 与改动文件一致性 |
| 简易校验 | `commit/analysis/validation.ts:25` `validateScope`、`:47` `validateAnalysis` | scope 最多两段且小写、字符集；detail 句号与 120 字 |
| 类型表 | `commit/conventional/commit-types.ts:11` `COMMIT_TYPE_ORDER` | 22 种类型（feat/fix/refactor/docs/test/chore/style/perf/build/ci/revert/deps/security/config/ux/release/hotfix/infra/init/merge/hack/wip） |
| 仓储上下文 | `commit/conventional/service.ts:52` `generateGitCommit`、`:123` `collectGenerationContext` | staged diff、numstat、最近 100 条 commit subject、常见 scope、项目名 |
| Agentic 提交 | `commit/pipeline.ts:16` `runCommitCommand`、`:17` `runAgenticCommit` | 多文件拆分提交、逐文件 analyze、topo-sort、trivial 判定、propose-commit |
| Changelog | `commit/pipeline.ts:70` `updateChangelog`；`commit/changelog/*` | 从 diff 生成/更新 CHANGELOG |
| 推理缓存 | `commit/conventional/cache.ts`（由 `service.ts:14` 引入）、`conventional/inference.ts` | 提交推理缓存，带 TTL |
| 行级归因 | `commit/selective/attribution.ts:280` `attribute`、`:709` `classify`、`:664` `buildContent` | 按编辑快照还原每行归属（own/other/review），支持选择性提交 |
| 原生 Git 引擎 | `crates/vcs/src/types.rs`、`crates/vcs/src/git/*` | 仓库发现/HEAD/status/diff/patch/commitReconciled；NAPI 暴露 |

### 2.2 eval / task

| 能力 | 上游落点 | 说明 |
|---|---|---|
| 有界探针 | `packages/coding-agent/src/eval/probe.ts:72` `runBoundedProbe`、`:157` `probeCandidates` | 探测解释器是否可启动：stdio 全 detach、wall-clock 上限、AbortSignal、进程组/进程树 kill；候选共享一个 deadline |
| 空闲看门狗 | `eval/idle-timeout.ts:11` `IdleTimeout`、`:37` `pause`、`:48` `resume` | 引用计数暂停；host 侧 bridge 等待时暂停，恢复时重开窗口 |
| 取消分类 | `eval/executor-base.ts:209` `getExecutionDeadlineMs`、`:235` `isCancellationError`、`:247` `isTimedOutCancellation`、`:263` `waitForPromiseWithCancellation` | 区分 abort 与 timeout，避免把内核自身 AbortError 当取消 |
| 展示快照去重 | `executor-base.ts:54` `DisplayOutputCollector` | 同 key 的 status 事件原地替换，长 wait 不刷屏 |
| 受管环境 | `executor-base.ts:444` `buildManagedKernelEnvPatch` | `PI_*` 环境白名单/稀疏补丁 |
| runner 暂存安全 | `eval/runner-cache.ts:39` `stageRunnerScript`、`:60` `stageRunnerFiles`、`:80` `isReusableStagedPath` | 每 uid 私有目录、0700、内容 hash、tmp 被清理后自愈、防他人预置 |
| 执行结果模型 | `executor-base.ts:104` `EvalCellResult`、`:156` `kernelResultFromDump` | 输出行/字节/截断/artifact/stdin 统一 |
| 子代理预算 | `task/executor.ts:219` `SOFT_REQUEST_BUDGET`、`:232` `resolveSoftRequestBudget` | 软预算、1.5x 强制收尾、+5 硬停 |
| 结构化产出 | `task/executor.ts:811` `usesYield`、`:840` `finalizeSubprocessOutput` | yield 组装、schema strict/permissive、缺失/空/覆盖告警 |
| spawn 策略 | `task/spawn-policy.ts:24` `resolveSpawnPolicy`、`:66` `spawnDenial`；`task/types.ts:282` `canSpawnAtDepth` | 深度、禁用 agent、允许列表、递归阻断 |

### 2.3 archive / 导出 / 压缩

| 能力 | 上游落点 | 说明 |
|---|---|---|
| 历史查询视图 | `packages/coding-agent/src/archive/archive.ts:123` `listing`、`:175` `archiveSearch`、`:314` `resolveSessionFile`、`:331` `countSessionMessages`、`:435` `ago` | session/project/prompt/recap 视图；词查询、transcript 同步等待、有界消息计数 |
| transcript 视图 | `archive/transcript.ts:21` `archiveTranscript` | 按字符预算渲染 transcript |
| 词查询 | `session/search-query.ts:12` `WordQuery`、`ftsFold`/`ftsTokens` | FTS5 前缀短语、大小写/Latin 变音不敏感、locate |
| HTML 导出载荷 | `export/html/payload.ts:38` `writeBase64Json`、`:80` `jsonPieces` | 流式 base64(UTF-8 JSON)，避免 2^31 字符 OOM；按 4 层容器分片、每块让出事件循环 |
| HTML 导出 | `export/html/index.ts:23` `getTemplate`、`:66` `ExportOptions` | 自包含 viewer、sub-sessions、主题 |
| 会话压缩 | `compress/session.ts:24` `createCompressSession`、`compress/protocol.ts` | 受限会话，仅 rewrite/approve 两工具，隔离一切发现源 |

### 2.4 daemon / OVNFS / 自更新

| 能力 | 上游落点 | 说明 |
|---|---|---|
| daemon 协议 | `packages/coding-agent/src/daemon/protocol.ts:46` `DaemonHello`、`:104` `DaemonOp`、`:291` `parseDaemonBuild`、`:299` `compareDaemonBuilds` | 单用户 daemon、LF JSON、attach 隧道、lease、adopt、watch、subscribe、upgrade、shutdown |
| build identity | `daemon/build.ts:41` `buildStamp`、`:54` `daemonBuildId` | `VERSION+<mtime*1000+size%1000>`，区分同版本不同构建 |
| 持久化 store | `daemon/store.ts:81` `migrate`、`:205` `saveUnit` | sqlite WAL、`envs` 按 hash 去重、按状态转换写、未变化不重写 |
| OVNFS 客户端 | `ovnfs/checkouts.ts:38` `newCheckout`、`:45` `callOvnfs`、`:75` `checkoutStem` | 外部 `ovnfs` 二进制 socket；`new.session` 特性协商；ECONNREFUSED/ENOENT 重启重试 |
| 自更新状态机 | `cli/auto-update.ts:142` `describeAutoUpdate`、`:169` `shouldStartWorker`、`:270` `settle` | 相位机、6h 重试抑制、锁文件、worker 跟随、安装后版本校验 |
| 更新渠道/清单 | `cli/update-cli.ts:146` `resolveReleaseDist`、`:170` `resolveReleaseRename`、`:197` `shouldForceBinaryUpdate` | `omp.dist`/`omp.rename` 前向兼容；大版本默认 binary-only |
| 原子替换 | `update-cli.ts:1213` `replaceBinaryForUpdate`、`:1169` `sweepStaleUpdateArtifacts` | rename 备份、校验失败回滚、Windows/macOS 备份延迟清理 |
| Bun 缓存清理 | `update-cli.ts:863` `pruneBunInstallCache` | 每包仅保留最新缓存版本 |
| 版本戳/防伪 | `scripts/stamp-native-version.ts:175` `stampNativeVersion`、`:75` `refreshAdhocSignature`；`scripts/check-spoofed-versions.ts:49` | 二进制版本哨兵写入 + Mach-O ad-hoc 重签；外部 CLI 版本漂移检测 |

### 2.5 构建 / metaharness

| 能力 | 上游落点 | 说明 |
|---|---|---|
| Bazel 构建 | `BUILD.bazel`、`MODULE.bazel`、`.bazelrc`、`bazel/**` | 8 三元组、hermetic toolchain；R6-08 已定性为上游发布路径 |
| 构建矩阵 | `scripts/bazel-natives.ts`、`scripts/gen-bazel-lock.ts` | 原生矩阵与 crate_universe 锁 |
| metaharness | `packages/metaharness/src/benchmarks.ts:25` `BENCHMARK_DEFINITIONS`、`runner.ts:830` `aggregate` | benchmark 指标定义与聚合；上游内部评测，下游无消费方 |
| 版本来源 | `packages/coding-agent/src/config/setup-version.ts:11` `CURRENT_SETUP_VERSION` | setup 场景版本与 `minVersion` 不变量 |

---

## 3. 下游现状

### 3.1 commit / VCS

- **提交信息生成**：`src/main/utils/git/conventionalCommitCore.ts:9-27` 仅 7 类型；`:51` `buildCommitMessagePrompt`、`:77` `parseCommitMessageResponse`、`:125` `inferCommitTypeFromDiff`；`src/main/utils/git/commitMessageService.ts:43` LLM 生成、`:66` 启发式兜底。**无 Unicode 归一化、无摘要时态/标点后处理、无 token 预算裁剪、无校验报告。**
- **提交 UI 校验**：`src/renderer/packages/ide/src/features/yuna/hooks/useCommitInputDiagnostics.ts:38` `validateCommitInput` 只查行长与仓库规模，不做 type/scope/内容一致性。
- **VCS 原生桥**：`src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:25-31` 已封装 `commitReconciled/diffBlobs/operationKind/readTreeKeepingSparse/applyPatch`；`:45` `REPAIR_HINT` 仍硬编码 19.2.1。
- **选择性提交**：`selectiveCommitCore.ts:40` `composeMessage`、`:119` `commitSelection`；行级归因已在 `selectiveAttributionCore.ts:13-31`、`selectiveAttributionClassifyCore.ts:20/56/130`、`selectiveAttributionItemsCore.ts:25` 实现（与上游同构）。
- **缺失**：`changelog`/`agentic`/`splitCommit`/`proposeCommit`/`commitInference` 在下游源码 grep 无独立实现（仅 `ideChatService.ts` 内零散 changelog 字样）。

### 3.2 eval / task

- **eval 框架**：`src/main/utils/aiRuntime/ide/eval/` 已有 40+ 文件，覆盖审批、预算、资源、输出上限、Python/JS 内核、工具桥、审计、会话。
- **预算/超时**：`evalBudgetCore.ts:38` `createEvalBudget`、`:69` `stopReason` 区分 cancelled/total-budget/cell-timeout；`evalResourceCore.ts:77` 资源守卫。
- **解释器启动**：`pythonWorkerCore.ts:59` `spawnInterpreter` 直接 `spawn(python, ['-u','-c', PYTHON_WORKER_SOURCE])`；`:88` `spawnWorker` 依次尝试候选；**无有界探针、无启动 handshake 超时**。
- **JS 内核**：`jsKernelCore.ts:47` `createJsKernel`；QuickJS 桥 `quickJsBridgeSupport.ts`。
- **子代理**：`subagentRequestBudgetCore.ts:18-22` 软预算/1.5x/+5；`subagentSchemaCore.ts` 结构化校验；`subagentProfileCore.ts:24` 输出 schema。与上游语义接近。
- **缺失**：无 `runBoundedProbe` 等价物；无 idle pause/resume；无展示快照去重（未见同 key status 原地替换）。

### 3.3 archive / 导出 / 压缩

- **会话归档打包**：`sessionPackArchiveCore.ts:272` `packSessionArchive`，tar + 可选 gzip + sha256 + blob 去重 + 临时文件改名；`sessionArchiveCompressCore.ts:197` `compressArchive` worker/stream 双路径。
- **会话归档搜索**：`sessionArchiveSearchCore.ts:12` 引入 `wordQuery`；`:102` snippet、`:117` matches；`sessionSearchQueryCore.ts` 已实现 FTS5 前缀短语/变音折叠。
- **HTML 导出**：`htmlExportService.ts:66` `exportSessionHtmlFile`、`htmlStreamCore.ts:54` `writeSessionHtmlStream` 分块写 HTML；`sessionExportCore.ts:60` markdown/json 文本导出。**是“渲染好的 HTML 分块”，不是上游“自包含 viewer + base64 JSON”。**
- **分享包**：`share/sharePackageCore.ts`、`shareSealCore.ts` 等已存在。
- **线程降级归档**：`threadArchiveCore.ts:31` `writeThreadArchive`。

### 3.4 daemon / OVNFS

- **daemon 状态机**：`src/main/utils/aiRuntime/ide/services/daemon/daemonStateCore.ts:15` 终态、`:78` `computeRestartDelay`、`:98` `shouldRestart`；`daemonServer.ts:153` 就绪日志、`:157` readyPattern、`:109` `pendingCompletions`；`protocolTypes.ts:19` `DaemonRestartPolicy`、`:146` `DaemonCompletionNotification`。
- **既有能力**：就绪日志/端口、崩溃退避、generation、completion 通知；**无**上游式 build identity/upgrade/lease/adopt/sqlite env 去重。
- **OVNFS**：`ovnfs/ovnfsServiceFacadeCore.ts`、`worktree/ovnfsBackend.ts:37` `createOvnfsWorktreeBackend`，已实现客户端 `newCheckout`/`removeCheckout`/`checkoutStem` 与 task 注册表。
- **LSP/MCP/browser daemon**：各自模块化守护进程。

### 3.5 构建 / 版本 / 自更新 / doctor

- **版本**：`src/main/utils/ai/tools/ide/engineVersion.ts:52` `readBundledEngineVersion`；`scripts/bundle-ide-tool.mjs:174-175` 读取 poc 依赖、`:267-268` 写 `engine-version.json`；`scripts/gen-ext-engine-version.mjs:42` 生成宿主 VS Code 版本常量。
- **残留硬编码**：`scripts/bundle-ide-tool.mjs:65` `NATIVES_ARM64_FALLBACK_VERSION='19.2.0'`；`scripts/natives-matrix.mjs:26-28` 同版本回退；`piNativesVcs.ts:45` 19.2.1。
- **构建矩阵**：`scripts/natives-matrix.mjs:288` `validateNativesMatrix`，校验 JS/leaf 版本、`main` 存在；**无 sha256/文件大小清单**。
- **自更新**：`src/main/utils/openclaw/updater/index.ts:51` `AppUpdater` 封装 electron-updater；`:75` 默认不自动下载、`:169` 检查、`:207` 安装、`:215` 5s 倒计时。**无上游式状态文件/重试抑制/发布清单前向兼容/原子二进制替换**。
- **doctor**：`src/main/utils/diagnostics/doctor/checks/installUpdate.ts:14` 读更新器缓存；`src/main/utils/aiRuntime/codeCli/doctor.ts:38` `checkManagedTools`；doctor 体系远强于上游 `extensibility/plugins/doctor.ts:5`。

---

## 4. 可搬运候选（表格）

> 可搬运性：**纯逻辑**=不依赖平台/构建环境；**混合**=依赖 fs/进程/网络；**环境**=依赖平台/构建链；**已覆盖**=下游已有等价实现；**N/A**=无消费方或架构不适用。
> 建议：**立即** / **条件** / **核对** / **延后** / **不做**。

| ID | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C01 | commit 归一化子集：Unicode 折叠、尾标点、正文句号/首字母、details token 预算 | `normalization.ts:135,143,148,217` | `conventionalCommitCore.ts:51/77` 仅拼 prompt/解析；`commitMessageService.ts:43` 无后处理 | 纯逻辑 | 高 | S | 低（中文语义需微调） | 无 | **立即** | `src/main/utils/git/conventionalNormalizeCore.ts`，在 `commitMessageService.ts:59` 解析后调用 | Jest 表驱动：全角/箭头/分数、CJK/越南/韩文长度、尾句号、details 预算 |
| C02 | commit 校验子集：scope 规则、摘要长度/尾标点、docs/test/style/refactor 内容一致性、filler/meta | `validation.ts:116,162,181,236,289,345`；`analysis/validation.ts:25,47` | `useCommitInputDiagnostics.ts:38` 仅行长；后端无校验 | 纯逻辑 | 高 | M | 中（7 类型与 22 类型冲突，需参数化；中文 filler 需新词表） | C01、下游 7 类型枚举 | **立即** | `conventionalValidationCore.ts` + `shared` 类型；后端在 commit 前返回 `errors/warnings`，渲染侧 `useCommitInputDiagnostics` 消费 | Jest：scope 两段/小写/项目名、summary 72/硬限、docs/test/style/refactor 不一致告警、纯中文不误报 |
| C03 | commit 仓储上下文 + 推理缓存 + 类型全集 | `service.ts:123` `collectGenerationContext`；`commit-types.ts:11`；`conventional/cache.ts` | 下游无最近 commit/scope 上下文、无缓存；仅 7 类型 | 混合 | 中 | M | 中（22 类型违反仓库 7 类型规范） | 原生 VCS（已有 `piNativesVcs.ts`） | **延后/部分**：只搬上下文与缓存，不搬 22 类型 | `conventionalContextCore.ts`；缓存可复用 SQLite | 单测：最近 scope 统计、项目名归一、缓存 TTL |
| C04 | agentic 拆分提交 + changelog | `pipeline.ts:16-17,70`；`commit/agentic/*`；`commit/changelog/*` | 下游无 agentic/changelog/split/propose/inference | 混合（LLM+VCS） | 中 | L | 高（多模型角色、拆分歧义、与现有 UI 冲突） | C03、模型角色、VCS | **延后** | 独立 feature 子目录，不侵入现有 commit 流 | 集成测试：多文件拆分、CHANGELOG 追加、dry-run |
| C05 | 选择性提交行级归因 | `selective/attribution.ts:280,664,709` | 下游已实现同构 `selectiveAttributionCore.ts:13-31`、`selectiveAttributionClassifyCore.ts:20,56,130` | 已覆盖 | — | — | — | — | **核对**（不搬） | 对拍 upstream fixture | 用上游 attribution 测试样本对拍 own/other/review |
| C06 | HTML 导出流式 base64 JSON（自包含 viewer） | `export/html/payload.ts:38,80`；`export/html/index.ts:23,66` | `htmlStreamCore.ts:54` 只流式写已渲染 HTML；无 base64 JSON 载荷 | 纯逻辑 | 中低 | S | 低（格式不同，需产品决定是否采用自包含 viewer） | 导出模板/前端 viewer | **条件** | `src/main/utils/aiRuntime/ide/docs/htmlPayloadCore.ts` | Jest：分块边界（1/2/3 字节余数）、大 payload 不 OOM、与 `Buffer.toBase64()` 字节一致 |
| C07 | eval 解释器有界探针 | `eval/probe.ts:72,157` | `pythonWorkerCore.ts:59,88` 直接 spawn，无启动探针/超时；启动挂起可拖死会话 | 纯逻辑 + 进程 | 高 | S | 低（Windows 进程树 kill 需 fallback） | 原生 `Process.killGroup` 或 node tree-kill | **立即** | `src/main/utils/aiRuntime/ide/eval/evalProbeCore.ts`，在 `spawnWorker` 前探测候选 | Jest：假挂起进程超时、候选共享 deadline、abort、ENOENT、进程树清理 |
| C08 | eval idle watchdog（pause/resume 引用计数） | `eval/idle-timeout.ts:11,37,48` | `evalBudgetCore.ts:38` 只有 deadline，无 host 等待暂停/恢复 | 纯逻辑 | 中 | S | 低（下游 host 串行，收益依赖并发 bridge） | C07 | **条件**（有并发 host 等待时） | `evalIdleTimeoutCore.ts`；与 `evalBudgetCore` 组合 | Jest：pause 计数、resume 重开窗口、dispose 幂等、timer unref |
| C09 | eval 取消分类/展示快照去重/受管 env | `executor-base.ts:54,209,235,247,263,444` | `evalBudgetCore.ts:69` 有 stopReason；未见 status 快照原地替换与统一取消分类 | 纯逻辑 | 中 | S | 低 | 无 | **可选**（按输出体验） | `evalDisplayDedupCore.ts` / `evalCancellationCore.ts` | Jest：同 key 替换、abort vs timeout、env 白名单/稀疏 |
| C10 | 子代理预算/深度/结构化 yield | `task/executor.ts:219,232,811,840`；`spawn-policy.ts:24,66`；`task/types.ts:282` | 下游 `subagentRequestBudgetCore.ts:18-22`、`subagentSchemaCore.ts`、`subagentProfileCore.ts:24` 已等价 | 已覆盖 | — | — | — | — | **核对**（不搬） | 对照软预算/硬停/缺 yield 告警 | 对拍 yield 空/缺/schema 覆盖三态 |
| C11 | daemon build identity + 持久化 store/lease/upgrade | `daemon/build.ts:41,54`；`daemon/protocol.ts:104,291,299`；`daemon/store.ts:81,205` | `daemonStateCore.ts:15,78,98` 只有状态机/退避；`protocolTypes.ts` 无 build identity/lease/adopt；无 sqlite env 去重 | 混合 | 中 | M | 中高（与下游每模块 daemon 架构不同） | 下游 daemon 生命周期改造 | **延后**（先做 build identity 纯函数） | `daemonBuildIdCore.ts`（`VERSION+mtime/size`）先落地 | 单测：mtime/size 排序、同版本不同构建区分、跨平台路径 |
| C12 | 自更新发布清单前向兼容 + 原子替换/陈旧清理 | `update-cli.ts:146,170,197,1169,1213` | `updater/index.ts:51` 由 electron-updater 负责安装；无 `dist/rename` 契约、无原子二进制替换 | 混合 | 中 | S/M | 中（electron-updater 已覆盖大部分，重复实现有冲突） | electron-updater 发布格式 | **条件** | `updater/releaseManifestCore.ts` 只做清单解析/大版本 binary-only 判定 | Jest：`omp.dist` 未知值→binary、rename 链上限、major 跃迁判定 |
| C13 | native 二进制版本哨兵 + Mach-O ad-hoc 重签 | `scripts/stamp-native-version.ts:175,75` | 下游消费预构建 npm leaf，不自行链接 addon | 环境（二进制/签名） | 低 | M | 高（签名/平台） | 自建 native 构建链 | **不做（当前）** | 若未来自建 leaf 再评估 | 二进制差分、签名验证 |
| C14 | spoof 版本漂移检查 / Bazel / metaharness | `scripts/check-spoofed-versions.ts:49`；`BUILD.bazel`；`metaharness/src/benchmarks.ts:25` | 下游不伪造外部 CLI 版本、无 Bazel、无 benchmark harness | N/A | — | — | — | — | **不做** | — | — |

**候选合计：14。建议立即：C01、C02、C07（3 项）。条件性快速跟进：C06、C08、C12（3 项）。核对不搬：C05、C10。延后/待决：C03、C04、C11。N/A：C13、C14。**

### 4.1 立即项详述

#### C01 commit 归一化子集

- **搬什么**：`normalizeCommitUnicode` 的 Unicode 折叠表与 NFKD→NFC 策略（`normalization.ts:5-121,135`）；摘要去尾标点/折叠空白（`:217-232`）；正文去项目符号、首字母大写、补句号（`:234-252`）；`capCommitDetails` 的 token 预算与优先级（`:148-182`）。
- **不搬什么**：`normalizeSummaryVerb`（`:185`）与 `presentToPast`（`validation.ts:44`）——下游摘要为中文，无英文时态；`formatConventionalCommit`（`:263`）与下游 `formatCommitMessage`（`conventionalCommitCore.ts:99`）重复。
- **落点与接入**：新增 `src/main/utils/git/conventionalNormalizeCore.ts`；在 `commitMessageService.ts:59` `parseCommitMessageResponse` 成功后、`:61` 返回前调用；保持 `ParsedCommitMessage` 结构不变。
- **测试**：全角括号/箭头/分数、中文与越南语/韩文长度不误判、`。。`/`.` 去尾、details 超预算保留安全/breaking/perf 优先、空 body 不产生空行。

#### C02 commit 校验子集

- **搬什么**：`validateScope`（`validation.ts:162`）的项目名 scope 拒绝；`validateSummary`（`:181`）的长度/尾句号；`validateBody`（`:289`）的句号/时态（中文时态关闭）；`typeScopeConsistency`（`:345`）中适用于 7 类型的 `docs`/`test`/`style`/`refactor` 检查；`analysis/validation.ts:25,47` 的 scope 两段/小写/字符集。
- **参数化**：类型集合取下游 `conventionalCommitCore.ts:19-27` 的 7 类；`build/ci/perf` 分支关闭；filler/meta phrase 需新建中文词表（如「更新」「修改」是否算 filler 需产品确认）。
- **落点**：新增 `src/main/utils/git/conventionalValidationCore.ts`，返回 `{ errors, warnings }`；在 `commitMessageService.ts` 生成后返回校验摘要；渲染侧 `useCommitInputDiagnostics.ts:38` 合并展示。
- **测试**：scope 为项目名/两段/大写/非法字符；summary 72 字符与硬限；docs 无文档、test 无测试、style 含代码、refactor 新建文件的告警；纯中文正文不因时态误报。

#### C07 eval 有界探针

- **搬什么**：`runBoundedProbe` 的 stdio 全 detach、wall-clock 上限、AbortSignal、进程组/进程树 kill（`probe.ts:72-127`）；`probeCandidates` 的候选共享 deadline 与预算耗尽短路（`:157-196`）。
- **下游改造**：`pythonWorkerCore.ts:88` `spawnWorker` 在尝试候选前调用探针（`python -c "import sys;sys.exit(0)"`）；探针失败/超时跳过候选；探针成功后再 `spawnInterpreter` 启动真实 worker。`createPythonWorker` 的首次 ready 帧也应有独立超时（当前无）。
- **依赖**：上游用 `@oh-my-pi/pi-natives` 的 `Process.killGroup`/`killTree`；下游无该导出，需 `child_process` 进程树 kill fallback（Windows `taskkill /T /F` 或逐级 kill）。
- **测试**：假挂起脚本 10s 上限被 kill；两个候选共享 10s 总预算；abort 立即返回；ENOENT 快速失败后继续下一候选；探针失败不留下子进程。

---

## 5. 纯逻辑 vs 环境依赖

### 5.1 纯逻辑（可直接在主进程落地，无平台构建依赖）

| ID | 说明 |
|---|---|
| C01 | Unicode 折叠、字符串归一化、token 估算、details 预算 |
| C02 | 正则/结构校验，参数化类型表 |
| C05 | 行级归因（下游已实现，可对拍） |
| C06 | base64 分块编码（纯字符串/字节） |
| C07 | 探针调度、deadline、候选选择（进程 kill 有平台分支） |
| C08 | 引用计数看门狗、timer 管理 |
| C09 | 取消分类、展示去重、env 补丁 |
| C10 | 预算数值、schema 校验、yield 归一化（下游已实现） |
| C11 部分 | `buildStamp`/`compareDaemonBuilds` 纯计算 |
| C12 部分 | `resolveReleaseDist`/`resolveReleaseRename`/`shouldForceBinaryUpdate` 纯解析 |

### 5.2 混合（依赖 fs/进程/网络，但可抽象为纯核心 + 薄适配）

| ID | 依赖点 |
|---|---|
| C03 | 原生 VCS 读 diff/log；可把 scope 统计做成纯函数 |
| C08 | 与 eval 内核/工具桥的暂停点对接 |
| C11 | sqlite、进程 spawn、socket/pipe |
| C12 | 文件 rename/perm、electron-updater、网络清单 |

### 5.3 环境依赖 / 架构不适用

| ID | 原因 |
|---|---|
| C04 | agentic 拆分/changelog 依赖模型角色、VCS 状态与 UI 交互，属产品级功能 |
| C13 | 需自建 native 构建链（Mach-O 签名、平台 toolchain） |
| C14 | Bazel 无下游构建链；metaharness 无消费方；spoof 版本下游不伪造 |
| OVNFS 外部协议 | 下游已用内部 OVNFS 后端 + 客户端，不再接上游外部二进制协议 |
| daemon 全量协议 | 下游每模块 daemon，非单用户全局 daemon；仅纯函数可借 |

---

## 6. 排序建议

| 顺序 | ID | 理由 | 预估 |
|---|---|---|---|
| 1 | C01 | 纯逻辑、零依赖、直接提升提交信息一致性 | S（0.5~1 人日） |
| 2 | C02 | 纯逻辑、可参数化；补下游提交质量门禁 | M（1~2 人日） |
| 3 | C07 | 直接消除 Python 启动挂起拖死会话的风险 | S（1 人日，含进程树 kill） |
| 4 | C08 | 在 C07 之后补 host 等待暂停；收益依赖并发 | S |
| 5 | C06 | 仅当决定采用自包含 HTML viewer 时 | S |
| 6 | C12 | 仅当调整 electron-updater 发布清单/大版本策略时 | S/M |
| 7 | C11 | 先只落 `buildStamp`/`compareDaemonBuilds` 纯函数 | S（纯）/M（全量） |
| 8 | C03 | 上下文/缓存可独立做；类型全集不搬 | M |
| 9 | C04 | 产品级，单独立项 | L |
| — | C05/C10 | 只做对拍，不排期 | — |
| — | C13/C14 | 不做 | — |

**依赖关系**：C02 依赖 C01 的输出结构；C08 依赖 C07 的取消语义；C04 依赖 C03；C11 全量依赖 daemon 生命周期改造。C01/C02/C07 相互独立，可并行。

---

## 7. 风险与待决

### 7.1 风险

| # | 风险 | 说明 | 缓解 |
|---|---|---|---|
| R1 | 7 类型 vs 22 类型冲突 | 上游校验/提示词按 22 类型设计；下游 AGENTS 明确 7 类型（`conventionalCommitCore.ts:9-27`） | C02 参数化类型表，关闭 build/ci/perf 分支；不搬 C03 类型全集 |
| R2 | 英文时态逻辑误伤中文 | `presentToPast`/`isPastTenseFirstWord` 对中文摘要会误报 | C01/C02 显式排除时态检查；仅对 ASCII 首词可选启用 |
| R3 | 中文 filler/meta 词表缺失 | 上游 `validation_data.json` 为英文；直接套用会漏报/误报 | 新建中文词表，先只做 warning，不阻断 |
| R4 | eval 进程树 kill 平台差异 | 上游依赖 native `killGroup`；下游需 fallback | 探针先 `SIGKILL` 子进程，Windows 用 `taskkill /T /F`；测试覆盖 |
| R5 | daemon 架构错配 | 上游单用户全局 daemon 有 lease/adopt/upgrade；下游每模块 daemon | 只搬纯计算（build identity），协议层不搬 |
| R6 | electron-updater 重复实现 | C12 若重写替换/清理会与 electron-updater 冲突 | 只搬清单解析/判定纯函数，替换交 electron-updater |
| R7 | 版本硬编码残留 | `bundle-ide-tool.mjs:65`、`natives-matrix.mjs:26-28`、`piNativesVcs.ts:45` 仍写 19.2.x | 已在 R5-04/R6-03 登记 CT-21，本轮不重复；升级时统一收敛 |
| R8 | 下游工作区有其他会话改动 | 本任务只读；落点建议可能与并行会话冲突 | 实施前认领文件；C01/C02 为新文件，冲突面小 |

### 7.2 待决项

1. **commit 类型策略**：是否维持仓库 7 类型（AGENTS 规范），还是引入上游 22 类型？本报告默认维持 7 类型，C02 据此参数化。
2. **中文 filler/meta 词表**：哪些词算 filler（「更新」「调整」「修改」）、哪些算 meta（「本次」「代码」），需产品确认后再启用 warning。
3. **eval 探针范围**：只探 Python，还是 JS/Julia/Ruby 也统一？下游当前只有 Python/JS 内核，建议先 Python。
4. **idle watchdog 是否必要**：下游 `evalHostServiceCore.ts:133` 串行队列已避免多 cell 并发；若未来允许 host bridge 长等待，再引入 C08。
5. **HTML 导出格式**：是否要上游式自包含 viewer（base64 JSON），还是维持现有分块 HTML？决定 C06 是否落地。
6. **daemon build identity**：下游是否需要跨版本复用 daemon（升级后旧 daemon 自动退出）？若不需要，C11 仅登记。
7. **自更新清单契约**：electron-updater 的 feed 是否需要支持 `dist/rename`/大版本 binary-only？决定 C12。
8. **目标版本口径**：仍按 v19.4.0 交付（19.4.1 未发版）；C13/C14 与版本无关，不受影响。

### 7.3 未确认项（单列）

- 未运行任何 build/test/install；C07/C08/C12 的行为均为静态推断。
- 未验证下游 `htmlExportService`/`sharePackageCore` 是否存在任何路径嵌入 base64 JSON（只读 grep 未见 `base64`）。
- 未验证下游 `selectiveAttributionCore` 与上游 `attribution.ts` 的逐字节等价（结构与函数名一致，未跑对拍）。
- 未验证中文 filler/meta 词表的实际误报率。
- 未确认 metaharness/Bazel 未来是否会被下游复用；当前判定 N/A。
- 未验证 Windows 下 `taskkill /T /F` 对探针进程树的清理时序。

---

## 8. 结论

1. **本域未登记且可立即搬运的纯逻辑共 3 项**：C01 commit 归一化子集、C02 commit 校验子集、C07 eval 有界探针。三者均可在下游主进程独立落地，不依赖 worker 升级。
2. **必须做裁剪**：commit 只搬「归一化/校验」子集，不搬英文时态、22 类型、agentic/changelog；否则违反下游仓库 7 类型与中文提交规范。
3. **已覆盖项不要重复造**：选择性提交归因、会话归档搜索、子代理预算/结构化 yield、daemon 退避状态机在下游已有等价实现，建议只做对拍。
4. **环境/架构绑定项保持 N/A 或延后**：native 版本戳、spoof 漂移、Bazel、metaharness、上游全局 daemon 协议；其中 daemon build identity 可作为纯函数先行登记。
5. **版本单一来源、native 矩阵、自更新安全已在 R4/R5/R6 登记**（`R4-05 10-P1-a`、`R5-04 §6.1`、`R6-08 §6.2`、`R6-11 #6`），本文只复核残留硬编码，不重复立项。
6. **下一步**：先并行落 C01/C02/C07；C02 的类型表与中文词表需 Sir/产品确认后再启用阻断；C06/C08/C12 待对应产品决策。

---

*证据边界：本文仅基于上游 `D:\code\oh-my-pi` 与下游 `D:\code\me\yuan-platform` 的只读文件检索、`git`/`Select-String` 与文件阅读；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。*
