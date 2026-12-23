# IDE 编辑器页首次打开卡顿/未响应：性能审计记录

> 日期：2026-12-23
> 代码基线：`01bfa1113`（vite 分支）
> 状态：**静态审计 + 实机采样已完成**；冻结在标准环境未复现，最可信成因是「编辑区空转等待扩展宿主引导」与「首开数据风暴 + CLI 子进程」的组合感知冻结。修复方案见第 5 节，待确认后实施。
> 主诉：IDE editor 页面（layoutMode === 'editor'）第一次打开时，编辑器和资源管理器导致页面卡死未响应。

## 1. 结论摘要

1. **渲染主线程在可测路径上是响应的**：实机采样显示布局切换、reload 首开、目录展开（0 长任务 / 0 帧间隔>150ms）、文件打开（6×52ms 长任务，1.1s 出 Monaco）均未卡死渲染主线程；主进程 ELD p95≈16ms，仅文件打开路径出现一次 **246.7ms** 主进程阻塞。
2. **真正的"卡死感知"来自三层叠加**：
   - **编辑区引导链阻塞**：editor 中心组件懒加载块被 `startExtHostBootstrap()` 门禁——要等 Node 扩展宿主子进程 spawn、官方 `initialize`（同步实例化 Eager 服务图 + Workbench Starting 贡献）、**全部 5 个默认扩展 `whenReady`**、状态栏挂载与主题重放完成后才解析，期间编辑区只有一个**无进度提示的空 div**（`AppMainWorkspace.tsx:121-133/2111-2113/10826-10835`；超时上限 20s）。冷启动 spawn node.exe + 杀毒扫描动辄数秒，用户看到的就是"整页卡死"。
   - **首开数据风暴**：explorer 首开按持久化展开集逐目录重取（4 并发），每次 `bumpVersion` 触发**整树重扁平化**（`useExplorerRows.ts:73-102`）与**git 装饰全量重聚合**（`useExplorerGitDecorations.ts:56-72`，O(rows×depth)）；主进程侧每个目录 spawn `git check-ignore` 子进程（`workspaceFsReadRpc.ts:92-99`，1.5s 超时不缓存），多目录并发时 git.exe 进程风暴挤占磁盘与 CPU；`AppMainWorkspace.tsx`（约 1.17 万行巨石组件）每次树 bump 全页 reconcile 放大。
   - **`/api/skill-manager/list` 每次 1.9~5.1 秒**（实机日志，dev 与打包版一致）：`getSkillManagerList` 每次都**同步 spawn ClawHub CLI 子进程**（`clawhub list`，Node 冷启动 + 60s 超时上限，无缓存无并发去重；`clawhub.ts:283-380`、`SkillManagerService.ts:19-33`）；dev 模式每次 reload 打 3 次；另有同源文件系统技能全量扫描在聊天每轮 prep 重复执行（`ideChatService.ts:6255-6300`，`buildSkillSourceTable` + `loadSkills` + 逐技能 `toAgentPrepSkill` + `loadInstalledSkills` 无缓存）。首开空闲期即触发（`useSettings.ts:1201-1230` idle 调度），与首开风暴、ext-host 引导争抢磁盘/CPU。
3. 主进程 CPU profile（112 秒窗口）91 秒空闲，热点为模块加载 stat/GC/插件管理——**主进程无单点长阻塞**，排除"主进程同步重活卡死窗口"假设（PERF-TOOL-09 工作区索引同步序列化仅在 quickOpen/聊天触发，首开路径未命中）。

## 2. 实机采样记录（dev 实例，vite 分支，glm-5.3-flash 环境隔离）

| 场景 | 渲染长任务 | rAF gap>150ms | 主进程 ELD | 结果 |
|---|---|---|---|---|
| 布局切换 agent→editor | 0（探针被 reload 销毁前无数据） | 0 | —（主 CPU profile 91s/112s 空闲） | editor 空态 ~2s 挂载，`.monaco-editor` 不出现（无文件打开，预期行为） |
| reload 首开（探针跨 reload 存活 150s） | **0** | **0** | —（ELD 采样失败，count=0 不可信） | center 2085ms 挂载；explorer 树正常渲染 |
| 单击打开 zlib-ng2.dll | **6 个长任务，全部 ~52ms**（同时间戳重复上报） | 0 | count=67 / max **246.7ms** / p95 22.5 / p99 68.2 | Monaco 1093ms 就绪 |
| 展开《尘白禁区》Mod整合（232 行） | 0 | 0 | count=387 / max 75.1ms / p95 16.4 | 6.1s 展开稳定 |
| 打包版冷启动 85 秒 OS 级 `Responding` 轮询 | — | — | — | **始终响应**（未复现 OS 级未响应） |

采样日志中跨实例一致出现的慢请求：`POST /api/skill-manager/list 200 1871~5117 ms - 17557`（每个实例都命中，打包版 5117ms）。

## 3. 静态审计排序（渲染层编辑器引导 + explorer 首渲染）

| # | 层 | 嫌疑 | 证据 | 置信 |
|---|---|---|---|---|
| E1 | 渲染 | editor 中心懒块被 `startExtHostBootstrap` 门禁：Node 宿主 install→diagnostics→workspace projection→proposed-API→官方 initialize→file-provider→user-config→**5 扩展 whenReady**→状态栏+主题重放；期间空 div 无进度提示，超时上限 20s | `AppMainWorkspace.tsx:121-133,2111-2113,10826-10835`；`extHostEntry.ts:394-691`（612-618 为 whenReady Promise.all） | 高 |
| E2 | 渲染 | 官方 `initialize` 在渲染主线程同步实例化 Eager 服务（TreeSitter/TextMate/extension/accessibility）+ Workbench Starting 贡献；`monacoSetup.ts:6` 静态注册 81 种 Monarch 语言 | `monaco-vscode-api/services.js:571-589`、`standaloneServices.js:1124-1128` | 高 |
| X1 | 渲染 | explorer 首开恢复风暴：逐持久化目录重取（4 并发），每目录 `bumpVersion` → 整树 `flattenRows` 重算 + 全树重渲染 | `useTreeStateRestore.ts:20,117-151`；`useExplorerDirLoader.ts:181`；`useExplorerRows.ts:73-102` | 高 |
| X2 | 渲染 | git 装饰按 `visibleRows` memo（每次 bump 新数组）全量重聚合，O(rows×depth) 随风暴重复 | `useExplorerGitDecorations.ts:56-72` | 高 |
| X3 | 主进程 | `fs:listDir` 每目录 spawn `git check-ignore`（1.5s 超时、超时不缓存、2s TTL），首开多目录并发 = git.exe 进程风暴 | `workspaceFsReadRpc.ts:92-99`、`explorerIgnored.ts:63-70` | 高（Windows） |
| X4 | 渲染 | `AppMainWorkspace.tsx` 约 1.17 万行巨石：每次树 bump 与首个 git-status 落地全页 reconcile | `useGitIntegration.ts:325-353`；`ExplorerTree.tsx:87-111` | 中高 |
| S1 | 主进程 | `/api/skill-manager/list` 每调用 spawn ClawHub CLI（1.9~5.1s 实测），无缓存无去重；dev 每次 reload 3 次；同源技能全量扫描在聊天每轮 prep 重复 | `clawhub.ts:283-380`（runCommand spawn）、`SkillManagerService.ts:19-33`、`ideChatService.ts:6255-6300` | 高（实测） |
| S2 | 渲染 | 扩展注册风暴：`startExtHostSession` 对每个已装扩展 `deltaExtensions`，语法/语言配置逐个加载（循环有让步但装机多时仍淹没主线程） | `ExtWorkbenchDock.tsx:21-32`；`extHostEntry.ts:863-901` | 中 |
| X5 | 主进程 | fsEpoch watcher 早期事件在首开注册后立即触发**全目录重取风暴**（叠加 X1/X3） | `useExplorerRootsSync.ts:147-184`；`AppMainWorkspace.tsx:6694-6711` | 中 |
| E3 | 渲染 | 首个 `monaco.editor.create`：编辑器 DI 图 + editor/TextMate worker spawn + tokenize + 主题（实测仅 6×52ms，贡献有限） | `EditorPane.tsx:813-836`；`monacoEnvironment.ts:54-72` | 中 |
| E4 | 渲染 | 引导链内 `mountExtensionStatusBar`+`replayEditorTheme` 额外 DOM/主题重放 | `extHostEntry.ts:620-634` | 中 |
| X6 | 渲染 | 多根 workspace 串行首绘（per-root await） | `useExplorerRootsSync.ts:121-134` | 低 |

**已缓解（不计入嫌疑）**：目录 500 条截断协议、树虚拟化（react-virtual）、行级 memo、同目录 in-flight 合流 + 4 并发刷新上限、git status 快照 diff 门 + startTransition、watcher 树刷新 startTransition、walkWorkspace 异步 BFS、索引持久化队列化、mtime 仅 modified 排序、Collator 缓存、check-ignore 待定去重、entry 引导分步预算 + 降级、monaco 延迟访问器（`monacoRuntime.ts`）、首开单读（`fd16eecca`）。

## 4. 与历史记录的关系

- **无既有记录**：docs 与 git 历史均无「editor 布局首开（编辑器+资源管理器）卡死」的确切案例；最接近的前置修复为 `1165b5a44`（monaco 延迟访问器，解耦壳体首绘）与 `3afbf09fd`（explorer 首屏 markers 洪流 + 120ms 防抖 + startTransition）。本次现象是**已知组件的新组合**（ext-host 引导门禁 + 首开风暴 + skill CLI 子进程），非已知回归。
- 文档矛盾：`docs/omp1期/58-第九期…清单.md` 称 P0-08/09、P1-08「不表示已实现」，但 `520e74c1c`/`08665fa4d` 已实现其实质（枚举单源化、watcher 子树失效、索引快照持久化）——文档滞后；同步序列化/解析路径（PERF-TOOL-09）确实仍未修。
- 修正：此前 CPU profile 中的 `lspRpcCore` 为打包 chunk 名；源码真身是 `workspaceContextCore.ts:37/696`（`buildPathPrefixTrie`/`buildWorkspaceTreeSummary`）与 `agentMessagePrepCore.ts:122`（`collectDirContextEntries`）——属聊天上下文装配路径（首条消息发送时触发），非 LSP RPC，非 explorer 首开路径。

## 5. 修复方案（待确认后实施）

按「感知冻结」三层各打一枪，全部有界、可回退：

1. **编辑区引导不再整块等 ext-host（治 E1/E2 感知）**：editor 中心组件解析不再 await `startExtHostBootstrap()` 全链；先挂**骨架屏 + 阶段进度文案**（"正在启动扩展宿主…/正在加载语言服务…"，读 `extHostBoot` 阶段状态），Monaco create 与 ext-host `initialize` 并行竞速——`editorInfrastructureReady` 收缩为「monaco 运行时可用」而非「全服务图就绪」；5 个默认扩展 `whenReady` 移出关键链（后台完成后增量激活语言服务）。预期编辑区首绘从数秒~20s 降到 1~2s。
2. **首开风暴削峰（治 X1/X2/X4/X5）**：恢复期所有目录加载**合批**——恢复期间收集待取目录集，统一一次批量 listDir（或按 root 合并），完成后一次性 bump；`flattenRows` 与 git 装饰聚合在恢复窗口内**去抖**（如 120ms，复用 `3afbf09fd` 模式）；首开 15s 内 watcher fsEpoch 事件延迟合并；`AppMainWorkspace` 的 ExplorerTree props 引用稳定化（memo 边界）。
3. **skill-manager/list 缓存 + CLI 摘除（治 S1）**：`getSkillManagerList` 增加进程级缓存（mtime 指纹失效，同 OpenClaw config-delivery 缓存模式）；`ClawHub listInstalled` 改读 lock 文件（`lock.json` 已是数据源）替代每次 spawn CLI；并发去重（in-flight 合流）；聊天每轮 prep 的 `buildSkillSourceTable`+`loadSkills` 增加进程级 TTL 缓存（写入失效）。预期 boot 期该路径从 1.9~5.1s×3 降到 <50ms。
4. **验证**：每项配 Jest；重跑本审计第 2 节同组采样（reload 首开、文件打开、目录展开、skill-manager/list 耗时）确认下降；打包版 OS 级 Responding 轮询 + 渲染 longtask 探针复测。

## 6. 待用户确认的问题

1. 卡死发生的具体环境：打包版还是 dev？本机 dev 复现路径（vite 分支）未能复现 OS 级未响应——若卡死发生在另一 worktree（如 `yuna-test\yuan-platform-local-llm` 的 3120 实例）或打包版，请指明确切实例与操作序列。
2. 卡死时页面表现：整窗白屏/无鼠标响应（OS 级未响应），还是编辑区空白转圈但侧栏可点（引导链等待）？这决定 E1 与 X1-X4 的修复优先级。
3. 修复范围确认：第 5 节 1-3 是否全部实施，还是先做 1+3（最高收益、最小回归面）？
