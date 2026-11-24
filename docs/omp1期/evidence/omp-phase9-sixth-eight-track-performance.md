# 第九期第六轮八路探索：其他功能模块的运行效率与时效

> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 时间：2026-11-23。
> 方式：8 路只读并行；不做修改、不启动应用、不跑压测。
> 口径：`file:line` 为静态定位；毫秒/倍数均为估算，必须由 Wave 0 基线校准。
> 前置：[58-第九期IDE运行效率与时效优化清单](../58-第九期IDE运行效率与时效优化清单.md)、[第五轮性能证据](./omp-phase9-fifth-eight-track-performance.md)。

---

## 1. 八路任务与主结论

| 探索线 | 主结论 | 最高优先级 |
|---|---|---|
| 搜索/快速打开 | 三入口无取消；每键可叠 3-5 个 50k 扫描；搜索历史每键写盘；SSE 20k 次 write；渲染 16ms 全量快照 | 取消/单飞、SSE 合批、增量渲染 |
| Git/SCM | status 每轮 7-13 spawn；diffPreviews 每 24 路径跑一次全仓 diff；主进程同步解析；树未虚拟化 | status 聚合、diff 按路径 |
| 编辑器/文件 IO | 首开双读；保存再读 2 次；watcher 全 tab 整读对账；非原子写；大文件直接拒开 | 单读、mtime 短路、原子写 |
| 扩展/插件 | 每次会话全量注册/注销；清单三条 RPC 各重读；插件整目录 hash 多次；缓存键缺 mtime | 清单快照、指纹、懒注册 |
| 浏览器/电脑 | AX 先全树再截断；内置/Edge 截图 base64 不缩放；固定等待与拟人延迟叠加；relay 无节流 | 快照裁剪、截图预算、取消 |
| Provider 网络 | 每轮全量 body stringify；多 Key 整包 clone；SSE 字符串 O(n²) 拼接；取消不 cancel reader | 去重复 stringify、chunk 数组、reader.cancel |
| 记忆/知识 | embedding 逐块串行；同一 query 多库重复 embedding；FTS `MAX` 触发 O(N²)；启动恢复阻塞 backendReady | 批量 embedding、FTS 修复、recovery 后置 |
| 后台任务/子代理 | 全局串行投递导致跨线程队头阻塞；队列无界；心跳/复活阈值不一致；子代理无去重 | 按线程投递、统一阈值、TTL 清理 |

---

## 2. 搜索与快速打开

### 2.1 链路

- quickOpen：`quickOpenPalette.tsx:493-524` 120ms 防抖；`workspaceFiles` 预取 `AppMainWorkspace.tsx:1982-1987` → `useWorkspaceManager.ts:324-364`；每次搜索 1 主根 + N 参考根 HTTP `useWorkspaceManager.ts:373-413`；`workspaceSearchRpc.ts:46-99` → 索引 `MAX_SEARCH_FILES=50000` `:26` → `fuzzyFileSearchCore.ts:821-962`。
- 全文：`useContentSearch.ts:133-289` 300ms 防抖、输入变化 abort、16ms 节流；SSE `searchStreamClient.ts:209-249`；主进程 `contentSearchRpc.ts:343-434` 每条命中一次 `res.write` `:391-420`；rg 每次新建进程 `searchRgCore.ts:432`。
- 符号：`quickOpenPalette.tsx:474-490` 200ms 防抖，无数号/取消；`workspaceSymbolSearchCore.ts:27-76` 逐文件串行 stat `:50`。

### 2.2 重复/卡顿

1. 50k 全量打分无早停 `fuzzyFileSearchCore.ts:874`，limit 末尾切片。
2. 每次请求新建 50k 路径数组 `workspaceIndexQueryCore.ts:12-20`。
3. 循环内重复 `toLowerCase/replace` 与 basename/dirname `fuzzyFileSearchCore.ts:533-534,875-876`。
4. chat 与 quickOpen 索引键不同（ignore/order/maxFiles），重复全树；quickOpen 不传 gitignore `workspaceSearchRpc.ts:66-73` vs `ideChatService.ts:17391-17398`。
5. 符号搜索每键 400 次串行 stat，且另一套 walker `workspaceFileListCore.ts:19-59`、不读 .gitignore。
6. 搜索历史在防抖前同步写盘 `useContentSearch.ts:152`、`useSearchHistory.ts:58-77`。
7. 替换框 `replacement` 在 `inputs` 内，每键重跑 rg `SearchPanel.tsx:188-192`。
8. quickOpen/符号/@ 只丢弃结果，不中止在途 `quickOpenPalette.tsx:484-523`、`useComposerAtMention.ts:247-278`。
9. 20k 命中 = 20k `res.write` + `JSON.stringify`，无背压；默认 `maxResults:20000`。
10. 渲染每 16ms 复制全部分组/命中 `useContentSearch.ts:75-79,187`，`SearchPanel.tsx:201-208` 再复制，`SearchResultsList.tsx:351-364` 再建全量节点。
11. 超长行 preview 整行 `searchRgCore.ts:546-547`；符号索引无淘汰 `symbolIndexCore.ts:92-111`。

### 2.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | quickOpen/符号/@ 加 AbortController + 单飞 | 消重复 50k 扫描/stat | 低 |
| P0 | 搜索历史移到防抖后/提交时 | 每键少一次磁盘写 | 低 |
| P0 | `replacement` 拆出 `inputs`，仅替换后 rerun | 替换框不再触发搜索 | 低 |
| P0 | 主进程 SSE 8-16ms 合批 + 背压 | 20k write→数百 | 低-中 |
| P0 | 渲染改增量节点，不再 16ms 全量 snapshot | 降 GC/长任务 | 中 |
| P1 | 打分移 worker；符号走索引+并发 stat；索引快照落盘；结果分页/截断提示 | 高 | 中 |

### 2.4 基准

10k/100k 文件；单字符/常用词/正则；无结果/10k 结果；连续 10 键。采首字节、首屏、P95 帧、主进程 RSS、并发 rg 进程、`settings:set` 次数。

---

## 3. Git / SCM

### 3.1 链路

- status：`useGitIntegration.ts:181-195` 并行 status/branches/sync，再整包 `JSON.stringify` 门禁 `:200-207`，limit 10000；主进程 `gitRpc.ts:141,166-190` probe 5s → rev-parse → `status -z -uall` → 全量解析 `:214-336` → 截断。
- 写操作后 `git:repoState` 6 次串行 spawn `useScmRepoViewModel.ts:140-175`；参考根每根 5 spawn `gitRpc.ts:609-623`；每轮约 7-13 spawn。
- diff：`git:diffPreviews` 每批 24 路径跑一次全仓 `git diff HEAD` `gitRpc.ts:665-670`；split `gitCore.ts:213-242`；单文件 200k 截断；untracked 整读 `gitRpc.ts:218-222`。
- log：`--topo-order --shortstat --max-count --skip`，页 20；`--shortstat` 每提交算 diff。
- blame：全文件 `--line-porcelain` 一次解析。
- stage/unstage 多选串行 RPC；commit 预检逐文件 `git show :file`；选择性提交逐 change `git diff`。
- 写后陈旧：写→refreshGit→Graph 120ms→SCM 500ms watcher，最坏约 0.6s。

### 3.2 大仓问题

- `-uall` 全量；响应同时回 `entries/lines/pathStatus` 三份 `gitRpc.ts:356-373`。
- 每轮整包 `JSON.stringify` 10k 条目，IPC 数 MB。
- diffPreviews 10k 文件约 417 次全仓 diff；16MB `maxBuffer` 超限整批失败。
- status/diff/log 主进程同步解析，阻塞所有窗口 IPC。
- 时间线翻页累计 limit 重取前缀 `useScmTimelineData.ts:74-97`；log `--skip` 大 offset 重扫。
- 变更树全量 map 无虚拟化 `ScmResourceTree.tsx:478-483`；AgentDiffCard 全量行；MultiDiff 5000 行逐行 Shiki。
- `busy` 为 state 非 ref，连点可穿透 `useScmWriteActions.ts:56,68`；同 root 并发命令句柄被覆盖 `gitRunCore.ts:12-15,51-58`。
- LFS 无实现；untracked 先整读再判 NUL；clone 无 depth/progress。

### 3.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | status+分支+sync+repoState 单次聚合 | 7-13→3 spawn | 低 |
| P0 | diffPreviews 按路径/可见行请求，单次批量 | O(N)→O(1) | 中 |
| P0 | status 响应瘦身+分页，去三份冗余 | IPC/JSON 降一个量级 | 中 |
| P1 | status/diff/log 解析下 worker | 主进程不阻塞 | 低 |
| P1 | diff 虚拟化；log 游标分页；去 `--shortstat` 默认 | 高 | 低-中 |
| P1 | spawn 复用/并行；probe 写后失效；指纹缓存 | 中 | 低 |

### 3.4 基准

10k 变更 status/首屏/IPC 字节；1GB 仓库；100MB diff；1000 提交；blame 10k 行；写后陈旧窗口；10k 树滚动 FPS。

---

## 4. 编辑器 / 文件 IO

### 4.1 链路

- 打开：`useFileOperations.ts:659-804` → `fs:readFile` `:348,366` → 写 model/基线 `:387-396`；组面板无模型再 `loadTabContent` 二读 `AppMainWorkspace.tsx:8080-8142`；主进程 stat→整读→NUL→decode `workspaceFsTextRpc.ts:23-65`。
- 保存：整读对账 `useFileOperations.ts:567` → `saveFileCore` → `fs:writeFile` 未传 encoding 再整读嗅探 `workspaceFsWriteRpc.ts:69-82` → 全文 LSP → refreshGit。
- watcher：主进程递归 `fs.watch` 仅广播 rootKey → 500ms 防抖 → 所有打开 tab 逐个整读 `AppMainWorkspace.tsx:5799-5881`。
- 大文件 2MB 硬上限 `workspaceGuardCore.ts:56`；预览先整读后截断 1.5MB `workspaceFsTextRpc.ts:83-93`。
- 内存副本：editorValue + model + tabFileContents + 基线 + LSP 全文，约 3-4× 文件大小×打开数。
- 写盘直写，不用已有原子写 `textEncoding.ts:342-382`；无 fsync/备份/自动保存引擎。

### 4.2 重复/风险

- 首开常两次全量读；保存额外 2 次整读。
- watcher/focus/写工具结果触发全 tab 整读，无 mtime/size 短路。
- 快速差异每面板各算 Myers；同文件分屏 N×。
- `editorLoadRequestRef` 全局单值，跨组并行打开会丢前一组结果。
- `git:diffPreviews` 每 24 条全仓 diff（同 §3）。
- 大文件直接拒开，无只读/流式降级；长行无 Monaco largeFile 限制。

### 4.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 首开单读并共享结果 | 省 1 次整读 | 低 |
| P0 | 对账用 mtime+size 短路 | 降 2/N 次整读 | 低 |
| P0 | 读响应 encoding 透传写盘 | 省 1 次整读+iconv | 低 |
| P0 | 写盘临时文件+rename+fsync | 修截断 | 低-中 |
| P0 | watcher 带路径，按 tab 精确对账 | 事件成本 N→1 | 中 |
| P0 | 预览先 stat、按需分块读 | 防大文件整读 | 低 |
| P1 | Shiki/quickDiff/diff worker/增量；大文件只读流式；diff 按路径缓存；autosave+崩溃备份 | 高 | 中 |

### 4.4 基准

1MB/10MB/100MB 文件；10k 行；保存 P95；切标签；5k 行 diff 着色；二进制/图片/PDF；外部修改后陈旧窗口。

---

## 5. 扩展 / 插件运行时

### 5.1 现状

- VS Code 扩展：注册表 `extensions.json` 原子读写 `extRegistry.ts:119-145`；每次列表逐条读 `package.json` `extInstallService.ts:287-306`；activationIndex/commands/configurations 三条 RPC 各重读全清单 `552,607,624`；无扩展签名，sha256 取不到就跳过 `124-157`。
- 插件：一级 readdir `pluginRuntimeService.ts:352-368,480-493`；三种清单探测 `pluginFs.ts:72-113`；每插件整目录 SHA256 `212` → `pluginIntegrityCore.ts:28-64`；无依赖拓扑。
- 每次会话全量注册/全量注销 `ExtWorkbenchDock.tsx:21-32`、`extHostRuntime.ts:469-510`；bootstrap 注册所有启用扩展，未使用也注册 `extHostEntry.ts:931-943`。
- 宿主 `utilityProcess.fork`，每次 renderer connect 先 kill 再重建 `extHostNodeProcess.ts:41-54,133-155`；无自动重启，仅 250ms 看门狗与 3 次/60s 熔断。
- 安装 hash 至少 3 次 `pluginInstall.ts:618,694`、`marketplaceReplace.ts:136-159`；每次安装/启停全量 `writeSnapshot` `PluginManagerService.ts:195,766,778`。
- 市场 24h 过期整目录复制刷新 `marketplaceStore.ts:54,230-295`。
- 缓存键不含 mtime `pluginRuntimeService.ts:508-542`；`mcp.ts:255` 传 null 时项目根不进键。

### 5.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 三处清单扫描合并为一次快照 | 去重复 parse/RPC | 低-中 |
| P0 | 整目录 hash 改 mtime+size 指纹 | 省每插件全量读 | 低-中 |
| P0 | `statPath` 注册表进程内缓存 | 去每文件重读 | 低 |
| P1 | 按需注册/懒挂载；宿主复用；缓存键加 mtime/真实根；hooks 配置快照 | 冷/热启提升 | 中 |
| P2 | 批量/并发摘要、贡献快照落库、市场增量刷新 | 中 | 中 |

### 5.3 基准

50/200 插件冷/热启、会话内全量注册、激活 1/全部、安装 hash 次数、更新、禁用重启、runtime 冷/热、每次工具 hook。目标：热启 200 插件注册≤2s；runtime 命中零 IO；单次安装 hash=1。

---

## 6. 浏览器 / 电脑控制

### 6.1 链路与热点

- 内置/Edge：tool→`ideChatService.ts:11420`（clamp 20s）→`browserControl.ts:346`；快读 3s 判定+500ms 探针；`webContents.send`→webview→结果。Edge 主进程直调，动作前等 20s。
- relay：ensure 单飞、连扩展 15s/150ms×3、失败冷却 5s；探活 1.5s；扩展 call 15s；native 1MiB/256k 分片。
- Playwright：单 CDP，端口 8s/connect 15s；navigate 30s、wait 15s。
- readPage 12k/HTML 30k；AX 先全树再 8k 截断 `playwrightTool.ts:339,834`；Edge 完整/轻量 12s/8s。
- 截图：Playwright PNG 长边≤2000 sharp 缩放；内置/Edge base64 不缩放 `R:3014-3024`、`ideChatService.ts:11452,11491`。
- 等待：内置 navigate 不等，后续 `did-stop-loading` 15s；点击固定 60ms+settle；waitForSelector MutationObserver 20s/上限 60s，无 networkidle；外层 20s 早于内层。
- 拟人：点击 0.5-0.9s、输入 60-160ms/字、按键 60-140ms、滚动 30ms/步。
- relay 每 tab cdpEvent 全量转发无节流；分片重组无总量上限；10 标签共享一个 worker。
- 渲染 `capturePage+toDataURL`、全页 innerText；主进程 sharp+同步写盘、AX 全树序列化。

### 6.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 截图统一缩放/格式/字节上限，必要时只回缩略图 | token/IPC/渲染降 | 中；坐标需保留 |
| P0 | AX 按主帧/深度/节点预算后序列化 | 大页面 12s→百 ms 量级 | 中；需保底元素 |
| P1 | Edge per-tab busy；relay cdpEvent 合并节流+分片总量 | 10 标签稳定 | 中 |
| P1 | Playwright 接 AbortSignal；等待统一 quiet/networkidle；外层超时≥内层 | 取消/等待改善 | 中 |
| P2 | 拟人延迟可配/降级；截图缓存；浏览器基准 | 中 | 低 |

### 6.3 基准

打开 load p50<800ms/p95<2.5s；点击内置<400ms、拟人 +0.5-0.9s；100 字输入内置<150ms；截图<300ms 且≤500KB；读页<500ms；AX<800ms；10 标签<200ms；慢网 3G p95<10s 且 fail-fast。

---

## 7. Provider 网络与流式传输

### 7.1 链路

`buildChatCompletionsBody` `nativeRequestBody.ts:909-959` → `JSON.stringify` `nativeLanguageModel.ts:858` → fetch 洋葱（文件引用/压缩/并发/鉴权/代理）`nativeLanguageModel.ts:516-566,665-672` → `fetchWithHeadersTimeout` `llmTransportCore.ts:181-210` → SSE `parseSseStream`/`parseResponsesSseStream` `nativeSseParser.ts:467-517`、`nativeResponsesSseParser.ts:629-669`。

### 7.2 热点

- 每轮同步 `JSON.stringify` 整包 body；Responses 每轮无条件 `JSON.stringify(body.tools)` 日志 `nativeResponsesLanguageModel.ts:798-801`。
- 多 Key 时整包克隆 ArrayBuffer 重建 Request `authRequestRewriteCore.ts:204-241`。
- SSE `buffer += text` + `split('\n\n')` + 正则 + 逐事件 split/join/parse `nativeSseParser.ts:283-314,478-488`；工具参数 O(n²) 拼接 `:441`，上限 2M。
- 取消仅 `releaseLock()`，不 `reader.cancel()` `nativeSseParser.ts:516`。
- 超时分层：headers 900s、idle 900s、首包 600s、硬超时 3600s、工具 1800s，首包过长。
- 重试三层叠乘：3×Key×3，无全局预算。
- 连接复用依赖 Chromium session；Node undici ProxyAgent 仅 HTTP/1.1，socks 不支持。
- 无 RPM/TPM，仅 provider 并发 4。

### 7.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 移除 Responses 每轮 tools stringify 日志 | 降每轮 CPU | 低 |
| P0 | 工具参数改 chunk 数组 join | 去 O(n²) | 低 |
| P0 | SSE 取消显式 `reader.cancel()` | 取消更快 | 低 |
| P1 | body 序列化下沉/复用；多 Key 只改头；Responses 请求压缩；连接层 headers 30-60s | TTFT/CPU | 中 |
| P2 | delta 合并、H2/连接池、全局重试预算、RPM 限流 | 中 | 中 |

### 7.4 基准

补 request→headers→首字节→首解析事件分段；TTFT、首 chunk、token/s、1MB 响应、弱网、CONNECT 代理、取消延迟。现有仅轮级 TTFT≈13.2s 与 token/s。

---

## 8. 记忆 / 知识检索

### 8.1 链路

- 分块 `ReindexService.ts:82`→`TextChunker.ts:215`；本地 embedding token 精炼 `localEmbeddingTokenLimit.ts:41`→`tokenLimit.ts:119-140` 每块二分。
- Embedding `ReindexService.ts:130-144` 逐块串行；`EmbeddingService.ts:105` 单文本。
- 双写入库：主库 `knowledge.ts:563` + 索引库 `KnowledgeIndexStore.ts:254`。
- 查询 `KnowledgeSearchService.ts:327` → hybrid/vector/fts/keyword；向量 `SqliteVecDriver.search:69`，否则 JS 全表 `JsCosineDriver.ts:138`。
- 知识拉取式：选库只注入说明书 `knowledgeContextCore.ts:13`→`ideChatService.ts:22395-22420`；实际检索靠 `searchKnowledge.ts:103`。
- 记忆 push：`ideChatService.ts:6042`→`findRelevantMemories.ts:404,240`，线程内一次缓存 `:6267,17436`。

### 8.2 热点

- 同一 query 按知识库逐个重算 embedding `searchKnowledge.ts:128-149`，无缓存。
- 重索引不查已有向量 `ReindexService.ts:130-139`；`listExistingEmbeddingHashes` 未调用。
- 内容/向量双写主库+索引库。
- 每次查询全量载 items 10000 `KnowledgeSearchService.ts:405`。
- 索引异常回退全表 JS `KnowledgeSearchService.ts:177`。
- `rebuildMaterial` 循环内 `prepare` + 旧 unit `COUNT` N+1 `KnowledgeIndexStore.ts:287-331`；contentHash 每块两次。
- 记忆召回每次全文件读只取 frontmatter `memdir.ts:112-131`；写入整目录重扫。
- `getConsistency` 全 unit 载入 `KnowledgeIndexStore.ts:537-581`；`inspectAllUnhealthy` 全库全量 `KnowledgeIndexReconcileService.ts:162-185`。
- 知识库无 fs watcher；记忆 thread 缓存无 TTL。
- FTS 触发器 `MAX(fts_rowid)` 全表子查询 `KnowledgeIndexStore.ts:166-171` → 批量插入 O(N²)。
- `main.ts:846` `await KnowledgeStartupRecovery.run()` 在 backendReady 前；逐条 update N+1 `KnowledgeStartupRecovery.ts:26-58`。

### 8.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 批量 embedding（按 token 预算） | 索引 5-20× 量级 | 低 |
| P0 | 查询向量按模型缓存、多库共享 | 省 K-1 次调用 | 低 |
| P0 | FTS 改自增列/去 `MAX` 子查询 | 去 O(N²) | 中；需迁移 |
| P1 | 增量索引（现有 hash 跳过）；recovery 后置/批量；索引库缓存 LRU | 高 | 中 |
| P2 | 后台重建队列、分页搜索、记忆头读、知识库 watcher | 中 | 低-中 |

### 8.4 基准

1k/10k/100k chunks 冷/热查询 P95、索引耗时/体积；100MB 文档端到端；1k 文档写入；召回 P95；10/50 库连接内存；写→可召回陈旧窗口；FTS O(N²) 拐点；启动对账对 backendReady 的延迟。

---

## 9. 后台任务 / 子代理 / 异步等待

### 9.1 链路

- bash 后台：`raceJobSettlement` `ideChatService.ts:9572-9578` → `jobManager.register` `:9600` → `asyncJobManagerCore.ts:335-419` → settle `:422` → journal `:436` → `async_job_update` `chatRpc.ts:5164-5175` → 投递队列 `:477` → 串行 `processDeliveryQueue` `:505-562` → `YieldQueue` `ideAsyncJobs.ts:340-374,484-540` → `pumpFollowUps` `:829-891` → 新轮。
- 子代理：`TaskCreate` `ideChatService.ts:12801` → `waitForSpawnSlot` `:7471-7516`（maxDepth 3/maxConcurrency 4/预留 1）→ registry → 轮循环 → finish `subAgentCore.ts:360-379`。
- 知识库：`enqueueJob`→`setImmediate` `JobManager.ts:88-106` + 5s 轮询 `:113`，并发 3，指数退避。
- 并发：后台 job 15 `asyncJobManagerCore.ts:251`，超限回退前台 `:355-357`；worker 4/空闲 60s；shared 工具 10；filee 2。全 FIFO，无优先级。

### 9.2 问题

- `pendingDeliveries` 全局串行，单条失败退避 30s，压住所有线程 `:243-249,543-561`。
- 单消费者泵：队首等空闲，后续全等 `ideAsyncJobs.ts:861-863`。
- 无界：`pendingDeliveries`、`followUpQueue`、子代理任务只增不减、`knowledge_jobs` 无裁剪；`cleanupOldJobs` 无调用。
- `aiRuntime/job/JobManager` 仅手动 cleanup，无定时。
- 重复轮询：wait 50ms、队列 2s、drain 250ms×20、pump 300ms、派生 500ms、notify 200ms、知识库 1-3s。
- 子代理同 prompt 无去重；resume 新 id 全量重跑；结果全量 join；wait_agent 每次重算全量报告。
- 心跳 15s、复活阈值 60s、实调 300s 三处不一致；`deadlineAt` 仅展示，无定时 kill。
- 取消/重启有处理，但 `pendingDeliveries`/`followUpQueue`/`pumpBusy` 不落盘。

### 9.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 投递按线程隔离，消全局队头阻塞 | 跨线程延迟降 | 低-中；保“恰好一次” |
| P0 | 统一心跳/复活阈值；`knowledge_jobs` 定时裁剪+上限 | 防泄漏/误复活 | 低 |
| P0 | 子代理终态 TTL + snapshot 增量 | 防累积 | 低 |
| P1 | 优先级队列（取消>结果投递>派发）；批量通知；取消传播；子代理/bash 额度隔离 | 高 | 中 |
| P2 | 事件驱动替代 300/500/2000ms 轮询；CancellationToken 贯穿；队列深度埋点 | 中 | 中 |

### 9.4 基准

100/1000 任务提交；>5min 长任务；并发 4/16；取消传播延迟；超时 kill；100 job 重启恢复/重复投递；提交→结算 P50/P95、队头等待、投递延迟、队列深度、jobs/handles。

---

## 10. 横切结论

1. **搜索**：最大问题是“每键重复全量 + 无取消 + 全量渲染”，不是 rg 本身。
2. **Git**：最大放大是 diffPreviews 每 24 路径全仓 diff，以及 status 7-13 spawn/整包 JSON。
3. **编辑器**：最大问题是双读/多次整读与全 tab 对账，非 Monaco 单点。
4. **插件**：最大问题是每次会话全量注册与多次整目录 hash。
5. **浏览器**：最大问题是全树 AX 与不缩放 base64 截图，以及固定等待叠加。
6. **Provider**：最大问题是请求体重复 stringify 与 SSE 字符串 O(n²)，直接压 TTFT/吞吐。
7. **知识**：最大问题是串行 embedding、多库重复 query embedding、FTS O(N²) 与启动 recovery 阻塞。
8. **任务**：最大问题是全局串行投递导致跨线程队头阻塞与无界队列。

## 11. 未验证

- 所有毫秒/倍数均为静态估算，未跑真实基准。
- 未在 10 万文件、1GB Git 仓库、100MB diff、10 标签浏览器、100k chunks 知识库、1000 后台任务上实测。
- 未验证 Windows 文件系统、代理、弱网、LSP/浏览器真实超时交互。
- 未确认现有 `perfBudgetCore`、`omp-baseline-*` 是否覆盖这些模块；新增指标需 Wave 0 采集。
