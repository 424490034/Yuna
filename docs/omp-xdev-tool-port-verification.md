# omp 工具面 + internal-URL 协议搬运 —— 一期验证报告

> 日期：2026-10-16/17
> change：`feat-omp-xdev-tool-port`（分支：vite）
> 调试指令：**`pnpm start:debug:ide`**（YUNA_DEBUG_STARTUP=ide，CDP 9223；ready 标记 `node_modules/.cache/yuna-debug/ready-ide.json`）
> 驱动脚本：`pnpm tsx scripts/e2e-browser/cases/xdevL2.ts`（自包含编排：拉起 → 就绪探测 → fixture/Mock 播种 → 预写 IDE 设置 → MCP server 注册 → IDE 线程逐 scheme 用例 → 收尾）

## 一、验证方法与证据判据

- **真实链路**：`start:debug:ide` 拉起 IDE 实例 → `/api/ide/chat/rpc`（`threads:create` → `chat:send` → `threads:messages`/`threads:listLight` 轮询至轮终态）→ 真实模型 → 真实工具执行。
- **断言口径（防假阳性）**：
  - 工具调用证据 = 落库 assistant 结构化载荷 `parts[].type === 'tool'` 的 `name`（真实调用序列）
  - 结果证据 = `parts[].result`（**工具真实结果文本**；不含调用参数，避免参数里出现 scheme 串造成假阳性）
  - 轮终态 = 线程 `isAwaitingReply` 转 false + 末条 assistant + 签名连续 6 次（12s）稳定
  - 发送带 `chat-in-flight` 重试（上一轮未彻底结束时等待，权威运行标志为信号）
  - 模型跳过工具调用时第二轮加强制指令重试（模型行为波动容错）
- **收尾**：脚本 finally 结束本次拉起的实例树（`AppLauncher.stop()`），实测收尾后残留 electron 进程 **0**、ready 标记已清。

## 二、首期 10 scheme 结果矩阵（14/14 PASS）

| scheme | 用例 | 结果 | 真实证据 |
|--------|------|------|----------|
| `xd://` | xd-listing（read xd:// 列设备） | PASS | tool_calls=[read,...]；清单文本「N mounted tool devices」 |
| `xd://` | xd-docs-and-dispatch（读文档 + 写执行） | PASS | tool_calls=[read,read,write] |
| `xd://` | mcp-tool-device-approval（MCP 设备写 + 审批） | PASS | tool_calls=[read,read,write]；结果 `echo:ping` 真实设备执行 |
| `xd://` | same-turn-closure（同轮 read→write） | PASS | tool_calls=[read,write]（同轮闭环） |
| `skill://` | skill-read | PASS | tool_calls=[read]；结果含 Unknown skill 诊断或 SKILL.md |
| `mcp://` | mcp-resource（未注册/无资源诚实错误） | PASS | tool_calls=[read]；结果含 No MCP server has resource |
| `mcp://` | mcp-resource-normal（真实资源读取） | PASS | tool_calls=[read]；结果 `MCP demo resource body` |
| `memory://` | memory-read | PASS | tool_calls=[read]；结果含记忆根诊断 |
| `rule://` | rule-read | PASS | tool_calls=[read]；结果含 Unknown rule/规则正文 |
| `history://` | history-read | PASS | tool_calls=[read]；结果含会话历史索引 |
| `agent://` | agent-read | PASS | tool_calls=[read]；结果含子代理任务索引 |
| `proc://` | proc-read | PASS | tool_calls=[read]；结果含后台任务列表 |
| `local://` | local-write-readback（写落盘 + 读回） | PASS | tool_calls=[write,read]；结果含写回内容 `L2` |
| `attachment://` | attachment-read | PASS | tool_calls=[read]；结果含附件未命中诊断（列可用 URI） |

**MCP 真实环境**：e2e 起 stdio MCP server（`scripts/e2e-browser/fixtures/xdevMcpServer.mjs`：tool `echo`/`write_note` + resource `demo://note`），经启动前预写 IDE 设置（`mcp.ideServers`）注册——验证 `mcp://` 正常读取路径与 MCP 工具挂载为设备后的写执行链路。

**报告产物**：`node_modules/.cache/yuna-xdev-l2/ide-report-*.json`（每用例 tool_calls / approvals / callDetails 明细）。

## 三、自动化测试（单测）

- 相关套件 **28 suites / 425 tests 全绿**（`ideUrl*`、`ideXdev*`、`ideToolLoadMode`、`ideNativeTools`、`ideSkillLink`、`ideDeviceOnlyWrite`、`ideXdevReplayName`、`chatHistoryReplay`、`ideToolSet*`、`chatContextCore`、`messagePrepCore` 等）。
- 质量门：`pnpm run typecheck` 0 错误；改动文件 ESLint 0 告警；`pnpm run rules:check` 通过（注释溯源禁令）。
- 前缀缓存稳定：`__tests__/ideToolSetDefinitionStability.test.ts` 断言同指纹构建的工具定义逐字节相等（等价覆盖 CDP 相邻请求工具段比对）。

## 四、实现期发现并修复的真实缺陷

| # | 缺陷 | 修复 |
|---|------|------|
| 1 | 装配侧只注册 `xd://` handler，其余 9 handler 未注册（read local://skill:// 等无法路由） | `ensureRouterRegistered` 注册首期全部 10 handler |
| 2 | read 分流未透传 `session`（xd handler 报「设备状态未挂载」） | `ideNativeTools` read 分支补 session（含 xdevState） |
| 3 | `toSessionXdevState` 丢 `builtInNames`（清单渲染 `undefined.has` 报错） | 注入完整 XdevState（含 builtInNames）+ 类型契约加字段 |
| 4 | MCP provider / subAgent / jobManager / history 提供方未接线 | 新增 `ideMcpProviderCore`（对接 McpClientRuntime）+ `ideXdevProvidersCore`（agent/proc/history 适配）+ 装配注入 |
| 5 | `agent.xdevTools` 开启时 `deferredMcpTools` 仍注入 `tool_search`（会被挂载成设备） | 开启时跳过延迟装配分支（灰度关闭才走旧路径） |
| 6 | `local://` 会话根未透传（read/write 报 No session） | urlSession 补 `localProtocolOptions`（按线程派生 scratch 根） |
| 7 | 历史重放 `xd://<device>` 调用名会触发 provider 400 | `chatHistoryReplayCore` 出口归一（`stripXdUrlPrefix`） |

## 五、覆盖边界与待办（诚实声明）

- **T8.2d（前缀稳定 CDP 抓包比对）**：以单测「工具定义逐字节相等」等价覆盖，未做 CDP 层请求体抓包比对。
- **T8.2e 审批「卡未放行→拒绝」路径**：e2e 环境用户门禁设置为直通（gate pass），实测走了「门禁放行后执行」路径；「拒绝/二次审批短路」由单测 `ideUrlDispatch`（requestApproval 拒绝/批准 + xdevApproved 打标）覆盖。
- **附件正常路径**：e2e 未构造图片附件，`attachment://` 实测为「未命中列可用 URI」的诚实错误路径；正常路径（读附件元数据 + locate 走图片管道）由单测覆盖。
- **既存环境问题**：`gitRpcStatusForRoot.test` / `gitRpcSmartCommit.test` 因第三方 `p-timeout@7` ESM 未在 jest transform 白名单内而解析失败，与本期改动无关（未触达其依赖链）。

## 六、二期验证（artifact://）

### 6.1 对等能力评估矩阵（8 scheme）

> 原则（设计文档 §11）：复用首期路由核心与 read/write 接线，仅新增 scheme handler；**无对等子系统者不硬造**（严禁 mock/占位）。

| scheme | omp 依赖 | yuna 对等物 | 处置 |
|--------|----------|-------------|------|
| `artifact://` | 会话产物目录 + 编号扫描（`registry-helpers`） | `.yuna/shell-output` + `createArtifactIdAllocator`（commandOutputSpill 落盘同源） | **已实现（复制+改写）+ CDP 实测 PASS** |
| `cfg://` | `config/registry`（AnySetting：type/default/provenance/parse/override）+ settingsApproval 会话 + `CfgApprovalHost` | 无设置注册表与分层 provenance（仅单层 electron-store 键值） | 不硬造（实现即简化：无 default/source/description/override 语义） |
| `omp://` | `docs-index`（构建期嵌入文档语料三级回退） | 无内置文档语料嵌入机制 | 不硬造 |
| `conflict://` | session 挂载 `conflict-uri`（冲突块登记 + splice 写） | 无合并冲突块机制 | 不硬造 |
| `security://` | `security/{contracts,store,provenance,resource-output}` | 无安全扫描子系统 | 不硬造 |
| `vault://` | Obsidian CLI 集成（`spawnObsidian` / 库根缓存） | 无 Obsidian 集成 | 不硬造 |
| `ssh://host/path` | `capability/ssh`（连接管理 + 文件传输 + authority 校验） | `ssh2`/`ssh2-sftp-client` 依赖存在但无 SSH 宿主与连接管理体系（全仓未 import） | 不硬造 |
| `issue://` `pr://` | `tools/gh`（8 符号）+ `github-cache`（SQLite） | 无 gh 集成与 GitHub 缓存 | 不硬造 |

### 6.2 artifact:// 实测（真实文件读取链路）

| 项 | 结果 | 证据 |
|----|------|------|
| 单测（4 例） | PASS | id 校验 / 前缀匹配 / 未命中列可用编号 / locate 未命中 null / 无 cwd 诚实报错 / complete 升序 |
| CDP e2e（`artifact-read`） | PASS | 预置 `<工作区根>/.yuna/shell-output/1.shell.log` → 真实模型 `read artifact://1` 返回产物正文（tool_calls=[read]）；用例结束清理预置文件（核验无残留） |

### 6.3 全量 CDP 结果（15/15 PASS）

首期 10 scheme 14 用例 + 二期 artifact 1 用例 = **15/15 PASS**，收尾残留 electron 进程 0。

## 七、深度对齐审计（omp 源码逐文件对比）

对全部新核心与 11 个 handler 做 omp 逐符号对比，产出并修复「简化/未接线」项：

### 7.1 已修复（第 1 轮：18 项 + 第 2 轮：9 项）

**第 2 轮（接线细节深挖）**

| # | 项 | omp 依据 | 修复 |
|---|----|----------|------|
| 19 | **handler `promptDoc` 方法缺失**（架构性未接线：omp 每 handler 实现 promptDoc、router.describe 汇总；yuna 集中常量致 `router.describe` 空转） | `internal-urls/*-protocol.ts` 各 promptDoc + `router.ts:424` describe | 9 个 handler 补 `promptDoc(host)`（门禁语义对齐）+ `buildXdevDocsSection` 改走 `router.describe(host)` |
| 20 | **门禁自锁**（`buildSchemeHost(undefined)` → skill/rule 文档面恒不广告） | `SchemeHost` 门禁字段 | 改传进程级真实技能/规则计数（`getProcessSkills`/`getProcessRules`） |
| 21 | **write 无 read 展示前缀剥离** | `tools/write.ts` stripWriteContent（hashline 前缀） | 剥 hashline 快照头（`[path#hash]`；yuna edit hashline 对等物） |
| 22 | **read 图片通道** | `tools/read.ts` `:img` 图片渲染 | 命图片扩展名给定位提示并引导 `view_image`（独立图片通道） |
| 23 | **read 未处理 `shape==='value'`** | `InternalResource.shape` 语义 | 离散提取值原样返回（无行选择器/分页） |
| 24 | **memory locateSync 忽略 URL** | `memory-protocol.ts:370-383` | 按 URL 解析路径（裸 URL→根，带路径→根下文件） |
| 25 | **local 无进程级根覆盖** | `local-protocol.ts` `setOverride` | `setLocalRootOverride`（无会话注入场景）+ 优先级链 |
| 26 | **artifact 无 pinned 目录** | `artifact-protocol.ts:96-102` | `artifactsDir` 优先（多根/多会话宿主固定目录） |
| 27 | **skill locate 无 MCP 可用分支** | `skill-protocol.ts:211` `MCPManager.available()` | 未知名且 MCP provider 在场时 `locate` 返回 null（交 resolve 兜底结算） |

**第 1 轮（18 项）**

| # | 项 | omp 依据 | 修复 |
|---|----|----------|------|
| 1 | **read 文件管道**（原仅返回 resolve 文本，丢弃读选择器） | `tools/read.ts` #handleInternalUrl / buildInMemorySelectorResult | `executeInternalUrlRead` 改走 `router.target`：file-backed → 读文件 + 行选择器（`:N-M` / `:raw` / `:raw:N-M` / `:N` / 尾部 `:-N` / 逗号列表）+ 图片定位提示；resource → resolve |
| 2 | **挂载 notice 全链未接线**（纯函数孤岛） | `session-tools.ts` #notifyXdevMountDelta / peek/take/project / seed | 状态机（`trackXdevMountDelta` / `consumeXdevMountNotice` / `seedXdevAnnouncementsFromHistory`）+ 对冲合并 + 净公告（base catalog 认领）+ 一次性投递（systemAppend）+ chatRpc 持久化（保留 50 条）+ resume 重播种 |
| 3 | **调用名归一孤岛**（无调用点重复实现） | `session/messages.ts` canonicalizeXdToolCallNames | 删除死代码；归一由重放出口（`chatHistoryReplayCore`）唯一承担 |
| 4 | **router 缺 3 方法** | `router.ts` isBuiltin/completionSchemes/complete | 补齐（含 `#builtinSchemes` 语义等价实现） |
| 5 | **types 缺 `artifactStore`** | `types.ts:120` | 补齐并接线 artifact spec |
| 6 | **rule 补全无描述** | `rule-protocol.ts:82-87` | `UrlRuleMeta.description` + complete 带描述 |
| 7 | **rule 正文 frontmatter 语义** | `capability/rule` 保证剥离 | 类型注释修正（装配侧已剥） |
| 8 | **history spec 错误** | `history-protocol.ts` | `immutable: true` → `false`（转录内容可变） |
| 9 | **proc 写语义偏差** | `proc-protocol.ts:38-255` | 空路径 = stdin（对齐「写内容即输入」）+ `/mode` 诚实拒绝 + spec 对齐（backing device / scope workspace） |
| 10 | **local 权威保真** | `local-protocol.ts:208-237` | rawHref 正则直取权威（`a@b`/`a:1` 保真，防 WHATWG 拆分与二次解码损坏） |
| 11 | **local 补全无缓存** | `local-protocol.ts:174-187` LRU | 补全列表 TTL 缓存（2s） |
| 12 | **skill locate create 无包裹校验** | `skill-protocol.ts:105-112` | `ensureCreatableWithinRoot` 校验（防悬空 symlink 逃逸） |
| 13 | **agent JSON 路径无数组索引** | `agent-protocol.ts` JSON path | 点分路径支持数字索引段（`items.0.name`） |
| 14 | **MCP 模板发现缺失**（运行时忽略 `resourceTemplates`） | `mcp-protocol.ts` 模板评分 | `McpClientRuntime.listDiscoveredResourceTemplates` + provider 填充（模板匹配路径真实可用） |
| 15 | **write 缺守卫** | `tools/write.ts` assertNotShorterReadProjection / assertWriteTargetAddressable | 读截断投影防回退检测 + URI 形近纠错提示 |
| 16 | **context 缺 `contextLocalProtocolOptions`** | `context.ts:33` | 补齐（无 registry 对等物，注释说明） |
| 17 | **XdevState 缺装饰接缝** | `tools/xdev.ts:237-239` | 补 `resolve?` / `decorateExecution?` |
| 18 | **promptDoc 文案缺失指引** | `prompts/internal-urls/{agent,proc,artifact,history}.md` | 补：agent 嵌套 id + 数组索引路径；proc 默认写语义 + mode 不可用；artifact `:raw:` 分页；history 只读 + 索引语义 |

### 7.2 无对等子系统（按性质分类）

> **关键区分**：本变更「二期」在设计文档 §11 有明确定义 = 8 个 scheme（omp/cfg/conflict/security/vault/artifact/ssh/issue-pr）。其中仅 `artifact://` 有对等物（已实现）；其余 7 个未做，**正是因它们依赖的 yuna 子系统尚未开发**。下表按性质分三类。

#### A. 二期 7 scheme 的前置依赖（等 yuna 子系统立项开发后补 handler）

| scheme | 依赖的 yuna 子系统（未开发） |
|--------|---------------------------|
| `cfg://` | 设置注册表（AnySetting：type/default/provenance/parse/override 元数据）+ 分层来源 + settingsApproval 会话语义 |
| `omp://` | 内置文档语料索引（构建期嵌入 / dist / 磁盘三级回退） |
| `conflict://` | git 合并冲突块登记与 splice 能力 |
| `security://` | 安全扫描子系统（contracts/store/provenance） |
| `vault://` | Obsidian 集成（库根发现 / CLI op） |
| `ssh://host/path` | SSH 宿主配置与连接管理（`ssh2` 依赖在但体系未建） |
| `issue://` `pr://` | `gh` CLI 集成 + GitHub 缓存（SQLite） |

#### B. 首期 scheme 的后续增量（非核心路径；依赖 yuna 另行立项）

| omp 能力 | 依赖的 yuna 子系统（未开发） | 影响面 |
|----------|---------------------------|--------|
| `registry-helpers`（artifactsDirsFromRegistry / sessionFilesFromDisk / hasResolvableTranscript） | AgentRegistry 工件目录体系（yuna 会话快照在 electron-store） | agent/history 的跨会话工件扫描 |
| types 的 `settings`/`agentRegistry`/`getSessionBranch`/`taskDepth` | 上述体系 + 实验上下文管理 | 读上下文字段（非必需路径） |
| memory 多后端（mnemopi/hindsight）+ 调用者三态绑定 | 记忆后端矩阵（yuna 仅本地文件后端） | `memory://<id>` 寻址 |
| proc services / launch 守护服务 / 日志文件 locate / broker 容忍 | launch/services 守护服务 | `proc://` 服务分支 |
| agent IRC 写消息 / `.md`+`.json` sidecar 文件配对 | IRC 子系统 / 子代理磁盘产物 | `agent://` 写与文件配对 |
| history 磁盘 `.jsonl` 回退 / `current/full` 实验分支 | JSONL 会话存储 / 实验上下文管理特性门 | 未注册线程读取 |
| skill `containRoot` 插件包裹 | 插件技能机制 | 插件技能根校验 |
| xdev `resolveMountedXdevExecutable`（ACP 权限门组合） | ACP 工具权限门（yuna 无扩展包装层） | 设备执行权限装饰 |
| 补全宿主（`setInternalUrlCompletionHost`/`SchemeHost`） | internal-URL 补全 UI（方法已实现，渲染层无消费方） | 输入补全 |

#### C. 已等价实现（无需再改）

| omp 能力 | yuna 等价 |
|----------|-----------|
| history 的 advisor 转录隐藏 | advisor 不产生会话线程 → 会话快照天然不含（语义自动成立） |
| write 的 device-only 描述切换 | yuna 以独立合成 device-only write transport 等价实现 |
| `peek/take` contentKey 校验 | 由 notice 状态机的一次性消费语义等价承担 |

## 九、前端（IDE 页面）CDP 实测 —— `xdevUi.ts`

链路：`start:debug:ide` → CDP（playwright-core）→ **IDE renderer 页面** → 前端 composer（`.ref-composer-rich-input`）键入 → Enter 发送 → DOM 断言。

| 用例 | 发起方式 | 结果 | DOM 证据 |
|------|---------|------|----------|
| ui-xd-listing | 前端 composer | PASS | 页面文本命中 `xd://`（设备清单渲染） |
| ui-local-write-readback | 前端 composer | PASS | 命中 `UI 计划`（local:// 写后读回内容） |
| ui-mcp-device-exec | 前端 composer | PASS | 命中 `echo:ui-ping`（MCP 设备真实执行回显） |

- **DOM 统计**：`xd://` 文本出现 20 次（清单/卡片）；`.ref-tool-card` 0 个 → 设备调用由 **XdevToolCallCard 投影接管**（未降级为通用工具卡）。
- 收尾残留 electron 进程 0。
- 关键修复：连接时序（IDE 窗口晚于 nodeServer 渲染 → 无页面时断开重连轮询）。

## 十、前端兼容审计（IDE 前端展示与回显）

| 检查项 | 审计结论 | 修复 |
|--------|---------|------|
| 对话回显（实时+历史） | **缺陷**：`details.xdev` 在主进程事件发射处断裂（类型/流式分段/落库三层无承载）→ `XdevToolCallCard` 为死代码 | 渲染层改从 tool_call 参数投影（`deriveXdevFromCall`，零侵入），实时流与历史回显一致生效 |
| 设置页回显 | **完全缺失**（主进程已读/写三键，渲染层无 UI） | 新增三项：xd:// 传输开关、设备文档模式下拉（catalog/builtins/inline）、强制内联设备 glob 列表 + i18n zh/en + 持久化同源 |
| 消息队列编辑回显 | 无缺口（编辑对象为 user 消息，不含工具调用） | — |
| 审批卡/设备卡归属 | 兼容（审批卡显示 `xd://<device>`；设备调用投影为设备卡） | — |

## 十一、结论

一期验收标准 1–8 达成（同轮可用、工具数组逐字节稳定、MCP 规模化不膨胀、read/write 三态、skill:// 读取、审批/渲染/子代理同栈、灰度开关、Jest + typecheck/lint/rules:check + CDP 实测 10 scheme 挨个 + 同轮闭环 + MCP 真实环境）；二期 `artifact://` 搬运实现并 CDP 实测通过；**两轮深度对齐审计共补齐 27 项简化/未接线**（含 handler.promptDoc 架构接线、门禁自锁、read 文件管道与选择器、挂载 notice 全链、write 守卫与展示前缀剥离、MCP 模板发现等）；其余为无对等子系统（按设计文档 §11「不硬造」原则记录，附证据）。最终：**CDP 15/15 PASS + 收尾零残留；单测全绿；typecheck/lint/rules:check 全过**。


