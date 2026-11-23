# 58 - 第九期 IDE 运行效率与时效优化清单

> 前置：[56-第九期OMP同步清单](./56-第九期OMP同步清单.md)、[57-第九期Skills与MCP载入与自主发现安装设计](./57-第九期Skills与MCP载入与自主发现安装设计.md)。
> 证据：[omp-phase9-fifth-eight-track-performance.md](./evidence/omp-phase9-fifth-eight-track-performance.md)、[omp-phase9-sixth-eight-track-performance.md](./evidence/omp-phase9-sixth-eight-track-performance.md)、[omp-phase9-seventh-eight-track-performance.md](./evidence/omp-phase9-seventh-eight-track-performance.md)、[omp-phase9-eighth-ten-track-performance.md](./evidence/omp-phase9-eighth-ten-track-performance.md)。
> 状态：**探索与排序；不表示已实现**。除标注“实测”外，收益均为估算，必须先建基线。

---

## 1. 结论

1. 当前最贵的不是单点算法，而是**反复做全量工作**：整仓快照同步写、JSONL 每次全量解析、工作区多套遍历、技能/规则每轮扫描、工具/前缀每轮全量 hash、面板每帧重建全列表。
2. 首响延迟集中在**串行启动**与**首轮前组装**：backendReady 等后台恢复、renderer 水合阻塞首帧、LSP open 等 initialize、工具/技能/MCP 扫描串在发送前。
3. 时效问题集中在**失效粒度太粗**：工作区写后整根丢弃、watcher 不保留路径、LSP 固定 300ms+1200ms 延迟、30s/60s TTL 造成陈旧窗口。
4. 最大低风险收益：`agent.json` 单读、日志尾读、logger 短路、timer unref、daemon token 缓存、图片懒加载、稳定 key、trace 增量。
5. 最大结构收益：快照/JSONL 增量持久化、工作区单源索引+子树失效、前缀指纹复用、流式面板隔离、LSP 请求取消/合帧。
6. 先做 Wave 0 测量，再做 Wave 1 低风险快赢，最后做 Wave 2 结构改造；不要直接上大重构。

---

## 2. 现有基线锚点

| 指标 | 现有值/状态 | 来源 |
|---|---|---|
| 每轮 assemble | 约 820-896ms | `ide-kernel-latency-cache.md` |
| tokenize prefix | 约 132ms | 同上 |
| `send.persistUser` | 约 189ms | 同上 |
| provider TTFT | 约 13.2s（应用侧之外） | 同上 |
| prefix cache hitRate | 工具/前缀不稳时可 98%→12% | 同上 |
| 冷启动/窗口可见 | 无归档基线 | 缺口 |
| 工作区索引 | 无 1k/10k/100k 基线 | 缺口 |
| LSP 首诊断/补全 | 无 P50/P95 基线 | 缺口 |
| RPC P50/P95 | 无分路由基线 | 缺口 |
| 流式帧/long task | 仅 DEV 长任务观察 | 缺口 |
| 主进程 heap/handles | 无基线 | 缺口 |

---

## 3. P0：先做，收益高/风险可控

| # | 维度 | 改动 | 预期收益 | 时效 | 风险 | 举证 |
|---|---|---|---|---|---|---|
| P0-01 | 启动 | backendReady 与 knowledge/job/recovery 拆分，Express 起来即 ready（`main.ts:894` 提前，`835-891` 后台） | 首屏少等数百 ms~秒级 | 高 | 中 | window-visible/first-paint |
| P0-02 | 启动 | `ideEntry` 偏好水合背景化，不阻塞 App 渲染（`ideEntry.tsx:128`） | 首帧与 backend 解耦 | 高 | 低-中 | first-paint/first-input |
| P0-03 | 启动 | `ready-to-show` 先 `show()` 再处理 argv/队列；legacy thread 迁移后置（`main.ts:706-739,772-786`） | 窗口可见提前 | 高 | 低 | window-visible |
| P0-04 | 每轮 | 快照持久化改增量/异步，去 100ms 全量写；JSONL 只写变更线程（`chatRpc.ts:2039-2053,1042`） | -150ms/轮量级 | 高 | 中 | persist P95、崩溃注入 |
| P0-05 | 每轮 | `.yuna/agent.json` 单读单解析（`ideChatService.ts:5717,5751`） | -10~30ms | 中 | 低 | 调用计数 |
| P0-06 | 会话 | `syncSnapshotToJsonl`/`appendMessageEntry` 去全量读，改索引+批量 append（`sessionStoreCore.ts:891,854`） | 写放大降 1-2 个数量级 | 高 | 中-高 | 1k/10k/50k 消息追加 |
| P0-07 | 会话 | 快照按线程分片，取消整仓 stringify（`chatRpc.ts:2039-2052`） | 消除流式卡顿 | 高 | 中 | 流式帧/persist |
| P0-08 | 工作区 | 枚举单源化：`listFiles`/符号搜索/glob/find/多根走索引（`workspaceFileListCore.ts:19`） | 消除 3-5 次全树 | 高 | 中 | readdir 次数/冷构建 |
| P0-09 | 工作区 | watcher 保留路径，子树级失效，合并工作区/LSP 两套 watcher（`workspaceFsWatcher.ts:93-105`） | 写后 3 次全树→1 次局部 | 高 | 中 | 写后重走目录数/陈旧窗口 |
| P0-10 | LSP | didChange 增量或 ≥150ms 合并；completion/hover 传 token 并按 uri+pos 取消（`lspDocumentSync.ts:32`、`lspProviders.ts:146`） | 降主进程 CPU/乱序覆盖 | 高 | 中 | 1MB 文件 CPU、补全 P95 |
| P0-11 | LSP | open 不等 initialize，就绪后 replay didOpen（`lspSessionDocumentSync.ts:62`） | 首响减数百 ms~秒级 | 高 | 中 | docOpen→首批 marker |
| P0-12 | IPC | 日志尾读替代整文件同步读（`daemonLogStore.ts:67`、`logs/query.ts:20`） | 25MiB→64KB | 高 | 低 | 日志打开 P95 |
| P0-13 | 渲染 | live assistant 独立订阅；历史行按消息 id/引用 memo；流式不重建全列表（`AgentChatPanel.tsx:534-645`） | 流式重渲染大幅下降 | 高 | 中 | p95 frame/long task |
| P0-14 | 渲染 | 滚动测量只在布局变化时算，缓存内容底，去每帧 `querySelectorAll`（`useMessagesScroll.ts:86-108`） | 去强制同步布局 | 高 | 中 | layout 次数/滚动 FPS |
| P0-15 | 资源 | trace 增量追加+保留上限（`TraceStorageService.ts:214`） | 消除全量读改写 | 高 | 中 | trace 写 P95/IO |
| P0-16 | 资源 | process-registry 异步批量写（`codeCliAcp/process-registry.ts:57`） | 消除 spawn 同步阻塞 | 中 | 低-中 | spawn P95 |
| P0-17 | 资源 | logger 按等级短路、工具结果摘要化、debug 默认关（`logger.ts:74,311`） | 热路径 CPU 下降 | 中 | 低 | 日志吞吐/CPU |
| P0-18 | 资源 | JobManager 定时 cleanup、timer unref、cache 上限（`JobManager.ts:259`、`sync/provider.ts:97`） | 防泄漏 | 中 | 低 | jobs/handles/heap |

---

## 4. P1：结构优化

| # | 维度 | 改动 | 预期收益 | 风险 |
|---|---|---|---|---|
| P1-01 | 启动 | daemon/Gateway/LSP/托盘扫描改空闲/首次使用 | 冷启动 IO/子进程下降 | 低-中 |
| P1-02 | 启动 | 路由按组懒注册 | 主进程模块求值/内存下降 | 中-高 |
| P1-03 | 启动 | 配置单例化+异步读（`preload.ts:105`、`settingsRpc.ts:164`） | 多窗口线性成本消除 | 低 |
| P1-04 | 每轮 | 技能/规则扫描 TTL+mtime 缓存，写后失效 | -20~60ms | 中 |
| P1-05 | 每轮 | 前缀指纹按 toolsRevision 复用，避免每轮全量 hash | -50~150ms，护 prefix cache | 中 |
| P1-06 | 每轮 | tokenizer 大文本分片缓存 + worker；历史计量合并一次 | 降重复 CPU | 中 |
| P1-07 | 工作区 | gitignore 级联复用/并行判定 | 10 万文件去约 20 万次串行 await | 中 |
| P1-08 | 工作区 | 索引快照落盘（路径+mtime+gitignore 指纹） | 冷启动秒开 | 中 |
| P1-09 | 工作区 | 树摘要/搜索增量索引，写后失效 | 大仓 quickOpen/find 提升 | 中 |
| P1-10 | LSP | 进程级 inotify 预算 + ENOSPC 回收 | 防 watcher 崩溃 | 中 |
| P1-11 | LSP | 对账按 mtime/size 跳过整文件读；completeness 下 worker | 降 IO/CPU | 中 |
| P1-12 | LSP | DAP 断点增量、变量并行+分页、exit grace | DAP 响应提升 | 中 |
| P1-13 | IPC | daemon 事件批量合并 + 单次解析复用 | 吞吐↑ | 中 |
| P1-14 | IPC | token/端点缓存、ack 合并 | 每请求少 1-2 次磁盘 | 低 |
| P1-15 | IPC | tunnel 背压 + 可配帧上限 | 防断链/内存涨 | 低 |
| P1-16 | 会话 | usage 改 append-only journal | 降全量重写 | 低-中 |
| P1-17 | 会话 | 去掉 `raw` 双份落盘，压缩约 50% 体积 | 降 IO/内存 | 中 |
| P1-18 | 会话 | 压缩预算一次扫描复算；归档检索加 `(threadId, at)` 索引 | 中 | 中 |
| P1-19 | 渲染 | 列表虚拟化或 `content-visibility:auto`；稳定 key | 长会话/工具结果 | 中 |
| P1-20 | 渲染 | Markdown/diff/Shiki worker 或闭合块增量 | 大代码块 | 中 |
| P1-21 | 渲染 | 终端 pane 常驻隐藏+写合并；图片懒加载 | 切换/大输出 | 低-中 |
| P1-22 | 资源 | activityTail 精确区间读；TraceSpanStore 索引查询 | 降 IO | 中 |
| P1-23 | 资源 | Shiki 分批/worker+行数上限；knowledge 轮询改推送/失焦暂停 | 降卡顿/空转 | 中 |

---

## 5. P2：后续与治理

- 路由全量常驻改按需加载；内置 MCP 连接后置。
- 多根工作区共享索引、realpath 去重、忽略集单一常量、路径规范统一。
- 终端双实现合并；SFTP 临时文件+rename、拒绝目录/symlink/FIFO。
- 后台压缩队列、历史分页/游标加载、GC 常驻定时、FTS 分段合并。
- 事件扇出按窗口订阅裁剪；大文本原始字节端点；线程列表版本号增量。
- 设置 context 拆片、线程排序延迟/后台、动画削减、`will-change` 收敛。
- LSP daemon 复用；DAP 会话复用；搜索索引前缀/倒排。
- 补启动/LSP/索引/heap/handles/RPC P95 埋点与看门狗。

---

## 6. 实施波次

### Wave 0：测量与门禁

1. 启动基线：冷启 5 次+热启 5 次，采 window-visible、first-paint、first-input、backend-ready、daemon-ready、worker-ready。
2. 每轮基线：assemble、prepareStep、tokenize、persist、prefix hash、技能/规则扫描。
3. 工作区基线：1k/10k/100k 文件，冷构建/warm/写后重走/quickOpen/symbol。
4. LSP 基线：docOpen→首批 marker、保存→诊断、补全 P95、1MB 文件 CPU。
5. IPC 基线：RPC P50/P95、事件吞吐、1MiB/10MiB payload、100 并发。
6. 会话基线：1k/10k/50k 消息追加、100MB 加载/恢复/压缩。
7. 渲染基线：1k/10k 消息切换、10MB 流式、5k 行代码块、100 工具结果、面板/终端切换。
8. 资源基线：main/renderer heap、handles、event-loop delay、longtask。

产出：`docs/omp1期/evidence/omp-phase9-perf-baseline-*.json`；未测项标 `skipped`。

### Wave 1：低风险快赢

`P0-02/03/05/12/14/16/17/18`、`P1-03/13/14/15/19/21`。

目标：不改变核心数据格式，先降首帧、日志、IPC、渲染与资源泄漏。

### Wave 2：每轮与工作区

`P0-04/08/09`、`P1-04/05/06/07/08/09`。

目标：把每轮固定开销与写后重走降下来；必须保留旧路径开关。

### Wave 3：会话与流式

`P0-06/07/13`、`P1-16/17/18/20`。

目标：解决快照/JSONL O(N²) 与流式全列表重建；需要迁移与回滚方案。

### Wave 4：LSP/DAP 与结构

`P0-10/11`、`P1-10/11/12`、P2 路由懒注册/索引持久化。

目标：首响、补全、诊断与 watcher 稳定性；最后做路由/大重构。

---

## 7. 验收预算（待基线校准）

| 指标 | 目标 |
|---|---|
| window-visible | ≤2.0s |
| IDE first-paint | ≤2.5s |
| first-input | ≤2.5s |
| daemon-ready | ≤2.0s |
| worker-ready | ≤1.5s（首次触发） |
| 本地组装 first-token | ≤1.0s；provider TTFT 单列 |
| assemble | 较基线下降 ≥30% |
| tokenize prefix | ≤30ms |
| persist | 较基线下降 ≥80% |
| 工作区 10k 文件冷构建 | 待基线；warm 命中 ≤50ms |
| 写后陈旧窗口 | ≤500ms |
| LSP 保存→诊断 | ≤1.5s |
| LSP 补全 P95 | ≤300ms |
| RPC P50/P95 | <30ms/<120ms（本地回环） |
| 流式帧 | p95<16.7ms，无 >100ms long task |
| 10k 消息切换首屏 | <200ms |
| 5k 行代码块展开 | <100ms |
| 面板切换 | <100ms 且终端不重连 |
| 会话 100MB 加载 | 待基线；不得高于现有 |
| 内存/句柄 | 无持续增长；阈值告警 |

---

## 8. 风险与待确认

1. 快照/JSONL 改增量涉及崩溃恢复与迁移，必须先做崩溃注入与回滚开关。
2. 工作区单源索引会改变符号搜索 400/5000 截断语义，需产品确认。
3. watcher 子树失效需要新的缓存分段结构，Windows 大小写/符号链接需专项测试。
4. LSP didChange 增量依赖各 server 的行偏移能力，需按 server 能力降级为全文合并。
5. 渲染虚拟化会影响滚动锚点、查找、复制、展开，需要交互回归。
6. Agent Plugins/Skills/MCP 缓存加 TTL 会引入陈旧窗口，需写后失效与手动刷新。
7. 预算目标为初始建议，必须由 Wave 0 基线校准；不得用估算回填。
8. 是否允许为了首屏延后 daemon/LSP/托盘扫描，需要确认首轮功能体验。

---

## 9. 第六轮：其他功能模块补充

> 证据：[omp-phase9-sixth-eight-track-performance.md](./evidence/omp-phase9-sixth-eight-track-performance.md)。本轮只列前五轮未覆盖的模块。

### 9.1 新增 P0

| 编号 | 模块 | 改动 | 预期收益 | 风险 |
|---|---|---|---|---|
| P0-S1 | 搜索 | quickOpen/符号/@ 加 AbortController + 单飞 | 消重复 50k 扫描/stat | 低 |
| P0-S2 | 搜索 | 搜索历史移到防抖后；`replacement` 不进搜索 inputs | 每键少一次写盘/误重搜 | 低 |
| P0-S3 | 搜索 | 主进程 SSE 8-16ms 合批 + 背压 | 20k write→数百 | 低-中 |
| P0-S4 | 搜索 | 渲染改增量节点，不再 16ms 全量 snapshot | 降 GC/长任务 | 中 |
| P0-G1 | Git | status+分支+sync+repoState 单次聚合 | 7-13→3 spawn | 低 |
| P0-G2 | Git | diffPreviews 按路径/可见行请求，不再每 24 路径全仓 diff | O(N)→O(1) | 中 |
| P0-G3 | Git | status 响应瘦身+分页，去 `entries/lines/pathStatus` 冗余 | IPC/JSON 降一个量级 | 中 |
| P0-E1 | 编辑器 | 首开单读；对账用 mtime+size 短路 | 省 1 次开+2/N 次读 | 低 |
| P0-E2 | 编辑器 | 写盘临时文件+rename+fsync；encoding 透传 | 修截断、省一次整读 | 低-中 |
| P0-E3 | 编辑器 | watcher 带路径，按 tab 精确对账 | 事件成本 N→1 | 中 |
| P0-PL1 | 插件 | 三处清单扫描合并为一次快照；`statPath` 注册表缓存 | 去重复 parse/RPC/重读 | 低-中 |
| P0-PL2 | 插件 | 整目录 hash 改 mtime+size 指纹 | 省每插件全量读 | 低-中 |
| P0-B1 | 浏览器 | 截图统一缩放/格式/字节上限，必要时只回缩略图 | token/IPC/渲染降 | 中 |
| P0-B2 | 浏览器 | AX 按主帧/深度/节点预算后序列化 | 大页面 12s→百 ms 量级 | 中 |
| P0-PR1 | Provider | 移除 Responses 每轮 `JSON.stringify(tools)` 日志；工具参数改 chunk 数组 join | 降每轮 CPU/去 O(n²) | 低 |
| P0-PR2 | Provider | SSE 取消显式 `reader.cancel()` | 取消更快 | 低 |
| P0-K1 | 知识 | 批量 embedding（按 token 预算） | 索引 5-20× 量级 | 低 |
| P0-K2 | 知识 | 查询向量按模型缓存、多库共享 | 省 K-1 次调用 | 低 |
| P0-K3 | 知识 | FTS 改自增列/去 `MAX` 子查询；recovery 后置 | 去 O(N²)、降冷启 | 中 |
| P0-J1 | 任务 | 投递按线程隔离，消全局队头阻塞 | 跨线程延迟降 | 低-中 |
| P0-J2 | 任务 | 统一心跳/复活阈值；`knowledge_jobs` 定时裁剪+上限 | 防泄漏/误复活 | 低 |

### 9.2 新增 P1

- 搜索：打分移 worker、符号走索引+并发 stat、索引快照落盘、结果分页/截断提示。
- Git：status/diff/log 解析下 worker、diff 虚拟化、log 游标分页、去 `--shortstat` 默认、spawn 复用。
- 编辑器：Shiki/quickDiff/diff worker 或增量、大文件只读流式、diff 按路径缓存、autosave+崩溃备份。
- 插件：按需注册/懒挂载、宿主复用、缓存键加 mtime/真实根、hooks 配置快照。
- 浏览器：Edge per-tab busy、relay 事件合并/分片上限、Playwright 接 AbortSignal、等待策略统一。
- Provider：body 序列化下沉/复用、多 Key 只改头、Responses 请求压缩、连接层 headers 30-60s。
- 知识：增量索引、recovery 批量/后置、索引库缓存 LRU、记忆头读、知识库 watcher。
- 任务：优先级队列、批量通知、取消传播、子代理/bash 额度隔离、队列深度埋点。

### 9.3 加入波次

- Wave 1 追加：`P0-S1/S2`、`P0-G1`、`P0-E1/E2`、`P0-PR1/PR2`、`P0-J2`。
- Wave 2 追加：`P0-S3/S4`、`P0-G2/G3`、`P0-PL1/PL2`、`P0-K1/K2/K3`、`P0-J1`。
- Wave 3 追加：`P0-B1/B2`、搜索 worker/索引、Git 后台解析、知识增量索引、任务优先级。
- Wave 4 追加：浏览器等待/取消、Provider 连接层、插件懒激活、编辑器大文件流式。

### 9.4 必须新增的基准

- 搜索：10k/100k 文件、单字符/常用词/正则、连续 10 键、10k 结果。
- Git：10k 变更、1GB 仓库、100MB diff、1000 提交、blame 10k 行。
- 编辑器：1/10/100MB 文件、保存 P95、5k 行 diff、外部修改陈旧窗口。
- 插件：50/200 插件冷/热启、安装 hash 次数、激活 1/全部。
- 浏览器：打开/点击/输入/截图/AX、10 标签、慢网。
- Provider：请求→headers→首字节→首解析事件、1MB 响应、弱网、取消延迟。
- 知识：1k/10k/100k chunks、100MB 文档、1k 文档写入、10/50 库。
- 任务：100/1000 任务、长任务、并发 4/16、取消/超时/重启。

## 10. 第七轮：其他功能模块补充

> 证据：[omp-phase9-seventh-eight-track-performance.md](./evidence/omp-phase9-seventh-eight-track-performance.md)。本轮覆盖工具、编辑/AST、Shell/构建、Web、媒体、设置、下载/更新、DB。

### 10.1 新增 P0

| 编号 | 模块 | 改动 | 预期收益 | 风险 |
|---|---|---|---|---|
| P0-T1 | 工具 | 审批记忆键按 tool+args 摘要缓存并前置短路 | 减少重复审批等待 | 低 |
| P0-T2 | 工具 | `tool_call/tool_progress/tool_result` 同帧合批 | IPC/渲染降 | 低 |
| P0-T3 | 工具 | IDE execute 补统一 60s/可配超时竞速 | 防长工具挂死 | 低 |
| P0-T4 | 工具 | 结果截断口径单点化，去 100k→40k→4k 重复扫描 | CPU/内存降 | 低-中 |
| P0-ED1 | 编辑 | 编辑结果不等 LSP，轮末 flush | 省 0.3s~数秒 | 诊断延迟 |
| P0-ED2 | 编辑 | 语法守卫按区间/worker，不全量 transpile | 10k 行省数百 ms~秒 | 行号漂移/误报 |
| P0-ED3 | 编辑 | 模糊匹配首行/唯一 token 预筛 | 10k 行 5-50× 量级 | 召回下降 |
| P0-ED4 | 编辑 | 快照复用已读 buffer，持久化增量/批量 | 省整读+全 store 写 | 崩溃恢复口径 |
| P0-ED5 | 编辑 | magic diff 用编辑区间生成 hunk；LCS 降阈值/worker | 降 CPU/内存 | 中 |
| P0-SH1 | Shell | 输出 chunk 级 `onUpdate`+行缓冲 | 长构建可见/可取消 | token 限流 |
| P0-SH2 | Shell | spill 超阈值才开写、异步流 | 去每命令全量写 | 崩溃丢尾 |
| P0-SH3 | Shell | 分片真正并行/复用 Jest 进程 | 1k 文件数倍 | 资源上限 |
| P0-SH4 | Shell | 接线 minimizer | 上下文降数量级 | 误删报错 |
| P0-W1 | Web | 正文提取下 worker/utilityProcess，复用流式提取 | 解除主进程卡顿 | 序列化/回退 |
| P0-M1 | 媒体 | 附件按 sha256+mtime+provider 缓存 dataUrl | 每轮 O(N×编码)→O(1) | LRU/失效 |
| P0-M2 | 媒体 | 图片/语音推理下沉 worker | 主进程不卡 | 回收 |
| P0-M3 | 媒体 | TTS 帧级 SSE+背压+abort ffmpeg | 首包 1.5-4s→<1.2s | 拼接连续性 |
| P0-M4 | 媒体 | STT 分段/取消/最终优先；预览滑窗 | 最终延迟可控 | 转写拼接 |
| P0-SET1 | 设置 | 去读盘重解析，单例内存+mtime 缓存 | 每次写门禁 -5~20ms | 低 |
| P0-SET2 | 设置 | `settings:get` 单飞+按域版本快照 | 设置页 -50~200ms | 低 |
| P0-SET3 | 设置 | 一次 set 只发一条变更（带域集合） | 15×→1× | 中 |
| P0-SET4 | 设置 | catalog 拆独立 store/文件 | 写放大 -80% | 中 |
| P0-D1 | 下载 | 摘要/复制移 worker/异步 | 主线程卡顿降 | 低 |
| P0-D2 | 下载 | 进度上报 ~100-250ms 节流 | IPC/CPU 降 | 低 |
| P0-D3 | 下载 | 修复续传：catch 不删 `.part` | 慢网可续 | 残留 TTL |
| P0-D4 | 下载 | zip 流式解包 + worker | 大包不 OOM | 低 |
| P0-DB1 | DB | 主库 WAL+NORMAL+busy_timeout | 减写阻塞/BUSY | 低 |
| P0-DB2 | DB | usage 改 append-only journal+rollup | 写放大降 1-2 个量级 | 中 |
| P0-DB3 | DB | 列表去重复 count、keyset 分页 | 去双查询/offset 扫描 | 中 |

### 10.2 新增 P1

- 工具：schema 按 toolsRevision 缓存；`serialize()` 增量；spill 异步批量；结果懒摘要；审批超时统一。
- 编辑：批量多文件写合并 LSP/Git 刷新；AST/Levenshtein/LCS worker；formatter 后置；按路径子树失效。
- Shell：Windows Job Object；统一 launch/直接 spawn；按行解码；后台投递按线程。
- Web：按 host 复用 pinned Agent；统一抓取缓存+条件请求；单一总 deadline；429 Retry-After；批量并发≈4。
- 媒体：缩略图 sharp worker+缓存；附件去重；GC 引用索引；OpenClaw 预览 Range。
- 设置：作用域批量写一次落盘+一次 reload；Map 预建+虚拟化；catalog 增量；schema 按 revision 缓存。
- 下载：批量解包/并发安装；后台安装/重试；磁盘预检；镜像择优。
- DB：批量写/事务化；补 scheduled/video/skill 索引；plugin JSON 拆行；TraceSpanStore 索引化；有界缓存。

### 10.3 加入波次

- Wave 1 追加：`P0-T1/T2/T3`、`P0-ED1`、`P0-SH2`、`P0-SET1/SET2`、`P0-D2/D3`、`P0-DB1`。
- Wave 2 追加：`P0-T4`、`P0-ED2/ED3/ED4`、`P0-SH1/SH3/SH4`、`P0-W1`、`P0-SET3/SET4`、`P0-D1/D4`、`P0-DB2/DB3`。
- Wave 3 追加：`P0-M1/M2/M3/M4`、编辑 worker/批量、Web 缓存/连接复用、设置 catalog、下载后台安装。
- Wave 4 追加：DB 索引/迁移、媒体 GC/缩略图、Shell Job Object、工具懒摘要。

### 10.4 必须新增的基准

- 工具：单工具 P50/P95、100 并发、1MB 结果、审批往返、事件吞吐、10MB 输出。
- 编辑：1k/10k/100k 行 exact/fuzzy/magic/guard、100 文件、100 处 replace_all、回滚、跨线程同文件。
- Shell：1MB/100MB 输出、10 并发、取消延迟、超时尾丢失、Windows 进程树、1k 测试分片。
- Web：1MB 页面提取、10 URL、慢网、重定向、二进制/PDF。
- 媒体：10MB 图、100MB PDF、1h 音频、TTS 首包、STT 10s 语段。
- 设置：冷/热读取、1000 模型、10 窗口、1k 迁移、单域/全量广播。
- 下载：100MB/1GB 包、续传 50%、慢网、校验、安装/回滚、进度事件/s。
- DB：1k/100k 行、批量 1k 写、复杂 join/LIKE、并发 10/100、冷/热缓存。

## 11. 最终轮：多窗口、输入、主题、事件、远程、导出、Forge、缓存、并发、文件系统

> 证据：[omp-phase9-eighth-ten-track-performance.md](./evidence/omp-phase9-eighth-ten-track-performance.md)。本轮后停止新增功能模块扫描。

### 11.1 新增 P0

| 编号 | 模块 | 改动 | 预期收益 | 风险 |
|---|---|---|---|---|
| P0-WIN1 | 多窗口 | 设置 set 合并为一条带域集合+winIds 广播，接收端按版本/patch 应用 | 消 N×15 全量 get | 漏窗/漏外部改 |
| P0-WIN2 | 多窗口 | preload/store 主进程单例；focus 对账改 mtime 增量；布局/终端/MRU 窗口级合并写 | 消重复 IO/同根覆盖 | 低-中 |
| P0-IME1 | 输入 | QuickOpen/搜索历史/群聊/审批/OpenClaw 全量补 IME 门控 | 修误发送/误打开 | 低 |
| P0-IME2 | 输入 | composer 状态下沉+计量防抖；QuickOpen 小写索引/命令虚拟化/请求取消；终端热键 revision 缓存 | 去每键全壳渲染 | 中 |
| P0-TH1 | 主题 | 默认语言单包内联、另一语言动态 import；12 个 observer 合并；antd 主题更新节流 | 首屏少 ~827KB、主题不卡 | 低-中 |
| P0-EVT1 | 事件 | 广播中心 topic→winId 订阅表，按订阅发送 | 10 窗扇出降一个量级 | 订阅生命周期 |
| P0-EVT2 | 事件 | 聊天/工具同帧 delta+tool 合并一次 send，终态立即 | IPC 降数量级 | 顺序/终态 |
| P0-EVT3 | 事件 | 下载进度 100-250ms 节流+增量补丁 | IPC/UI 降 | 平滑度 |
| P0-REM1 | 远程 | 远程搜索单条 `rg/find` exec 或实现 `enumerate` | 10k 目录从不可用→一次 RTT | 远端无 rg/转义 |
| P0-REM2 | 远程 | 每操作 15-30s 超时+可取消 channel，abort 不杀共享连接 | 防挂死/连带中断 | 取消隔离 |
| P0-REM3 | 远程 | 写前 mtime/size 校验 + temp+rename + 冲突提示；Unix 默认 ControlMaster | 防覆盖、省握手 | 兼容/权限 |
| P0-EXP1 | 导出 | 归档流式化+worker 压缩/摘要；blob 异步流读 | 消整读/主进程阻塞 | 格式兼容/回滚 |
| P0-EXP2 | ACP | stdout pause/stdin drain/队列上限/8-16ms update 合帧 | 防内存涨/UI 卡 | 顺序/seq |
| P0-FRG1 | Forge | diff 流式落临时/64MB 缓冲，超限纳入文件级回退 | 10k 文件 PR 可用 | 内存/磁盘 |
| P0-FRG2 | Forge | diff 解析+SQLite 写移 worker；同 PR 按 head SHA 一次快照+单飞 | 主进程不卡、4→1 抓取 | 序列化/陈旧 |
| P0-CACHE1 | 缓存 | CacheRegistry+全局预算；封顶 sessionEntries/statsQuery/symbol/recentByThread；merge walk/scan | 消 300MiB+ 叠加/无界 | 改造面广 |
| P0-CONC1 | 并发 | 统一并发治理器，interactive/background 分层令牌，包住 rg/Git/遍历/下载/LSP | 消总超载 | 误伤吞吐，需开关 |
| P0-FS1 | 文件系统 | 统一 fs 写层接 atomicFile，补 EBUSY/ENOTEMPTY/ENOSPC+杀软退避 | 消半写/保存失败 | 同步 ≤20ms |
| P0-FS2 | 文件系统 | `resolveInRoot` 加 realpath/UNC/大小写规范化，统一 rename 校验 | 堵 junction 逃逸 | 合法外链白名单 |
| P0-FS3 | 文件系统 | watcher 最大等待（1s 强制 flush）+错误重建；合并工作区/LSP 同根 | 防饥饿/丢失 | 刷新频率 |

### 11.2 新增 P1

- 多窗口：MCP/扩展/线程/布局恢复延到可见/首用；布局双键；隐藏窗后台节流；per-window 投影。
- 输入：稳定 handler+单一 window 派发器；键表 Map+冲突检测；扩展命令 TTL；统一命令注册中心。
- 主题：主题变量单一来源/预编译 CSS；拆 index.css、削减 color-mix；chromeCore 拆分；字体 preload。
- 事件：设置广播带域集合+版本；EventBus 预览惰性/采样；线程总线清理；审批幂等；增量快照/背压。
- 远程：stat+read 合并、目录批量 stat、fastGet、config/私钥 mtime 缓存；流式/压缩；重连状态机；统一连接池。
- 导出/ACP：流式 md/json/html；增量导入 v2；分块上传；ACP 预热池/订阅裁剪；导入去重/staging 回滚。
- Forge：批量 GraphQL/评论分页/miss 单飞/列表短 TTL/forgeCache 接线；ETag；GitHub host 信任门。
- 缓存：LRU O(1) 淘汰；mtime/内容版本键；写后失效总线；索引快照落盘；daemon/worker 共享契约。
- 并发：优先级（cancel>结果投递>交互>后台）+ CancellationToken 全链+队列有界；event-loop/heap 自适应降载。
- 文件系统：canonical path 单一模块；编码缓存 mtime+size；预览流式；错误码统一；网络盘降级/长路径。

### 11.3 加入波次与停止扫描

- Wave 1 追加：`P0-WIN1`、`P0-IME1`、`P0-TH1`、`P0-EVT2`、`P0-EVT3`、`P0-FS1`。
- Wave 2 追加：`P0-WIN2`、`P0-IME2`、`P0-EVT1`、`P0-CACHE1`、`P0-CONC1`、`P0-FS2`、`P0-FS3`。
- Wave 3 追加：`P0-REM1/REM2/REM3`、`P0-EXP1/EXP2`、`P0-FRG1/FRG2`。
- Wave 4 追加：远程连接池/流式、Forge GraphQL/ETag、缓存共享层、并发优先级、网络盘/长路径。
- 本轮后停止新增功能模块扫描；后续只做 Wave 0 基线、P0 实施与验收。
- 未覆盖低频项：WSL/容器工作区 UI、远程 LSP、协作/多人、企业策略、自动研究；不纳入本轮继续扫描。

### 11.4 最终轮基准

- 多窗口：3/10 窗同根/异根，window-visible、RSS/handles、settings:get 次数、广播→应用 P95、隐藏窗 CPU。
- 输入：100 键×5 轮、中文 IME、10k 命令、终端回显。
- 主题：冷启含 i18n/CSS、主题切换 long task/getComputedStyle、语言切换、10k 节点更新。
- 事件：1000 事件/s 单窗/10 窗、下载/终端/任务风暴。
- 远程：100/300ms RTT 读 10KB/写 1MiB/读 10MB/列 10k/断线。
- 导出/ACP：100MB 会话、1GB 附件、ACP 5k 帧/stop。
- Forge：100 PR、10k 文件 diff、1000 评论、限流。
- 缓存：10k 条目、100MB 超预算、写后失效、跨进程命中、双窗口并发写。
- 并发：100 混合并发、长任务、取消/残留。
- 文件系统：10k/100k walk、>260 字符、junction/UNC/大小写、SMB、杀软、编码矩阵。

## 12. 证据索引

- [omp-phase9-fifth-eight-track-performance.md](./evidence/omp-phase9-fifth-eight-track-performance.md)：8 路热点、file:line、优化项与基准建议。
- [omp-phase9-sixth-eight-track-performance.md](./evidence/omp-phase9-sixth-eight-track-performance.md)：搜索/Git/编辑器/插件/浏览器/Provider/知识/任务八路补充。
- [omp-phase9-seventh-eight-track-performance.md](./evidence/omp-phase9-seventh-eight-track-performance.md)：工具/编辑/Shell/Web/媒体/设置/下载/DB 八路补充。
- [omp-phase9-eighth-ten-track-performance.md](./evidence/omp-phase9-eighth-ten-track-performance.md)：多窗口/输入/主题/事件/远程/导出/Forge/缓存/并发/文件系统十路补充。
- [ide-kernel-latency-cache.md](./evidence/ide-kernel-latency-cache.md)：assemble/tokenize/persist/TTFT 现有锚点。
- [omp-baseline-after-x4.json](./evidence/omp-baseline-after-x4.json)：现有 turn/TTFT/缓存基线。
- [omp-c8-cache-compaction.json](./evidence/omp-c8-cache-compaction.json)：压缩/缓存场景。
- [56-第九期OMP同步清单](./56-第九期OMP同步清单.md)：P9-05/P9-06/P9-10/P9-19 等已有登记。
