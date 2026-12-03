# 第十一期 OMP 同步（round 11）— 轨道 02：工具 / 编辑 / 执行面

> 上游：`D:\code\oh-my-pi`，`HEAD = 2c974c4c`（19.4.1），基线 `0ba99d7b35`（19.2.1）。
> 范围：`packages/coding-agent/src/tools/`（read/write/edit/grep/glob/bash/apply_patch/hashline/magic/shell/approval 等）+ `src/edit/`。
> 只读分析：未运行 pnpm/build/test，未逐文件全读；Rust crate 仅观察调用契约（`pi-natives` 导出）。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS）。关键事实：IDE 文件类工具的**执行**透传至随包 worker（`build/ide-tool-poc/node_modules/@oh-my-pi/pi-coding-agent`），当前版本仍为 **19.2.1**；工具 catalog 由 `build/ide-tool-poc/dump-tools.ts` 从该 worker dump 生成（`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`）。因此本次上游工具面变更会**直接改变下游实际执行语义**，而不只是文档差异。

---

## 1. 范围与方法

- `git diff --stat 0ba99d7b35..HEAD -- packages/coding-agent/src/tools/` 命中约 896 个文件条目；大量为格式化/拆分类重写（`-w` 后显著收窄），故先按提交语义筛高价值项，再用 `git diff -w` 聚焦 schema、执行语义、输出/详情结构、审批、超时/取消。
- 重点文件：`tools/bash.ts`、`tools/bash-approval-policy.ts`(新)、`tools/bash-access.ts`(新)、`tools/details/bash.ts`、`tools/read.ts`+`read-format/selector`、`tools/write.ts`、`tools/grep.ts`、`tools/glob.ts`、`tools/hashline-format.ts`、`tools/hashline-header-path.ts`、`tools/details/edit.ts`、`tools/approval.ts`、`tools/tool-interceptor.ts`(新)、`tools/registry.ts`(新)、`edit/index.ts`、`edit/checkout-notice.ts`(新)、`async/job-id.ts`(新)。
- 下游核对用 grep 工具（环境无 ripgrep），核对以 `src/main/utils/ai/tools/ide/**`、`src/main/utils/aiRuntime/ide/**`、`src/renderer/packages/ide/src/features/yuna/**` 为主。

---

## 2. 改动概览（与下游强相关）

| 面 | 上游 19.4.1 变化 | 关键提交 |
|---|---|---|
| bash 参数 | **移除 `cwd` 参数**（schema/Input/prompt/renderer），`cd <path> && ...` 仍选目录 | `558861fbe5` |
| bash 超时 | `timeout` 描述改为“0 禁用截止除非被 `tools.maxTimeout` 封顶”，capped 变体由 live 变体派生；`formatTimeoutClampNotice` | `a69c886b96`/`bb2d66db39`/`826fcb83d1` |
| bash 异步 | job id **由 `bg_N` 改为两词 slug**（`deriveBashJobSlug`/`deriveEvalJobSlug`/`deriveTextSlug`，`-2/-3` 冲突后缀）；`AsyncJobManager` 改为会话级 `usedAutoIds` | `1122fba3af` |
| bash 详情 | 新增 `access`（`read\|write\|execute`）与 `changes`（`ToolCommandRenderDispatch[]`，按 `edit` diff / `write` 卡片展示） | `ce654b815a` |
| bash 审批 | 用**原生 AST 分析器**替换 TS 扫描器；新增 `bash-approval-policy.ts`；yolo 只认显式 `policy`（新增 `ToolApprovalQuery`、`canToolAllowAvoidPrompt`） | `fc2973a110`/`5497f12fbc`/`40b4aafa9f` |
| edit | per-file/details 新增 **`checkoutNotice`**（跨 worktree 编辑提示）；预览新增 **`notice`**（ssh:// 远程延迟预览，非 error）；远程 URL 预览延迟到批准后 | `4fa2df9495`/`9d5fcdebb3`/`399e38f224` |
| write | 写前**自动剥离 hashline 展示前缀**（`STRIPPED_NOTE`）；**拒绝用截断 read 投影创建新文件** | `4719ce36c0`/`60b2c8c832` |
| glob | `limit` schema 由 `1..200` 放宽为 `>=1`，运行时仍**钳到 200**；limit meta 新增 `requested`；`assertNotFilesystemRoot` | 见 `glob.ts` diff |
| grep/read | `resolveReadPath` 改 async（非阻塞）；grep 描述不再按 hashline/line-number 模式变体；read 新增 **spill 预算均摊**、远程 notebook 单元格投影；图片压缩 `images.autoResize → images.noAutoResize`（反义） | `58c41ea1de`/`50e131e326`/`25fed5306c` |
| 新能力 | `toolInterceptor.rules`（regex + judge 拦截/改道工具调用）；`find` 墙钟预算可配 | `82e74d45c8`/`82baa3329d` |
| hashline 原语 | 格式/编号/剥离等下沉到 `@oh-my-pi/pi-natives`（TS 侧仅 re-export）；头正则仅重构，**格式未变**（`[PATH#XXXX]`，4-hex） | 见 `hashline-format.ts` diff |

---

## 3. P0 / P1 / P2

| 编号 | 级别 | 上游改动 | 对下游影响 | 下游现状 | 判定 |
|---|---|---|---|---|---|
| B-1 | **P0** | bash 移除 `cwd` 参数（`additionalProperties:false`） | 升级 worker 后模型/UI 传 `cwd` 会被 schema 拒绝（硬报错） | catalog 仍含 `cwd`；无显式传参但 schema/描述需重生成 | **部分** |
| B-2 | **P0** | 异步 job id `bg_N` → 两词 slug | `proc://<id>` 展示、prompt、UI/测试对 `bg_` 的字符串假设失效 | `workerAsyncJobRegistry` 透传 `frame.job.id`（不透明）；但 `ideProcUrlCore`/测试/描述大量 `bg_N` | **部分** |
| R-1 | P1 | `write` 拒绝截断 read 投影建新文件 | 模型误用会收到新拒绝文案，流程可能需重读 | 有 `writeGuardCore` 覆盖“用更小内容覆盖”告警，非同一拒绝 | **部分** |
| G-1 | P1 | glob `limit` 放宽但钳 200 + `requested` meta | 大 limit 请求行为变化；limit 通知新增字段 | catalog `limit` 无上限说明；运行在 worker 内 | **部分** |
| E-1 | P1 | edit `checkoutNotice` / 预览 `notice` | 预览渲染需区分 notice（淡显）与 error；否则跨 worktree/远程预览展示异常 | `agentChatSegments` 只认 error/diff，无 notice 处理 | **缺失** |
| B-3 | P1 | bash 详情 `access`/`changes` | 渲染层可展示“本次 bash 改了哪些文件”卡片 | 下游无 `access`/`changes` 消费 | **缺失** |
| B-4 | P1 | `timeout`/`tools.maxTimeout` 语义 + 新 `notify` 参数 | catalog/描述过期；`notify` 不被下游 schema 暴露 | catalog 旧描述；缺 `notify` | **部分** |
| H-1 | P1 | hashline 原语下沉 `pi-natives` | 需 `pi-natives` 与 worker 同版本；格式未变，兼容 | 下游自实现 hashline 解析（`ideConflictUriCore`/`agentChatSegments`），格式仍匹配 | **已有（格式）** |
| R-2 | P2 | read spill 预算均摊 + 远程 notebook 单元格投影 | 大输出读取切片/远程 notebook 行为变化 | 下游有自己的 spill（`localSpillCore`），语义相近 | **部分** |
| S-1 | P2 | `images.autoResize` → `images.noAutoResize`（反义） | 旧设置键被丢弃；若下游/worker 配置含旧键需迁移 | 下游未暴露 `images.*`；worker 自读配置 | **缺失（低风险）** |
| G-2 | P2 | grep `resolveReadPath` async（非阻塞） | 仅内部性能，无契约变化 | 执行在 worker 内 | **不适用** |
| N-1 | P2 | `toolInterceptor`（regex+judge 拦截） | 可选新能力；不接入无影响 | 未实现 | **缺失** |
| A-1 | P2 | bash 审批原生 AST 分析器 + yolo 查询语义 | 审批守卫更精确；yolo 只认显式 policy | 下游自研审批（`agentApprovalCore`/`proToolPolicyCore`），不共享 | **部分** |
| F-1 | P2 | `find` 墙钟预算可配 | 可选 | 下游 catalog 无 `find` | **缺失** |

---

## 4. 破坏性与协议变更

1. **bash 输入 schema（破坏性，wire）**：`cwd` 删除；schema 为 `additionalProperties:false`，旧调用带 `cwd` → 直接拒绝。同时 `timeout` 语义/描述与 capped 变体改变；新增 `notify`（async/service 变体）。提交 `558861fbe5`。
2. **异步 job 标识（破坏性，字符串契约）**：`bg_N` 不复存在，改为 `cargo-build`、`bun-test`、`eval-py` 等两词 slug（冲突 `-2/-3`）。任何按 `bg_` 前缀判型/解析的代码失效。提交 `1122fba3af`。
3. **设置键（破坏性，配置）**：`images.autoResize` 变为反义 opt-out `images.noAutoResize`，旧值被丢弃（`config/settings.ts` 迁移逻辑）。提交 `25fed5306c`。
4. **工具返回详情结构（增量，向后兼容）**：
   - `BashToolDetails` 新增 `access?: "read"|"write"|"execute"`、`changes?: ToolCommandRenderDispatch[]`。
   - `EditToolDetails`/`EditToolPerFileResult` 新增 `checkoutNotice?: string`。
   - `PerFileDiffPreview` 新增 `notice?: string`（延迟远程预览，非错误）。
5. **审批查询（内部接口，行为）**：`tool.approval(args, ctx, query)` 新增第三参 `ToolApprovalQuery{prompts}`；yolo 只采纳显式 `policy`，不再靠 `prompts` 提示。
6. **edit 预览时序**：ssh:// 目标在批准后拉取并带 cksum 写回；预览期以 `notice` 占位（不再计入失败）。
7. **hashline 原语**：TS 不再实现格式化/剥离，统一 re-export 自 `@oh-my-pi/pi-natives`（需与 worker/leaf 包同版本）。

---

## 5. 下游映射与冲突

| 关注点 | 下游文件 | 冲突/缺口 |
|---|---|---|
| worker 版本 | `build/ide-tool-poc/node_modules/@oh-my-pi/pi-coding-agent` = **19.2.1**；`build/ide-tool-poc/package.json` | 未升级到 19.4.1，工具行为仍为旧版 |
| 工具 catalog | `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`（由 `build/ide-tool-poc/dump-tools.ts` 生成） | bash 含 `cwd`、旧 timeout 文案、缺 `notify`；需重生成 |
| 工具执行 | `src/main/utils/ai/tools/ide/proxy/ideToolProxies.ts`、`IdeToolWorkerClient.ts`、`worker/ideToolWorkerFrames.ts` | `cwd` 是 RPC 会话字段，非 bash 参数；升级后由 catalog 驱动，风险主要在模型侧 |
| 异步 job | `src/main/utils/aiRuntime/ide/chat/workerAsyncJobRegistry.ts`、`ideProcUrlCore.ts`、`asyncJobManagerCore.ts`、`__tests__/workerAsyncJobRegistry.test.ts` | 透传 `frame.job.id` 视作不透明尚可；但 `proc://bg_1`、`bg_N` 描述与测试夹具硬编码需兼容 slug |
| 设置 | `src/main/utils/aiRuntime/ide/settings/defaultSettingsCatalogCore.ts` | 未暴露 `images.*`；`agent.editMode` 已 `hashline/magic`（与上游一致） |
| edit 渲染 | `src/renderer/packages/ide/src/features/yuna/utils/agentChatSegments.ts` | hashline 预览已实现；缺 `checkoutNotice`/`notice` 处理 |
| write 守卫 | `src/main/utils/aiRuntime/ide/chat/writeGuardCore.ts`、`ideConflictUriCore.ts` | 已实现 hashline 前缀剥离（`STRIPPED_NOTE` 同名同义）；截断投影拒绝仅部分 |
| bash 文件变更展示 | （无对应） | 无 `access`/`changes` 消费 |
| 拦截器 | （无对应） | 无 `toolInterceptor` |

> 说明：下游同时存在 `src/main/utils/aiRuntime/ide/chat/ideNativeTools.ts`（yuan 自有 chat 路径）与 `src/main/utils/ai/tools/ide/**`（IDE 工具 worker 路径）。轨道 02 的破坏面主要落在**前者通过 worker 执行的文件工具**；后者自有实现需与上游格式保持同步。

---

## 6. 建议任务卡

**T1（P0）升级 vendored worker 并重生成工具 catalog**
- 目标：`build/ide-tool-poc/package.json`（`@oh-my-pi/pi-coding-agent`/`pi-natives` → 19.4.1 及配套 leaf）、`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`（经 `dump-tools.ts` 重生成）。
- 验收：catalog 中 bash 无 `cwd`、含 `notify`、`timeout` 描述含 `tools.maxTimeout`；`ideToolSmoke.real.test.ts` 通过；`bash-cd-root` 类回归通过。
- 冲突：`IdeToolWorkerClient`/`workerPaths` 版本探测、`engineVersion` 清单需同步。

**T2（P0/P1）异步 job id slug 兼容**
- 目标：`workerAsyncJobRegistry.ts`、`ideProcUrlCore.ts`、`asyncJobManagerCore.ts`、相关 `__tests__`，以及提示词/描述中 `bg_N` 文案。
- 验收：`proc://<slug>` 正常列出/读取/终止；旧 `bg_N` 记录仍可被识别（兼容分支）；workerdelivery 快照 id 不被误判。
- 冲突：`ideAsyncJobs.ts` 头部 `[${job.id}]` 展示、`job-widgets` 命名。

**T3（P1）edit 预览 notice / checkoutNotice 渲染**
- 目标：`src/renderer/packages/ide/src/features/yuna/utils/agentChatSegments.ts` 及其测试；`IdeToolResultDetails` 透传。
- 验收：`notice` 淡显不当作失败；`checkoutNotice` 展示跨 worktree 提示；hashline 预览不回退。

**T4（P1）bash 结果 `access`/`changes` 渲染**
- 目标：bash 详情解析与 `file_edit`/`write` 卡片复用；新增纯核心 + 单测。
- 验收：bash 触发的文件改动显示为 edit diff / write 卡片；`access` 徽标展示。
- 冲突：与既有 file_edit 分段逻辑（`agentChatSegments` legacy 分段）去重。

**T5（P2）设置与能力对齐**
- 目标：`defaultSettingsCatalogCore.ts`（如转发 `images.noAutoResize`）、`tools.maxTimeout`、可选 `toolInterceptor.rules` 接入。
- 验收：旧 `images.autoResize` 迁移丢弃不报错；`toolInterceptor` 未配置时零开销。

**T6（P2）行为回归验收**
- 目标：read spill 预算、glob `limit` 钳制、write 截断投影拒绝、hashline 格式。
- 验收：Jest 覆盖 `local://N.log` 切片、`limit>200` 通知含 `requested`、截断 write 拒绝文案、hashline 头解析。

---

## 7. 未纳入与风险

- **Rust crate 内部**（`crates/edit|ast|shell|builtins|vfs`）未深入；`pi-natives` 新增的 hashline/shell 原语仅从 TS 侧观察，需 Rust 轨道确认 leaf 版本与 ABI。
- `registry.ts`/`index.ts` 的大规模迁移是工具注册框架重构（新 `registry.ts` +1003，旧 `index.ts` -972），对下游 `IdeToolWorkerClient` 的 **RPC 帧/工具名录**可能带来间接变化，需在 T1 重生成后比对 catalog 全量。
- 分组重写（oxfmt）令 `git diff --stat` 噪声大，个别语义改动可能被误判为纯格式；本报告以 `-w` 过滤后抽样确认。
- `find` 工具、GL（GitLab）工具、browser/computer 面不在本轨道主目标，仅记录未纳入。
- 无法确认下游是否在运行时向 worker 下发含 `images.*` 的配置：若 worker 自读工作区配置，则 S-1 风险更低；建议 T5 前实测确认。
