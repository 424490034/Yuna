# 第十二期 OMP 同步（round 12）— 轨道 02：工具 / 编辑 / 执行 / Web / 审判 / 提交 / 内部URL

> 上游：`D:\code\oh-my-pi`，`HEAD = ec6b512c22`（v19.5.1+34），区间 `2c974c4c29..HEAD`。基线 `2c974c4c29` ≈ 19.4.1。
> 交付目标：**v19.5.1**（tag `v19.5.1` = `1260b67459`）。tag 之后的未发版提交仅无争议者登记（本轨仅 `de03322b35`：`read rev` → `git://show`）。
> 范围：`packages/coding-agent/src/tools/**`、`src/edit/**`、`src/exec/**`、`src/internal-urls/**`、`src/subprocess/**`、`src/web/**`、`src/judgment/**`、`src/commit/**`、`packages/typescript-edit-benchmark/**`。
> 只读分析：未跑 build/test，未建 worktree；Rust crate 仅观察 JS 侧调用契约（`@oh-my-pi/pi-natives`）。
> 下游：`D:\code\me\yuan-platform`（branch `vite`，Electron + React/TS）。**关键事实**：下游 IDE 文件类工具的**执行**透传至随包 worker `build/ide-tool-poc/node_modules/@oh-my-pi/pi-coding-agent`，当前版本 **19.4.0**（`build/ide-tool-poc/package.json` = `19.4.0`）；工具 catalog `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json` 由该 worker dump 生成。因此上游 19.4.2→19.5.1 的工具面变更会**直接改变下游实际执行语义**。下游另有自有 chat 路径 `src/main/utils/aiRuntime/ide/chat/**`（`ideNativeTools.ts` 等）自行实现/解析同类工具。

---

## 1. 变更概览

| 面 | 上游变化（19.4.2→19.5.1） | 关键提交 |
|---|---|---|
| **bash 后台模型** | **移除 `async` 参数**；`cmd &` 返回即得 job id；`notify` 仅观察输出；bash/eval 共享 **60s 前台窗口**；删除 `async.enabled`/`bash.autoBackground.*`/`eval.autoBackground.*`/`bash.reapBackground`；后台作业进入受跟踪 job（`wait`/`proc://`） | `c1bd7059c0` |
| **bash 执行边界** | 新增 `exec/shell-job-controller.ts`（512 行）承载作业准入/发布/丢弃；`file-change-privacy.ts` 输出掩码；touch 通道改走 daemon（`openDaemonTouch`）；`[output incomplete …]` 提示；`PYTHONUNBUFFERED` 仅注入启动的 Python 进程；Windows 按 Git Bash 解析 `/usr/bin`、`/tmp`、`JAVA_HOME` | `c1bd7059c0`/`9b3ea14b78`/`3b348be726` |
| **edit 默认格式** | 默认编辑模式改为 **sloppy**，新语法 `@@:open path` + `@@:find` + `@@:rep`/`@@:repn`/`@@:before`/`@@:after`（取代 `*** Replace Block` 等）；`EditTool` 实现 `FileTouchingTool`、去掉 `concurrency:"exclusive"` 改批次排序；`finalArgsJson` 处理流式参数改写 | `f45b353eba` |
| **edit 修复** | `edit.autoRepair` 并发保存保护（`repaired.status=repaired/skipped`，`removed/changed/unreadable`）；不将文件正文写入 `model_usage.completion`；>4MB 跳过语法检查 | `fdf126cab9`/`01c1a4de25`/`b0d8da6569` |
| **git:// 协议** | 新增 `git://status`（`?untracked=no/normal/all`、`?path=`）、`git://log[/rev\|a..b]`（`?limit/?path/?grep`）、`git://diff/<a..b>\|<a...b>`、`git://show/<rev>:<path>`；`git://diff`/`git://commit` 加 `?stat=1&path=`，**patch >64KiB 落 `local://<N>.log`**（内联 64KiB / 渲染 64MiB / 输入 256MiB）；未出生 HEAD、浅克隆边界、reftable numstat | `d71e6a819d`/`4fb47c0690`/`3ea3931223`/`0dfeaa21ae`/`d29eb9761b` |
| **read 参数** | read 把外来 `offset/limit/start_line/end_line/from/to/view_range/line_range/range/lines/raw` **翻译为内联 `path` 选择器**；范围读不带行号时只返回选中行；`:raw` 范围越界/换行修正；识别登录/机器人校验页 | `b0c37c2531`/`ef3c1b3bd9`/`a3832643aa`/`1b0f25058e` |
| **read @rev（已撤销）** | 19.5.1 引入 `read(path, rev)`（`d71e6a819d`）；tag 后被 `git://show/<rev>:<path>` **取代并删除 `rev`**（`de03322b35`，未发版） | `de03322b35` |
| **judgment 缓存** | 表结构归一化 + `zstd` 压缩（磁盘≈1/3）；跨模型按问题保留最新 **10000** 条；后台 daemon 维护（`cache-migration/cache-prune/cache-schema/cache-worker*`）；lookup 零锁等待避免 UI 冻结；`idMap()` 保护 `__proto__` 问题 id | `28fb6bbfaa`/`f3ac2c9b29`/`ccf7e1597b`/`73e757ef74` |
| **web** | HTTP 会话首次请求即协商压缩（`BROWSER_ACCEPT_ENCODING`）；Parallel 迁移 GA `/v1/search`（去 beta 头）；Exa 默认 `lite`+highlights；browse 状态 0 不覆盖 reader | `9a47bc6524`/`715caa0be7`/`abfde91eb0` |
| **commit** | `commit()` 支持 `allowEmpty`（空选择提交 HEAD 树）；draft 以 `textChars` 按 32M 字符预算淘汰旧草稿；journal 改用 `parseJsonlLenient` + 共享产物目录名 | `4dbd34fa16`/`446c0c2121` |
| **内部 URL** | history://current 支持 `?detail/?budget/?turns`；proc:// streams 作为目录；conflict:// 同文件写排序/拒绝空解析；local:// 写先于后续调用；git:// 使用 active child checkout；agent:// peers 详情/主 agent 终值修复 | `60ff3bdd69`/`4be1e48a90`/`1a9d8419de`/`eefe1ff73d`/`9dc37f95a0` |
| **并行调用** | 同一消息内独立工具调用并行；`edit` 由「独占」改为按文件批次排序 | `f972b51d69` |
| **typescript-edit-benchmark** | `TempDir.createSync`/`create` 前缀语义调整（去 `@` 前缀） | `314456fdae` 等 |

---

## 2. P0 表（协议 / 正确性 / 安全 / 破坏性）

| 编号 | 上游改动 | 对下游影响 | 下游现状（落点） | 判定 |
|---|---|---|---|---|
| **T-A1** | **bash 移除 `async` 参数**，`&`/job 改为受跟踪作业；删 `bash.autoBackground.*`/`bash.reapBackground`/`eval.autoBackground.*`（`c1bd7059c0`，19.4.10） | worker 升级到 19.5.1 后，schema 不再接受 `async`；模型/旧 prompt 传 `async` 会被拒；下游 `asyncAutoBackground` 逻辑失去语义 | catalog bash 仍含 `async`（`ide-tool-catalog.json:125`）、`name/ready`（`:131/:136`）；`ideNativeTools.ts:725` 读 `bashParams.async`；`asyncAutoBackground.ts` 仍在 | **缺失** |
| **T-A2** | **编辑默认模式改 `sloppy`，新语法 `@@:open/@@:find/@@:rep/@@:repn/@@:before/@@:after`**（`f45b353eba`，19.5.0，破坏性模型协议） | worker 升级后模型必须用新语法；下游若仍按旧 `*** Find/*** Replace` 解析，预览/应用/测试全部失效 | `agent.editMode` 默认仍为 `hashline`（`defaultSettingsCatalogCore.ts:248`）；旧 `***` 语法解析见 `inlineSloppyEditCore.ts`；无 `@@:` 处理（grep 0 命中） | **缺失** |
| **T-A3** | **git:// 协议扩展**（status/log/diff ranges/show + `?stat=1&path=` + >64KiB patch 落 `local://<N>.log`）（`d71e6a819d` 等，19.5.1）；19.5.1 交付形态为 `read(path, rev)`，tag 后改为 `git://show`（`de03322b35`） | 下游无任何 `git://` 内部 URL 处理器：`read git://status/log/diff/show` 全部无法解析；`local://<N>.log` 溢出引用无法回读 | 有 `ide*UrlCore.ts`（history/proc/agent/conflict/local…）但**无 `git`**；`gitContextBlock.ts`/`minimizer/gitDiff.ts`/`gitStatus.ts` 仅为上下文与输出压缩，非 `git://` 协议 | **缺失** |

> 说明：T-A3 属「新增协议面」而非破坏既有下游；因是本次交付核心协议且下游完全缺位、参考项目明文点名，按 P0 登记。

---

## 3. P1 表（高价值 / 性能）

| 编号 | 上游改动 | 下游影响 / 现状 | 判定 |
|---|---|---|---|
| T-B1 | read 将 `offset/limit/start_line/end_line/from/to/view_range/line_range/range/lines/raw` 翻译为内联选择器，仅在畸形/冲突时报错（`b0c37c2531`，19.4.9） | 提升跨 harness 兼容；下游 `ReadFileTool.ts` 用的是字符 `offset/limit`（附件读取），与本 read 语义不同；自有 chat `ideNativeTools.ts` 透传 `read` 但无参数翻译 | **缺失** |
| T-B2 | `edit.autoRepair` 并发保存保护 + 不把文件正文写入 `model_usage`（`fdf126cab9`/`01c1a4de25`，19.4.10） | 防覆盖并发保存、隐私；下游 `magic/magicApplier.ts`、`fuzzyEditCore.ts` 未对齐该保护 | **部分** |
| T-B3 | judgment 缓存归一化+`zstd`压缩、每问题最新 10000、后台迁移、零锁 lookup（`28fb6bbfaa`/`f3ac2c9b29`/`ccf7e1597b`，19.5.0） | 下游 `core/judgment/judgmentCache.ts` 为**内存 TTL FIFO（200 条）**，非 sqlite 持久归一化缓存 | **部分（形态不同）** |
| T-B4 | `commit()` `allowEmpty`（`4dbd34fa16`）；draft `textChars` 32M 预算（`446c0c2121`，19.4.7/19.4.11） | 下游 `commit/selectiveCommitCore.ts` 有「Nothing selected/Nothing to commit」（`:108/:130`），无 `allowEmpty`；`selectiveDraft.ts` 无字符预算淘汰 | **部分** |
| T-B5 | web reader 首次请求即协商压缩（`9a47bc6524`，19.4.9） | 下游若有自研 web reader 需核对 `accept-encoding`；否则重复拉取 | **待核** |
| T-B6 | `history://current` 支持 `?detail/?budget/?turns`（`60ff3bdd69`/`62e9f60f27`/`1dab6e1f59`，19.5.1） | 下游 `ideHistoryUrlCore.ts` 有 `budget_trim` 条目渲染（`:324`），但是会话条目类型非查询参数；未见 `?detail=` 解析 | **部分** |
| T-B7 | proc:// streams 作为目录列出（`4be1e48a90`，19.4.10） | 下游 `ideProcUrlCore.ts` 有 streams 相关（`:53/:95`），需核对目录语义 | **部分** |
| T-B8 | 同消息并行工具调用 + edit 去 `concurrency:"exclusive"` 改批次排序（`f972b51d69`，19.4.2） | 下游若串行执行或假定 edit 独占，行为/性能有差异 | **部分** |
| T-B9 | Windows 下 bash 按 Git Bash 解析路径（`/usr/bin`、`/tmp`、`JAVA_HOME`→`java.exe`）（19.4.3） | Windows 下 Gradle/Maven/env 脚本可用性；下游若复用嵌入 shell 自动继承 | **部分/继承** |

---

## 4. P2 / P3 / N-A

### P2

| 编号 | 上游改动 | 下游 |
|---|---|---|
| T-C1 | bash 输出尾部丢失时附 `[output incomplete …]`（19.4.3） | 下游 worker 内自动继承，UI 若解析文案需兼容 |
| T-C2 | `PYTHONUNBUFFERED` 仅注入被启动的 Python 进程（19.4.10） | worker 内自动 |
| T-C3 | `exec/file-change-privacy.ts` 输出掩码（`sanitizeOutput`，新增 140 行） | 下游自有掩码/密钥路径需对齐 |
| T-C4 | hashline：重复 `[path]` 头写错行 / 「未显示行」拒绝文案带 `:raw` / 畸形 op 头 / 过期锚点提示（19.4.4/19.4.2） | 下游 `hashlineCore.ts`/`hashlineEditWarningsCore.ts` 需核对文案/边界 |
| T-C5 | fuzzy replace-all 空文件/尾部空行挂起修复（19.4.4） | 下游 `fuzzyEditCore.ts` 需核对 |
| T-C6 | Git 检出（worktree add/checkout/reset 等）的文件不计入 write/edit 卡片与 `/commit`（`3b348be726`，19.4.4/19.4.2） | 下游 `commit/changeJournal*`、file-change 追踪需对齐 |
| T-C7 | read `:raw` 范围换行行号/beyond-end 修正（19.4.7） | 下游 read 透传，若自解析需对齐 |
| T-C8 | read 正确识别登录/机器人校验页（19.4.10） | web reader 相关 |
| T-C9 | Cursor native edits 可写 `local://` 等内部 URL 目标（19.4.10） | 下游 cursor 集成路径需核对 |
| T-C10 | conflict:// 同文件多写排序 + 空解析报错（`1a9d8419de`，19.4.8） | 下游 `ideConflictUrlCore.ts`（`:23/:25` 有 order/backing 相关）需核对 |
| T-C11 | agent:// 主 agent/`/tan` 终值不再误报「No final output yet」（19.4.6） | 下游 `ideAgentUrlCore.ts` 需核对 |
| T-C12 | edit >4MB 跳过语法检查（19.4.8） | 下游 worker 内自动 |
| T-C13 | shell-viz/replay 延迟、文件变更预览移出 UI 线程（`9b3ea14b78`/`888c849996`） | 性能；下游自有 shell viz |
| T-C14 | git:// 与 issue/pr/mr 未限定读取使用 active child checkout（`9dc37f95a0`，19.4.10） | 与 T-A3 绑定 |

### P3（记录）

| 编号 | 上游改动 |
|---|---|
| T-D1 | bash `export -f` 兼容 bash 4.2（`BASH_FUNC_f%%` 与 `BASH_FUNC_f()` 双写，19.4.7） |
| T-D2 | 块编辑可锚定 C#/C++/TS/Java 首个文档注释（19.4.3） |
| T-D3 | `glob` 独立 `pattern` 为空/空白时保留搜索路径（19.4.10） |
| T-D4 | typescript-edit-benchmark 临时目录前缀语义调整（去 `@` 前缀，`generate.ts`/`verify.test.ts`） |
| T-D5 | `read rev` 被 `git://show` 取代（`de03322b35`，**tag 后未发版**，无争议，登记备查） |

### N-A（不适用）

| 编号 | 原因 |
|---|---|
| T-E1 | Parallel `web_search` GA 端点（`715caa0be7`）：下游无 parallel provider |
| T-E2 | Exa 默认 `lite`+highlights（`abfde91eb0`）：下游无 exa provider |
| T-E3 | judgment `__proto__` idMap（`46f6569fb0` 等）：下游用 `Map<string,V>`，无原型污染面 |
| T-E4 | snapcompact/chart/devin 帧、Carbon 等（其他轨） |
| T-E5 | 运行时临时目录前缀（`314456fdae`）与工具语义无关 |

---

## 5. 破坏性 / 协议 / 依赖

1. **bash wire schema（破坏性）**：`async` 参数删除；`bash.autoBackground.*`、`bash.reapBackground`、`eval.autoBackground.*` 设置删除。旧调用带 `async` → schema 拒绝。worker 升至 19.5.1 后下游 `bashParams.async`（`ideNativeTools.ts:725`）与 `asyncAutoBackground.ts` 失效。提交 `c1bd7059c0`。
2. **编辑协议（破坏性，模型面）**：默认 `sloppy` 语法换为 `@@:open/@@:find/@@:rep/@@:repn/@@:before/@@:after`；旧 `*** Replace Block`/`*** Find` 不再默认。`EditTool` 由独占并发改为按文件批次排序，新增 `FileTouchingTool`/`effect="write"`。提交 `f45b353eba`。
3. **git:// 协议（新增 + 输出截断语义变更）**：`git://diff`/`git://commit` patch 由「256KiB 内联截断」改为「内联 64KiB，超限落 `local://<N>.log` 并引导 `?path=` 收窄」；新增 `git://status|log|show` 与 ranges。`read rev` 在 v19.5.1 存在、tag 后删除改用 `git://show`。下游无对应协议。
4. **read 参数（增量，向后兼容）**：新增对 `offset/limit/start_line/...` 的翻译；冲突/畸形时以 `ToolError` 拒绝并提示内联选择器写法。`UserContentBlock` 取代 `TextContent|ImageContent` 联合（`internal-urls/types.ts`），并新增 `SchemeWritePolicy.rewrites`、`ResolveContext.activeRepoRoot/linePage/sessionStorage`、`InternalResource.linePage`。
5. **judgment 缓存 schema（破坏性，磁盘）**：旧 `states/oracle/usage` 三表迁移为 `judgment_state/model/question/answer/usage` 五表并 `zstd` 压缩；后台自动迁移。下游无该持久缓存。
6. **commit API（增量）**：`CommitRequest.allowEmpty`；`Draft.textChars` 新增只读字段。
7. **依赖边界**：`git://show`、`status/log` 依赖 `@oh-my-pi/pi-natives/vcs` 新导出（`VcsLogEntry`、`statusPorcelain`、`treeEntryInfo`、`readTreeBlob`、`logCommits`、`VcsTreeNodeKind`、`configGet`、`revListRange`）。下游若仅升级 `pi-coding-agent` 而不升级 `pi-natives` 将编译/运行失败——**worker 与 leaf 包须同版本升级**。

---

## 6. 测试与验收

- **不适用于本轨（只读）**：本次未运行 `pnpm build/test/typecheck`，未实机启动 IDE。
- 下游升级 worker 到 19.5.1 后建议验收：
  1. `pnpm run typecheck` / `pnpm run lint`（catalog/类型同步）。
  2. 重生成 catalog（`dump-tools.ts`）并断言：bash **无** `async`、`timeout` 含 `tools.maxTimeout` 说明、`notify` 保留；编辑描述含 `@@:open/@@:find/@@:rep`。
  3. Jest（项目强制 jest）：bash `&` 作业 `wait`/`proc://` 可见与终止；`[output incomplete]`；edit 新语法预览/应用；`read git://status/log/diff/show` 与 `local://<N>.log` 回读；`commit allowEmpty`。
  4. 实机：`pnpm run start:debug:ide`，经 composer 用已配置 996ai 模型走真实 prompt（不指定工具名）验证 read/edit/bash/commit。
- 参考上游测试落点：`test/internal-urls/git-protocol.test.ts`、`test/read-tool.test.ts`、`test/edit-*.test.ts`、`test/tools/approval-restricted-folders.test.ts`。

---

## 7. 风险与待决

1. **worker 版本落点**：下游 vendored worker = **19.4.0**（`build/ide-tool-poc/package.json`），catalog 含 `async`/`cwd`。目标 19.5.1 跨越 19.4.2→19.5.1 全部破坏性变更，升级须**一次性**同步 catalog、`pi-natives`、prompt 与渲染解析。
2. **编辑语法双写**：下游 `agent.editMode` 默认 `hashline`，而上游默认 `sloppy`。是否跟随上游改默认、或保留 `hashline` 但补齐 `@@:` 解析？待决（影响模型行为与 `/commit` 预览）。
3. **git:// 协议是否引入**：下游当前完全无 `git://`，需决策是新增协议处理器（工作量大、依赖 `pi-natives` vcs 导出）还是仅升级 worker 让 IDE 工具路径继承（自有 chat 路径仍缺）。
4. **bash 后台模型迁移**：`async` 删除后下游 `ideAsyncJobs.ts`/`asyncAutoBackground.ts` 与 `proc://bg_`（若存在）文案需迁移到新 job id + `wait`。
5. **judgment 持久缓存**：下游当前为内存 200 条 TTL；是否引入上游 disk 缓存（收益：跨会话命中、磁盘≈1/3）需评估。
6. **web provider 差异**：Parallel/Exa 变更本轨判定 N/A，但若下游后续接入需跟踪 GA 端点。

---

## 8. 建议摘要

- **P0 优先**：①升级 vendored worker 与 `pi-natives` 到 **19.5.1** 并重生成 catalog（消除 `async`/`cwd` 残留）；②对齐编辑默认为 `sloppy @@:` 语法（或明确保留 hashline 并补齐解析）；③评估/引入 `git://` 协议（status/log/diff/show + `local://<N>.log` 溢出）。
- **P1 跟进**：read 外来范围参数翻译；`edit.autoRepair` 并发保存保护；judgment 缓存归一化（可选）；`commit allowEmpty` 与 draft 字符预算；history↔proc↔conflict↔agent 内部 URL 查询/排序语义对齐。
- **P2/P3 收尾**：hashline 文案/边界、fuzzy replace-all 空文件、Git 检出文件不计卡片、`:raw` 越界、登录页识别、`export -f` bash4.2、文档注释锚定。
- **依赖红线**：`pi-coding-agent` 与 `pi-natives` 必须同版本升级，否则 `vcs` 新导出缺失导致失败。
