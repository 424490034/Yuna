# 第九期第五轮八路探索：IDE 运行效率与时效

> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 时间：2026-11-23。
> 方式：8 路只读并行；不做修改、不启动应用、不跑压测。
> 口径：`file:line` 为静态定位；毫秒/倍数除标注“实测”外均为估算，必须由基准校准。
> 相关基线：[ide-kernel-latency-cache.md](./ide-kernel-latency-cache.md)、[omp-baseline-after-x4.json](./omp-baseline-after-x4.json)、[omp-c8-cache-compaction.json](./omp-c8-cache-compaction.json)。

---

## 1. 启动与冷启动

### 1.1 关键阶段

| 阶段 | 关键位置 | 阻塞点 |
|---|---|---|
| 模块求值 | `src/main/main.ts:16,51,206,252` | 静态导入即加载整张路由图；启动同步读配置 |
| main ready | `main.ts:411-458` | ready 内串行做 WebView/LSP/Edge/ACP/GPT-SoVITS/中继后 `createWindow` |
| 窗口创建 | `main.ts:624-657` | `show:false` |
| 页面加载 | `main.ts:772-786` | `migrateLegacyThreadsOnBoot` 同步 fs 在 `loadURL` 前 |
| nodeServer | `main.ts:816-817` → `nodeServer/index.ts:236,250,296,317-323` | 路由全量装配→socket→listen→内置 MCP 连接全部 await |
| 窗口可见 | `main.ts:668-739` | `ready-to-show` 内先 await 快速启动/MCP 链接处理再 `show()` |
| renderer mount | `ideEntry.tsx:128,150,159,166` | 先 await 偏好水合（依赖 backend ready）再 NLS/App |
| 首屏 | `desktopShellInit.ts:116,230,236` | 4 个 IPC 串行批次后隐藏 splash |
| backend ready | `main.ts:835-895` | reconcile/knowledge/goal/job/binary 串行后发 ready |
| worker/daemon | `main.ts:356-368`、`toolExec.ts`、`lspCapability.ts:131` | daemon 立即拉起；tool worker 懒建 |

### 1.2 热点

- 同步 IO：`settingsRpc.ts:164,203`、`preload.ts:105`、`startup.ts:14`、`binaryUnpacker.ts:213,222`、`legacyThreadMigration.ts:30-52`。
- 全量扫描/写放大：`trayLnk.ts:18-60`、`KnowledgeStartupRecovery.ts:40-70`、`main.ts:835`。
- 重复初始化：`startup.ts:32` 与 `main.ts:721`；`runYunaProviderMigrationOnce` 多处触发；SystemProxy 启动/退出重复动态导入。
- 串行 await：`main.ts:789-891`、`startup.ts:24-99`。
- 过早启动：daemon、LSP、ACP、技能/Gateway、托盘扫描、Aria2、GPT-SoVITS。
- 路由全量常驻：`router/index.ts` 一次性展开约 50 路由与依赖树。

### 1.3 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | backendReady 与后台 recovery 拆分，Express 起来即 ready | 首屏/水合少等数百 ms~秒级 | 中 |
| P0 | `ideEntry` 偏好水合背景化 | 首帧与 backend 解耦 | 低-中 |
| P0 | `ready-to-show` 先 show 再处理 argv/队列；迁移后置 | 窗口可见提前 | 低 |
| P1 | daemon/Gateway/LSP/托盘扫描改空闲/首次使用 | 冷启动 IO/子进程下降 | 低-中 |
| P1 | 路由按组懒注册 | 模块求值/内存下降 | 中-高 |
| P1 | 配置单例化+异步读 | 多窗口线性成本消除 | 低 |
| P2 | 内置 MCP 连接后置、recovery 批量更新、NLS 并行/后置 | 数十~百 ms | 低-中 |

### 1.4 启动预算（待校准）

- window-visible ≤2.0s；IDE first-paint ≤2.5s；first-input ≤2.5s。
- daemon-ready ≤2.0s；worker-ready ≤1.5s（首次触发）。
- 本地组装 first-token ≤1.0s；provider TTFT 单列。
- 现有基线缺冷启动、window-visible、first-paint、first-input 与主进程启动落盘。

---

## 2. 每轮对话延迟与重复工作

### 2.1 每轮串行步骤

| 步骤 | 位置 | 重复性 |
|---|---|---|
| 读快照/构造 historyItems | `chatRpc.ts:6338,6440-6481` | 每轮新建对象，消息 memo 全失效 |
| 用户消息落库 | `chatRpc.ts:9041-9053` → `writeSnapshot` `2039-2053` | 整快照同步写盘 |
| prep 并行层：技能/规则/git/子代理/命令/设置 | `ideChatService.ts:6278-6295` | 每轮；git 30s/继承技能 60s 例外 |
| 工作区文件枚举 | `6371` → `17413` | TTL 30s 全树走盘 |
| 纯 CPU 预处理 | `6376`、`agentMessagePrepCore.ts:113-130,440` | 每轮 |
| 已安装技能补位 | `6430` → `installedSkills.ts:216` | 每轮无缓存 |
| 工具集装配 | `21480`、MCP `16208-16218` | 每轮；仅 defs 文本有缓存 |
| system 组装 | `21720`、`17673-17723` | 重建轮才跑 |
| 前缀冻结/指纹 | `21961` → `stablePrefixFreezer.ts:192` | 全量序列化+hash |
| tokenize prefix | `22028-22052` | 每轮 |
| 压缩估算/摘要 | `22119`、官方计 `4249` | 临界时网络往返 |
| 历史计量/上下文快照 | `22220-22709` | 每轮 3-4 次全量估算 |
| 缓存预热 | `promptCacheWarmer.ts:116-156` | 轮后 |

### 2.2 重复与阻塞

- `.yuna/agent.json` 每轮读两次并 parse：`ideChatService.ts:5717-5721,5751-5753`。
- 每轮磁盘扫描：技能 `5154-5191`；规则 8 文件 `5318-5332` + 递归 `5341-5350`；子代理 `diskScan.ts:113-127`；命令 `5927`；已安装技能 `installedSkills.ts:133-210`。
- 每轮排序/正则/Trie：`6471-6535`、`agentMessagePrepCore.ts:113-130`、`workspaceContextCore.ts:84-85`、`builtinSlashCommands.ts:92`。
- 每轮全量 hash：`stablePrefix.ts:60-82,164,183-194`（system ~107KB + 42 tools）；工具对象重建导致 identity 失配、每轮 build。
- 每轮 stringify：`22033`、`22673`、逐工具 `22664-22669`。
- tokenizer 重复扫历史：`1119-1148`、`1246-1263`；`tokenizerEstimateCache.ts:26,65-72` 对大文本跳过缓存。
- 每轮 MCP schema 规整 `16280`；整快照 `chatStore.set` `1042` + JSONL `2128-2136`。

### 2.3 实测锚点

`ide-kernel-latency-cache.md` 记录：

- assemble 约 820-896ms。
- tokenize prefix 约 132ms。
- `send.persistUser` 约 189ms。
- provider TTFT 约 13.2s（应用侧之外）。
- 工具/前缀不稳时 cache hitRate 可从 98% 降到 12%。

### 2.4 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | 快照持久化改增量/异步，JSONL 增量 | -150ms/轮量级 | 中；崩溃窗口 |
| P0 | `agent.json` 单读单解析 | -10~30ms | 低 |
| P1 | 技能/规则扫描 TTL+mtime 缓存，写后失效 | -20~60ms | 中 |
| P1 | 前缀指纹按 toolsRevision 复用 | -50~150ms 且护缓存 | 中 |
| P2 | tokenizer 大文本分片缓存 + worker；历史计量合并一次 | 中 | 中 |

---

## 3. 工作区索引与文件遍历

### 3.1 索引路径

- 入口：`ideChatService.ts:21316-21323` → `listWorkspaceFilesCached` `17413-17415` → `workspaceFileIndexSingleton` `:11-19` → `workspaceFileIndexService.ts:134-168` → `walkWorkspace` `149-156`。
- BFS 波次 `workspaceWalkCore.ts:215-230`；`readdir` 并发 4 `:103,154-163`；逐层排序 `:238-241`；`maxFiles` 截断 `:271-283`。
- ignore：名称黑名单、点目录、symlink、`.gitignore` `:247-259,276-278`；gitignore 级联 `gitignoreCascadeCore.ts:47-108`。
- stat：仅 `detail=full`；生产未用 `listWithMtime`。
- 缓存：30s/16 条/64MiB `workspaceWalkCacheCore.ts:36-40`；键不含 gitignore 身份。
- 失效：写/编辑 `ideChatService.ts:11879-11880,12149-12150`；watcher `workspaceFsWatcher.ts:100-105`；LSP `lspWatchedFilesBinding.ts:41-45`；整根丢弃 `workspaceWalkCacheCore.ts:237-267`，500ms 后预热最多 3 组合。
- 无持久化，冷启动必重建。

### 3.2 重复遍历

至少 8 条独立遍历：

1. 索引 BFS。
2. `workspaceScanCache` 的 walk `workspaceContextCore.ts:583-618`。
3. 旧 walker `workspaceFileListCore.ts:19-59`。
4. ripgrep `searchRgCore.ts:206-253`。
5. LSP watcher `lspWatchedFilesForwarder.ts:452-479`。
6. 技能 `skillDirScanCore.ts:42-73`。
7. 规则目录 `ideChatService.ts:5220-5245`。
8. advisor `advisorContextLoader.ts:14`。

结构性问题：

- 写后可能算 3 遍：索引预热 3 组合 + watcher/LSP 各失效。
- 两套缓存：30s 索引、1s `fsScanCacheCore`。
- 多根独立枚举 `ideChatService.ts:7044-7053`；嵌套参考根无 realpath 去重。
- 多根忽略集更宽，会枚举 `dist/build/out/coverage`。
- 忽略集 7 份，容易漂移。
- 路径归一化不一致：索引只换斜杠，watcher 折小写。
- cache key 漏 gitignore 内容/mtime。
- 逐条目串行 `await isIgnored` `workspaceWalkCore.ts:257,276`。
- symlink 文件被静默丢弃；pnpm/worktree/junction 看不到。
- BFS 整层 await，深 monorepo 固定多轮延迟；并发 4 偏保守。
- 符号搜索逐文件串行 stat `workspaceSymbolSearchCore.ts:50`。
- 模糊搜索 `files.includes` O(n) `workspaceSearchRpc.ts:66-81`。

### 3.3 上下文/技能/规则

不共用同一次遍历。根级 AGENTS/CLAUDE/GEMINI 是 8 条固定路径直读 `ideChatService.ts:5318-5332`；深层上下文从索引文件清单派生 `agentMessagePrepCore.ts:113-130`；技能/规则各自扫描。

### 3.4 watcher

两套独立 watcher 重叠监听同一根：`workspaceFsWatcher.ts:93` 与 `lspWatchedFilesForwarder.ts:122,356`。前者事件不保留路径，500ms 后整根失效；无批量路径失效；LSP 侧有 50ms/250ms 聚合与 4096 上限，但无进程级 inotify 预算。

### 3.5 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | 枚举单源化：`listFiles`/符号搜索/glob/find/多根走索引 | 消除 3-5 次全树 | 中 |
| P0 | 子树级增量失效 + 合并两套 watcher | 写后 3 次全树→1 次局部 | 中 |
| P1 | gitignore 级联复用/并行判定 | 10 万文件去掉约 20 万次串行 await | 中 |
| P1 | 索引快照落盘（路径+mtime+gitignore 指纹） | 冷启动秒开 | 中 |
| P1 | 树摘要/搜索增量索引，写后失效 | 大仓 quickOpen/find 提升 | 中 |
| P2 | 统一忽略集/路径规范；提高并发/流水线波次 | 中 | 低-中 |

### 3.6 基准

1k/10k/100k 文件；深窄 20 层/浅宽 50k；含/不含 node_modules；单根/主根+2 参考根（含嵌套）。采：冷构建、readdir/stat 次数、gitignore 读取/匹配次数、warm 命中、失效→ready、写后重走目录数、watcher 事件→walk、quickOpen/symbol P95、陈旧窗口。

---

## 4. LSP / DAP / 终端

### 4.1 LSP 热点

- 首次 docOpen：同步递归 `discoverNestedRoots`（深度 8/64 根）`lspNestedRoot.ts:107-116,132` → 懒启动 `lspSessionPool.ts:101-119` → spawn `lspServerProcess.ts:154-161` → initialize 30s → 逐 route 串行 didOpen `lspSessionDocumentSync.ts:62-67,89`。
- renderer 300ms 防抖发全文 `lspDocumentSync.ts:32,181-186`；主进程全文 didChange `lspDocumentStore.ts:45-56`；各归属串行 await `lspSessionDocumentSync.ts:108-114`。
- 诊断每条推送全量合并 `lspDiagnosticsStore.ts:66-76`；renderer 每条遍历全部 model `lspDocumentSync.ts:275-282`；IPC 全窗口广播 `lspDiagnosticsPush.ts:62-66`。
- 查询先整文件 `readFile` 对账 `lspLanguageService.ts:154`；completion 无 CancellationToken `lspProviders.ts:146-160`；结果后可能触发全工作区扫描 3s/800 文件 `lspQueryEnrichment.ts:206-224`。
- 所有语义查询共用单条 JSON-RPC 管道；慢响应可覆盖新结果。
- 大 payload：didOpen/didChange 全文、诊断整数组、watcher flush 无上限。
- watcher：每基准目录一个递归 `fs.watch`；50ms/250ms 聚合；布局重建 100ms；事件逐条 `existsSync`；预算仅 4096 降级；无进程级 inotify 预算。
- 固定延迟：保存后 300ms 防抖 + 1200ms 诊断延迟 + 拉取 3s 上限。

### 4.2 DAP/终端

- DAP：spawn→initialize/launch→configurationDone；initialized 等 2s；默认请求 15s；launch 逐断点串行；initialStop 5s；断点整文件全量重发；变量树串行；terminate 5s + disconnect 3s 串行；child exit 丢尾帧；每次请求 encode 后二次 `JSON.parse` 取 seq。
- 终端：主进程 onData 整串拼接 → setImmediate 合批 64KB → 每订阅者 `webContents.send` 无背压；renderer 每 chunk 直接 `term.write` 无 rAF/队列；输入每次 HTTP；scrollback 默认 4000/上限 100000；双实现（manager 20 万字符、remote 无合批）。

### 4.3 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | didChange 增量或 ≥150ms 合并 | 降主进程序列化/GC | 中 |
| P0 | completion/hover 传 token，按 uri+pos 合并取消 | 修 P95/乱序覆盖 | 中 |
| P0 | open 不等 initialize，就绪后 replay didOpen | 首响减数百 ms~秒级 | 中 |
| P0 | 诊断按 rAF/100ms 合帧，按文件键索引 | 去 O(诊断×模型) | 低-中 |
| P1 | 进程级 inotify 预算+ENOSPC 回收 | 防 watcher 崩溃 | 中 |
| P1 | 对账按 mtime/size 跳过整文件读；completeness 下 worker | 降 IO/CPU | 中 |
| P1 | DAP 断点增量、变量并行+分页、exit grace | DAP 响应提升 | 中 |
| P2 | 终端写队列背压/尾部分片回放；合并终端实现 | 大输出不卡 | 中 |

### 4.4 基准

冷启动 docOpen→首批 marker P95 ≤1.5s；首次诊断 ≤2s(push)/≤5s(pull)；保存→诊断 ≤1.5s；补全 P95 ≤300ms；1MB 文件每 300ms 同步主 CPU <20ms；10MB `cat` 不丢帧、缓冲滞回 <1s。

---

## 5. IPC / daemon / worker

### 5.1 链路

| 跳 | 协议 | 问题 |
|---|---|---|
| renderer→nodeServer | axios JSON；`express.json 50mb`、morgan 全量日志 | 每 action 一次 HTTP，无批处理，多数无 AbortController |
| express→service | LogicStrategyPattern，动态 import | 无请求合并 |
| →legacy daemon | NDJSON，1MiB/帧 | 每请求读 token；帧字符串累加近 O(n²) |
| →unified daemon | NDJSON 16MiB/帧，attach 裸字节 | 无背压；行被解析两次 |
| →worker_threads | postMessage/structuredClone | 可 cancel，但后台任务不可取消 |
| →Bun worker | 子进程 JSONL stdio | 60s/次，超时重启 |
| 事件回推 | webContents.send 扇出 | 全窗口广播；无订阅裁剪 |

### 5.2 热点

- 全量快照 `chatStore.set` 同步 stringify+写盘 `chatRpc.ts:1038-1048,2042-2051`；JSONL `appendFileSync` `3446,2127-2135`。
- daemon 行二次解析 `daemonClient.ts:202,280`；unified `client.ts:490,634`。
- 帧解码字符串累加 `ipc.ts:107`、`protocolClient.ts:41-54`。
- 日志整文件同步读 25MiB + split `daemonLogStore.ts:67-73`、`serviceLogCore.ts:53,66`；openclaw 整读 `main.log` `logs/query.ts:20`。
- 无上限 JSON 文件 `readWorkspaceText.ts:31-38`；base64 附件 8MiB `chatRpc.ts:11142-11147`。
- 全量 `threads:listLight` `chatRpc.ts:9409-9428`。
- 事件扇出：`ipcBroadcast.ts:14-23`、`terminalSessionService.ts:161-167`、`unitTable.ts:602-605`、`ideChatService.ts:19824-19852`。
- 轮询：队列 2s `chatRpc.ts:5420`；SSE 心跳 15s。
- 串行：`serviceRpc.ts:139-150,196,215` 双往返；browser relay 双检查。
- 无背压：tunnel `server.ts:93-96`、`client.ts:92-95`；`sendRaw` 返回值无人消费。
- 超时：1MiB 帧超限直接断链；axios 30s + daemon 30s 叠加无全局预算。

### 5.3 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | 快照增量持久化、去 100ms 全量写 | 消除最大卡顿 | 中 |
| P0 | 日志尾读替代整读 | 25MiB→64KB | 低 |
| P1 | daemon 事件批量合并 + 单次解析复用 | 吞吐↑ | 中 |
| P1 | token/端点缓存、ack 合并 | 每请求少 1-2 次磁盘 | 低 |
| P1 | 背压 + 可配帧上限 | 防断链/内存涨 | 低 |
| P2 | 线程列表增量、原始字节端点、事件订阅裁剪 | 列表/大文本改善 | 中 |

### 5.4 基准

RPC P50<30ms/P95<120ms（本地回环）；事件≥500/s 不丢且主进程延迟<16ms；1MiB payload<150ms；10MiB 分块；100 并发无超时；worker relay≥200 msg/s。

---

## 6. 会话存储与压缩

### 6.1 写路径

- 消息入内存快照 → `writeSnapshot` 整仓同步序列化 `chatRpc.ts:2039`、`chatStore.set` `1042`、消息变更立即 flush `2051`、防抖 100ms `1036`。
- JSONL 镜像 `2128` → `appendSessionEntry` `1551` → `enqueueJsonlWrite` `1370`。
- `syncSnapshotToJsonl` 先全量 `readSessionEntries` `sessionStoreCore.ts:891`，逐条 append `903`，结束再全量读 `919`。
- `appendMessageEntry` 每次 `readEntriesWithSize` `854→481` = stat+整文件读+逐行 parse `sessionJsonlCore.ts:359-392` → **O(N²)**。
- 追加：open `a`+write+stat+close，失败 truncate 回滚；无 fsync/事务/WAL。
- usage：每次复制整个 `tokenEvents` `usageStatsService.ts:541`；2s/15s 节奏；flush 全量 stringify+writeFileSync+rename `239-248`。
- 索引：16MB 分块、每块事务、行级 insert、FTS 触发器；SQLite WAL。

### 6.2 加载/内存

- `loadSession` 全量 read+校验 `sessionStoreCore.ts:420-425`；启动 `hydrateSnapshotFromJsonl` 顺序遍历所有线程 `chatRpc.ts:2153-2164`。
- `readEntries` 整文件字符串+split+逐行 parse；流式仅 `visitEntriesFromFileStream`。
- 搜索每次先 `syncTranscriptIndex` `sessionArchiveSearchCore.ts:186`，再全量 scan `sessionMaintenanceHost.ts:156-215`；命中消息窗口函数全量排序。
- 估算：100MB 会话 ≈ 350-500MB/线程；`sessionEntriesCache` 无淘汰 Map。
- `storedEntryFromMessage` 同时写 content/thinking/parts 与 `raw` 整条消息 `153-170`，落盘≈2 倍。

### 6.3 压缩/token

- 触发 85%/95%；每轮全历史 tokenize 约 10 次 `chatContextCore.ts:2226/2244/2260/2290/2324` + `ideChatService.ts:4202/4223/4273/4283/4296`。
- 估算缓存 512 条、>16KB 不缓存 `tokenizerEstimateCache.ts:23-26,65-72` → 大工具结果每步重算。
- `prepareStep` 每步 `JSON.stringify` 全部消息两次 `chatContextCore.ts:1409,1544`。
- 压缩期间中止在跑轮、等 idle、互斥锁、队列暂停；结束后整体重写消息 + `writeSnapshot`。
- 双口径：usage 锚与本地估算可能差异大。

### 6.4 GC/无界

- 会话 GC 仅 8MB 且 30 天；`runSessionMaintenance` 每工作区每进程仅一次。
- 线程保留 20 条/8MB 降级归档，60s 限流。
- 索引维护 24h；VACUUM 仅维护期；损坏库备份 3。
- blob GC 10min 节流，全量扫会话文本，单文件 32MB 上限。
- JSONL append-only、压缩不裁原文、entries 内存缓存、chatStore 快照含所有线程。

### 6.5 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | JSONL 增量追加，禁每次全量读重定 parent | 写放大降 1-2 个数量级 | 中-高 |
| P0 | 快照按线程分片，取消整仓 stringify | 消除流式卡顿 | 中 |
| P0 | usage 改 append-only journal | 降全量重写 | 低-中 |
| P1 | token 估算按消息 memo + 单轮一次扫描 | 降重复 CPU | 中 |
| P1 | 压缩预算一次扫描复算；归档检索加索引 | 中 | 中 |
| P2 | 后台压缩队列、历史分页、GC 常驻、FTS 分段合并 | 长会话稳定 | 中 |

### 6.6 基准

1k/10k/50k 消息；100MB session；单条追加、整仓写、加载/恢复、压缩前后 TTFT、内存峰值。目标值待基线校准。

---

## 7. Renderer 流式与长会话

### 7.1 流式

- delta 累积到 `streamingStore`，rAF 批量 flush `P/utils/streamingStore.ts:44-68`；写入 `useStreamingChat.ts:1692-1705`，方向正确。
- 面板整棵订阅 5 个 store `AgentChatPanel.tsx:534-539`；任一变化全面板重渲染。
- 每帧重建 `displayMessages` `:637-645`，约 10 次全量遍历/投影 `:591-711`、行构建 `:2611-2670,2973-3008`。
- `ChatMarkdown` memo，但父级派生与 element 创建每帧执行。
- `useTypewriter` 每帧 `setDisplayed` `useTypewriter.ts:184-186`，驱动 ReactMarkdown 全量重解析。
- `useThinkingTick` 整面板每秒重渲染。
- ACP 路径未批处理 `acpStreamStore.ts:28-41,94-113`；每 delta 复制 blocks `acpStreamAdapter.ts:260-279`。

### 7.2 长列表/解析

- 非真正虚拟化：按估算高度切片 `AgentChatPanel.tsx:1430-1535`；窗口内全部真实渲染；无 `content-visibility`。
- key 不稳：消息行下标 key `:2491`；`u-${i}` 段类型切换重挂载；diff/result 行号 key。
- `AgentResultCard` 仅长行且流式/展开虚拟化；`AgentDiffCard` 展开后全量行。
- 布局抖动：ResizeObserver+140ms settle+三帧补滚；`resolveContentBottomScroll` 每帧 `querySelectorAll` + `getBoundingClientRect`。
- Markdown 主线程 `react-markdown`/XMarkdown；Shiki 主线程逐行；diff 同步 split/classify；图片无 lazy/decoding。
- 设置 context 整对象 `appShellContexts.tsx:287-293`；面板全量消费，模型/MCP/编辑器设置变化都重渲染。
- 会话列表过滤+sort 全量 `AppMainWorkspace.tsx:2280-2390`。

### 7.3 终端

- Tab 模式只渲染 active pane，切换卸载 xterm/detach，切回重 attach + 全量快照写 `TerminalSessionView.tsx:388-514`。
- 输出逐包 `term.write`，无合并；WebGL 无写节流。

### 7.4 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | live assistant 独立订阅组件；历史行按消息 id/引用 memo | 流式重渲染大幅下降 | 中 |
| P0 | 流式不再重建全列表/10 类投影；ACP rAF 批量+块增量 | 帧时间下降 | 中 |
| P0 | 滚动测量仅布局变化时算，缓存内容底 | 去强制同步布局 | 中 |
| P1 | 列表虚拟化或 `content-visibility:auto`；稳定 key | 长会话/工具结果 | 中 |
| P1 | Markdown/diff/Shiki worker 或闭合块增量 | 大代码块 | 中 |
| P1 | OpenClaw selector 拆分/memo；终端 pane 常驻+写合并；图片懒加载 | 中 | 低-中 |
| P2 | 设置 context 拆片、线程排序延迟、动画削减 | 低 | 低 |

### 7.5 基准

1k/10k 消息切换与回底；10MB 流式；5k 行长代码块；100 工具结果；面板/终端 Tab 切换。采 longtask、p95 frame、INP、DOM 节点、layout 次数、heap。建议：流式 p95<16.7ms 且无 >100ms long task；10k 消息切换首屏<200ms；5k 行展开<100ms；100 卡片滚动≥55FPS；面板切换<100ms。

---

## 8. 资源、长任务与可观测性

### 8.1 长任务/同步

- `codeCliAcp/process-registry.ts:57,60` 每次 spawn/unregister 同步写；`atomicFile.ts:204`；`MineruService.ts:44` execSync 最长 8s；`binaryUnpacker` 启动同步拷贝。
- 日志热路径：每条日志跑凭据正则 `credentialPatternsCore.ts:174-213`；递归清洗 4 层 `logger.ts:19-43`；`logToolCall` 全量 stringify `311-313`；全局强制 debug `74`。
- CPU：`contextCompressor.ts:9-42`、`estimateMessagesTokens` 每轮逐字符；`judgmentAnswerCache.ts:42` 每判断 sha256。
- 渲染高亮：Shiki 每行 `codeToHtml` `agentFilePreviewShiki.ts:126-150`；SCM 全量 map diff 行。
- JSON：trace 全量 stringify+join `traceFileWriter.ts:78`；trace 历史整读+逐行 parse；TraceStorage 全量合并重写。

### 8.2 无界/泄漏

- `AiRuntimeCore.ts:55` keyRotatorCache 只增不删。
- `JobManager.ts:26-27` jobs 仅 cleanup，无定时调用。
- `activityTail.ts:53-57` states 按 transcript 累积；`runtimeObservabilityHost.ts:156-167` 未 forget。
- `McpClientRuntime.ts:1688` 每 server healthCheckTimer，仅 disconnect 清。
- `nodeServer/server/ai/sync/provider.ts:97,114` 两个 interval 无 unref。
- `main.ts:1517` Explorer 3s interval 无 unref。
- watcher 管理较好，有引用计数/close；重复注册有防护。

### 8.3 轮询/并发

- knowledge 轮询 1-3s/2s 持续 RPC `renderer/src/apis/ai/knowledge.ts:433,523`；失焦不暂停。
- codeCliAcp 有并发上限/队列；推理 worker PQueue=1；trace flush 串行无批。
- MCP 重连有 storm guard；无背压的 tunnel 见 §5。

### 8.4 埋点缺口

已覆盖：TTFT/每轮 `chatLatencyTraceCollector.ts:56,180,208-228`；usage；工具耗时；浏览器指标；DEV 长任务。
缺口：启动里程碑、LSP P50/P95、索引 build/query、main heap/handles/event-loop delay、RPC 分路由 P95、队列深度。基线 JSON 无内存/句柄/长任务。

### 8.5 优先项

| 级别 | 改动 | 预期 | 风险 |
|---|---|---|---|
| P0 | trace 增量追加+保留上限 | 最贵全量读改写消失 | 中 |
| P0 | process-registry 异步批量写 | 消除 spawn 同步阻塞 | 低-中 |
| P0 | logger 按等级短路、工具结果摘要化、debug 默认关 | 热路径 CPU 下降 | 低 |
| P0 | JobManager 定时 cleanup、timer unref、cache 上限 | 防泄漏 | 低 |
| P1 | activityTail 精确区间读；TraceSpanStore 索引查询 | 降 IO | 中 |
| P1 | Shiki 分批/worker+行数上限；knowledge 轮询改推送/失焦暂停 | 降卡顿/空转 | 中 |
| P2 | 补 LSP/索引/启动/heap/RPC P95 埋点与看门狗 | 可观测性 | 低 |

### 8.6 预算与降级

- renderer 常开 longtask，>50ms 采样；主进程 `monitorEventLoopDelay` >100ms 告警。
- heap/RSS/activeHandles 趋势；RPC P95、LSP P95、队列深度。
- 超预算：关 trace、降采样、diff 降纯文本、日志降级 info、暂停后台 health check。

---

## 9. 横切结论

1. **最大单点**：整仓快照同步写 + JSONL O(N²) + 全量列表重渲染。
2. **最大重复工作**：工作区多套遍历、技能/规则每轮扫描、工具/前缀每轮全量 hash。
3. **最大首响延迟**：backendReady 串行、renderer 水合阻塞、LSP open 等 initialize、provider 前组装。
4. **最大时效问题**：30s/60s TTL 与整根失效导致写后陈旧；LSP 固定 300ms+1200ms 延迟；watcher 事件不保留路径。
5. **最容易低风险收益**：agent.json 单读、日志尾读、logger 短路、timer unref、token/端点缓存、图片懒加载、稳定 key。
6. **必须先测量**：启动、assemble、persist、tokenize、索引、LSP、RPC、流式帧、内存；否则无法证明收益。

## 10. 未验证

- 所有毫秒/倍数除既有基线外均为静态估算，未实测。
- 未在真实 Electron 冷启动、10 万文件仓库、10MB 流式、100MB 会话上跑基准。
- 未验证 React Profiler、主进程 heap snapshot、inotify 上限、Windows 文件系统差异。
- 未确认 `perfBudgetCore` 是否已有未接线预算；未确认 `sessionIndexPerfSmoke` 覆盖范围。
