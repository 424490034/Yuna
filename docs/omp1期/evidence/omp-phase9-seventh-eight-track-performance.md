# 第九期第七轮八路探索：工具、编辑、构建、Web、媒体、配置、更新、DB

> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 时间：2026-11-23。
> 方式：8 路只读并行；不做修改、不启动应用、不跑压测。
> 口径：`file:line` 为静态定位；毫秒/倍数均为估算，必须由 Wave 0 基线校准。
> 前置：[58-第九期IDE运行效率与时效优化清单](../58-第九期IDE运行效率与时效优化清单.md)、第五/第六轮性能证据。

---

## 1. 八路任务与主结论

| 探索线 | 主结论 | 最高优先级 |
|---|---|---|
| 工具执行/审批 | 每调用全量 schema 规整、整轮序列化、事件无合批、结果多层截断、审批超时三套 | 审批快速路径、事件合批、统一超时、截断单点化 |
| 编辑/AST/补丁 | 同步整读≥3 次、2 次全文哈希、transpile、模糊匹配 20 万次、LCS DP、快照全量重写、等 LSP | 不等 LSP、AST worker、模糊预筛、快照增量 |
| 测试/构建/Shell | 输出退出才回、spill 每 chunk 同步写、无 Job Object、分片串行、minimizer 未接线 | 增量输出、异步 spill、并行分片、接线 minimizer |
| Web 抓取/搜索 | 2 次完整 DOM + 多轮正则在主进程；缓存弱；超时叠乘；无 robots/PDF 分支 | 提取下 worker、连接复用、缓存、总 deadline |
| 媒体/附件/语音 | 上传 base64、每轮重编码、TTS 整段合成、STT 累计预览 O(n²)、预览无 Range | 附件缓存、worker、TTS 分块、STT 最终优先 |
| 设置/模型目录 | 设置页 27 次 `settings:get`；整根重写；catalog 同根；每次 get 迁移；15 域广播 | 单例/mtime、单次 get、单广播、catalog 拆分 |
| 下载/更新/安装 | HTTP 续传错误即删分片；无重试/磁盘预检；zip 整包入内存；同步摘要/复制 | worker 摘要、进度节流、修续传、流式解包 |
| DB/DAO/缓存 | 主库无 WAL/busy_timeout；usage 全量快照；count+list/深 offset；无界缓存 | WAL、usage journal、keyset、索引、有界缓存 |

---

## 2. 工具执行与审批

### 2.1 链路

- 流解析：SSE 工具参数 O(n²) 拼接 `nativeSseParser.ts:441`；part→args `JSON.parse` `chatStreamAdapter.ts:137-152`。
- 登记：`pushTool` `ideChatService.ts:24339`；事件再 `JSON.stringify(args)` `:24337`；整轮序列化 `:24355`。
- 校验：Responses 每工具递归预检 `nativeResponsesRequestBody.ts:320`；修复路径可能再走一次模型 `messageBuilder.ts:364-366`。
- 审批：规则引擎 `toolPermissionRuleEngine.ts:160-183`（args stringify `:136`）；同线程仅 1 张审批卡 `agentInteractionCore.ts:641-671`；三套超时：`approvalWaiter` 5min、`ToolApprovalRegistry` 60s、IDE 30min。
- 调度：shared 并发 10、写/交互独占 `toolConcurrencyScheduler.ts:12,20-49,108-135`。
- 执行：scheduler→steering→推测读→hooks `ideChatService.ts:17036-17080`；IDE 自建 ToolSet 不走 `toolAdapter.ts:292-329` 的 60s 竞速。
- 结果：`extractToolResultPayload` + 即发即忘 judge `24397-24399`；落盘 `toolResultPersistenceCore.ts:94-250`；命令 100k、预览 40k、入库 4k、MCP 32k/512k 多层截断。
- 事件：一次调用至少 2 次 `webContents.send` `19841` + 线程/全局观察者，无合批。

### 2.2 热点

- 每轮 schema 规整 `16279-16281`；每请求 `JSON.parse(JSON.stringify(inputSchema))` `nativeRequestBody.ts:842`；全量 quarantine `:320`。
- 每 tool-call 全量 `serialize()` `structuredAssistantCore.ts:609-628`；每轮逐工具 stringify `22668`、tools 全量 `22673`。
- 结果多层扫描：`toolResultShapeDetectCore.ts:49-63`、`toolOutputMetaCore.ts:30-41`、`toolResultSavingsGateCore.ts:17-41`、`toolResultPreviewCore.ts:12-78`。
- 命令 spill 每 chunk 同步 `appendFileSync` `commandOutputSpill.ts:112`；`ideChatService.ts:9386,9398` 每次 chunk 落盘。
- 审批 gate 续跑可能重新 assemble + provider 请求，不只是 UI 往返 `ideChatService.ts:20215`。

### 2.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 审批记忆键按 tool+args 摘要缓存并前置短路 | 减少重复审批/等待 | 低 |
| P0 | `tool_call/tool_progress/tool_result` 同帧合批 | IPC/渲染降 | 低 |
| P0 | IDE execute 补统一 60s/可配超时竞速 | 防长工具挂死 | 低 |
| P0 | 结果截断口径单点化，去 100k→40k→4k 重复扫描 | CPU/内存降 | 低-中 |
| P1 | schema 按 toolsRevision 缓存；`serialize()` 增量；spill 异步批量 | 每轮/每调用降 | 中 |
| P2 | 结果懒摘要、审批状态机合并超时、取消全链 | 中 | 中 |

### 2.4 基准

单工具 P50/P95；100 并发；1MB 结果端到端；审批往返；事件吞吐；`serialize()` 随轮次曲线；10MB 输出 event-loop 延迟。

---

## 3. 代码编辑 / AST / 补丁

### 3.1 链路

- `edit_file`：`ideChatService.ts:11932`→校验→`readTextFileSyncWithMetadata` `11998`→hashline/no-op/全文哈希 `12016,12089`、`editStoreCore.ts:55`→四层匹配 `workspaceToolsCore.ts:554-613`→模糊阶梯 `fuzzyEditCore.ts:118/128`、`editIntegration.ts:376-456`→应用 `12080-12085`→审批 `12095-12130`→写前快照 `agentSnapshotService.ts:184`（再整读 `196`，全 store 重写 `51/69`）→原子写 `textEncoding.ts:342-382`（无 fsync）→失效 `12147-12150`→LSP 写穿 `12173-12185`（全文 JSON、60s）→格式化再写 `12180`→语法回归 `editSyntaxGuardCore.ts:187-218`（`ts.transpileModule` 全文）→新版本哈希 `12208`→轮末 diff `agentSnapshotCore.ts:399-422`（2000×2000 LCS）。
- `magic`：`magicEditToolRuntime.ts:143`→读 `magicApplyCore.ts:233`→全文三次变换 `242`→视图 `magicViewCore.ts:239-247`→提示→编译 `magicLinesCore.ts:264-631`→语法预检 2-4 次 `magicApplyCore.ts:106,156`→再整读 `magicEditToolRuntime.ts:106`→全等比较 `108`→temp+rename `133`→全文 diff `91/134`。
- `apply_patch`：shell 字面提取；`ast_edit` 在 worker；本仓 AST 只读启发式 `astStructure.ts:41-119`、缓存 `parseCache.ts:163`（12 槽/4MiB）。
- LSP code action/applyEdit：`lspCodeActions.ts:76-97`；applyEdit 全 sync `lspWorkspaceEditApply.ts:135-141`，逆序回滚 `244-256`。

### 3.2 热点

- 每次编辑全文读 ≥3 次（编辑、快照、LSP/format）；全文哈希 2 次；transpile 全文；magic 2-4 次。
- 模糊匹配最坏 20 万次 Levenshtein（400×400 字符）；`replace_all` 最多 1000 轮全窗口重扫。
- 轮末每文件 LCS 2000×2000 DP，临时内存数十 MB；不复用编辑区间。
- 快照持久化每次全 store 读+parse+stringify 写。
- LSP 全程 await，单次编辑绑定诊断延迟；formatOnWrite 开启即二次写盘+二次 sync。
- 写类工具独占闸会阻塞同 toolset 所有只读工具；跨线程同文件可并发。
- `edit_file` 只比 mtime+size，同尺寸同 mtime 窗口可覆盖他人改动。

### 3.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 编辑结果不等 LSP，fire-and-forget + 轮末 flush | 省 0.3s~数秒 | 诊断延迟 |
| P0 | 语法守卫按区间/worker，不全量 transpile | 10k 行省数百 ms~秒 | 行号漂移/误报 |
| P0 | 模糊匹配首行/唯一 token 预筛 | 10k 行 5-50× 量级 | 召回下降 |
| P0 | 快照复用已读 buffer，持久化增量/批量 | 省整读+全 store 写 | 崩溃恢复口径 |
| P0 | magic diff 用编辑区间生成 hunk；轮末 LCS 阈值下调/worker | 降 CPU/内存 | 中 |
| P1 | 批量多文件写合并 LSP/Git 刷新；AST/Levenshtein/LCS worker；formatter 后置 | 高 | 中 |

### 3.4 基准

1k/10k/100k 行 exact/fuzzy/magic/guard P50/P95；100 文件批量；无匹配/多匹配；`replace_all` 100 处；语法错误；formatOnWrite on/off；回滚；跨线程同文件；主进程 long task。

---

## 4. 测试 / 构建 / Shell 编排

### 4.1 链路

- `run_command`：静态守卫→cwd→审批 `ideChatService.ts:8960-8980`；通道 `pty>background>foreground` `9115`；超时 300s 默认 `9109-9112`。
- 前台：git 快照 `9204`→`startCommandProcess` `9269`（5MB 头尾 ring、spill、16MB 封顶）→`spawn(shell,args)` `9410-9415`→close 拼 exit `9457-9480`；内建 coreutils 先接管 `9487-9526`。
- 结束：四方竞速 `9573-9578`，60s 转后台 `asyncAutoBackground.ts:8`；`jobManager.register`→`run` `9600-9636`。
- 输出：全程缓冲，退出才返回；`tool_progress` 只有阶段；无行级增量。
- spill：每 chunk 同步 `appendFileSync` `commandOutputSpill.ts:100-113`，<100KB 再删 `124-128`；>16MiB 整文件读改写 `131-136`。
- 进程树：Windows 仅 `taskkill /pid /T /F` `subprocessSecurityCore.ts:163-189`；POSIX detached+kill(-pid)；无 Job Object。
- 测试/构建脚本：`scripts/omp-test-shards` 全量 `readdirSync/readFileSync` `discover.ts:99,125`；分片计划后串行 `pipeline.ts:92-103`；`spawnSync` Jest 15min；ts-jest 全量；`typecheck-split` 无 incremental；`lint:changed` 120 文件/批。
- `tools/minimizer` 默认关闭且全仓无调用 `engine.ts:29-33`。

### 4.2 热点

- 长构建/测试期间模型零进度，只能等结束；无法提前取消。
- 4 套保留策略：5MB ring、16MB 杀、512KB job stream、64KB launch tail。
- 命令 spill 首包即建文件、每 chunk 同步写；大输出阻塞主进程。
- 取消/超时直接杀，不等 close，尾部输出可能丢。
- 无 Job Object：Electron 崩溃后子进程可存活。
- 两套 shell 实现：`exec/shellProcessCore.ts` 有优雅期但 `exec/index.ts` 无引用，run_command 直接 spawn。
- 测试分片串行；1k 文件 1k 次 ts-jest 转译；discover 全量 sync read。
- 构建/测试日志全量进上下文，minimizer 死代码。

### 4.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 输出 chunk 级 `onUpdate`+行缓冲 | 长构建可见/可取消 | token 限流 |
| P0 | spill 超阈值才开写、异步流 | 去每命令全量写 | 崩溃丢尾 |
| P0 | 分片真正并行/复用 Jest 进程 | 1k 文件数倍 | 资源上限 |
| P0 | 接线 minimizer | 上下文降数量级 | 误删报错 |
| P0 | 命令前后 git 快照收敛 + mtime/size 短路 | 小命令 -2 spawn | 漏登记 |
| P1 | Windows Job Object + KILL_ON_JOB_CLOSE | 灭孤儿 | 原生/依赖 |
| P1 | 统一 launch 与直接 spawn；按行解码；后台投递按线程 | 一致/稳定 | 改动面 |

### 4.4 基准

1MB/100MB 输出；10 并发；取消延迟；超时尾丢失率；Windows 进程树杀净率/孤儿；1k 测试冷/热/分片并行；discover/转译占比。

---

## 5. Web 抓取 / 搜索

### 5.1 链路

- `webFetch` 默认 50k/2MB/3 重定向/30s `tool.ts:52-62,145-166`；缓存 url+mode+maxChars+selector `631-637`；SSRF DNS+私网判定 `ssrf.ts:278-323`，每请求 `new Agent` pin `332-340`；手动重定向/跨域剥 cookie `fetchGuard.ts:143-203`；重试 3 次+全局熔断 `tool.ts:70-74,672-701`。
- 读体 2MB 截断 `webShared.ts:97-163`；反爬 `botWallCore.ts:144-223`；正文链 site→readability→firecrawl→basic→plain `tool.ts:896-923`。
- 提取：`sanitizeHtml` 完整 linkedom + querySelectorAll + 序列化 `webFetchVisibility.ts:141-163`；Readability 二次 linkedom `readabilityCore.ts:45-78`；htmlToMarkdown 多轮正则 `webFetchUtils.ts:60-89`。
- 搜索：`webSearchTool.ts:106`→`WebSearchService.ts:95-159`；批量 `fetch.ts:38-53` `Promise.allSettled` 无并发上限。

### 5.2 热点

- 1MB 页 2 次完整 DOM + 近 10 次全文扫描，全在主进程；流式提取器仅 FetchProvider 使用。
- 缓存仅 100 条/15min，无 ETag/Last-Modified；`FetchProvider` 无缓存且每次新实例。
- 超时叠乘：fetch 3×、reader 再一档、firecrawl 10s×3，墙钟远超名义。
- 全局熔断非按 host；429 Retry-After 不透传退避。
- 无 robots.txt；二进制/PDF 无分支，按 UTF-8 解码为乱码并占 2MB。
- 搜索批量 10 URL 同时全量解析，无并发上限。

### 5.3 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 正文提取下 worker/utilityProcess，复用流式提取 | 解除主进程卡顿 | 序列化/回退 |
| P1 | 按 host 复用 pinned Agent | 省 TCP/TLS | pin 过期 |
| P1 | 统一抓取缓存+条件请求，FetchProvider 接入 | 重复抓取零网络 | 陈旧 |
| P1 | 单一总 deadline 贯穿 fetch/reader/firecrawl | 消除超时叠乘 | 中 |
| P2 | 429 Retry-After、批量并发≈4、按 Content-Type 快速失败 | 稳定 | 低 |

### 5.4 基准

本地/公网；1MB 页提取阻塞与 RSS；10 URL 并发墙钟/事件循环 lag；慢网超时；重定向 3/5/10；二进制/PDF 快速失败；缓存命中。

---

## 6. 媒体 / 附件 / 语音

### 6.1 热点

- 上传 `FileReader→dataURL→IPC→base64→整文件写盘`，8MB 上限 `useComposerAttachments.ts:108-121`、`chatRpc.ts:11149-11158,9079`；全内存无流式。
- 每轮重读历史附件→全量 sha256→sharp 预处理（≤6 轮编码）→base64 `ideChatService.ts:18009/18022/18129`、`imagePreprocessCore.ts:176-223`，无缓存。
- 图片工具原图 base64 ≤5MB 不压缩 `ideNativeTools.ts:1031-1038`；附件 4MB 口径不一致。
- 缩略图 `nativeImage` 主线程整图解码+512 缩放，逐条串行无缓存 `thumbnails.ts:40-94`。
- TTS 整段 mp3→ffmpeg 整段 wav→整段读+逐样本解码→整段单帧 base64 `edgeTtsEngine.ts:190-213,261-267`；首包=整段完成。
- STT 全量录音 base64→临时文件→ffmpeg→readPcm→主进程 transformers；预览每 700ms 发累计音频 base64，服务端全量解码 `voicePreviewStream.ts:79-123`、`sttPreview.ts:93-108`，近 O(n²)。
- OpenClaw 预览整文件 IPC 50MB，无 Range；PDF 文本整读+pdfjs 串行 500 页。
- blob 默认关闭、无配额、GC 每 10min 全量扫 JSON/文本。

### 6.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 附件按 sha256+mtime+provider 缓存 dataUrl | 每轮 O(N×编码)→O(1) | LRU/失效 |
| P0 | 图片/语音推理下沉 worker | 主进程不卡 | 回收 |
| P0 | 字节预算增量统计，去全 body stringify | 每步去几十 MB | 口径统一 |
| P0 | TTS 帧级 SSE+背压+abort ffmpeg | 首包 1.5-4s→<1.2s | 拼接连续性 |
| P0 | STT 分段/取消/最终优先队列；预览滑窗 | 最终延迟可控 | 转写拼接 |
| P0 | OpenClaw 预览接 Range/token 续期 | 大文件可流 | 沙箱 |
| P1 | 缩略图 sharp worker+缓存；附件去重；GC 引用索引 | CPU/IO 降 | 迁移 |

### 6.3 基准

10MB 图上传/首显/每轮增量/峰值；100MB PDF 首帧/抽取；1h 音频峰值/首段/RTF/取消；TTS 首包；STT 10s 语段 P50/P95；100 缩略图批量。

---

## 7. 设置 / 模型目录 / 迁移

### 7.1 热点

- 启动 `startup.ts:12-17` 每次 `new Store('yuan-user')` 整文件解析；`main.ts:721` 再读；`ideEntry` 水合阻塞首帧。
- `settings:get` `settingsRpc.ts:361-425`：全 entries 扫描、safeStorage 解密、workspace 覆盖合并，无 schema 校验。
- 设置页 27 处独立 `settings:get`（`FindSettingsCard.tsx:71`、`useSttSettings.ts:40`、`ttsEngineSettings.ts:27,41` 等）。
- 同步读盘 `readIdeSettingsFromDisk` `settingsRpc.ts:186-217`：existsSync+readFileSync+JSON.parse 全量；每次写门禁/参考项目/每轮 agent behavior 都调用。
- 模型目录落库写整根 `settingsActionsRpc.ts:100-111`，再全量 `rebuildDiscoveredRegistries:166-188`；`usePlatformModelSync.ts:49-135` 每次广播全量过滤+两次 stringify。
- 选择器 `useSettings.ts:558-573` 在 map 内 find → O(entries×providers)。
- `settings:set` 整根重写 `settingsRpc.ts:541-549`；作用域批量写 N 条=N 写+N 次全量 reload `settingsScopedSaveCore.ts:67-84`。
- 每次 get 触发迁移 `settingsRpc.ts:366`，可能写盘；无版本号/回滚。
- 全量保存 ~15 域广播 `settingsRpc.ts:572-576`，发给所有窗口 `yunaAppWindow.ts:862-877`；每窗口 14×get+apply 30 state。
- 多窗口 store 非单例 `settingsRpc.ts:71`；多处 `new Store('Yuna')` 各自缓存。

### 7.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 去读盘重解析，单例内存+mtime 缓存 | 每次写门禁 -5~20ms | 低 |
| P0 | `settings:get` 单飞+按域版本快照 | 设置页 -50~200ms | 低 |
| P0 | 一次 set 只发一条变更（带域集合） | 15×→1× | 中 |
| P0 | catalog 拆独立 store/文件 | 写放大 -80% | 中 |
| P1 | 作用域批量写一次落盘+一次 reload；Map 预建+虚拟化；catalog 增量；schema 按 revision 缓存 | 高 | 低-中 |
| P2 | 统一 store 单例；迁移版本号+批量+后置 | 启动/一致性 | 中 |

### 7.3 基准

冷/热设置读取；1000 模型 strip/rebuild/选择器/列表渲染；10 窗口全量保存；1k 配置迁移；单域/全量广播。

---

## 8. 下载 / 更新 / 安装

### 8.1 链路与热点

- App 更新：`updateRpc.ts:132-181`→electron-updater；检查/下载/安装 `updater/index.ts:169-210`；进度 `download-progress`→webContents `105-166`；差分依赖 electron-builder 默认 blockmap。
- 下载中心：`downloadFile.ts:78-180`：mkdir、Range 续传、逐块 sha+write、逐块上报、终态 sha、rename。
- 续传缺陷：续传前 `hashFile` 全量重读分片 `43-47,135-137`；catch 无条件删 `.part` `171`，瞬断丢分片；无内置重试。
- 队列并发 3 `downloadQueueCore.ts:109-149`；aria2 每 250ms 轮询、`max-tries:1`；`resilientDownload` 5 次退避、镜像轮换。
- 插件安装：resolving→materializing→verifying→writing `pluginInstall.ts:632-713`；同步 `computePluginDigestSync` 递归 `readdirSync+readFileSync+sha` `pluginIntegrityCore.ts:28-64`，安装至少 2 次；`fs.cpSync/copyFileSync` 同步复制 `marketplaceReplace.ts:156,202`。
- zip 解包两处整包入内存 `lspArchive.ts:52`、`zipExtractor.ts:55`。
- 进度：`downloadFile` 每个网络 chunk 上报 `153`；`DownloadTaskStore.emit` 同步扇出无节流 `downloadServiceStore.ts:136-148`；渲染整表替换 `useDownloadTasks.ts:136-170`。
- 无磁盘剩余空间预检；aria2 删无 `.aria2` 同名文件有误删风险 `aria2Download.ts:47-49`。

### 8.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 摘要/复制移 worker/异步 | 主线程卡顿降 | 低 |
| P0 | 进度上报 ~100-250ms 节流 | IPC/CPU 降 | 低 |
| P0 | 修复续传：catch 不删 `.part`，仅校验失败/越界删 | 慢网可续 | 残留 TTL |
| P0 | zip 流式解包 + worker | 大包不 OOM | 低 |
| P1 | 批量解包/并发安装；后台安装/重试；磁盘预检/镜像择优 | 高 | 中 |
| P2 | 进度增量快照、镜像竞速、sha 增量缓存 | 中 | 低 |

### 8.3 基准

100MB/1GB 包下载/校验/安装/回滚；续传 50%；慢网/断点；1GB 插件摘要+复制主线程停顿；zip 内存；进度事件/s。

---

## 9. DB / DAO / 缓存层

### 9.1 现状

- 同步 SQLite：better-sqlite3/`DatabaseSync` 全在主进程主线程；knex 仅 promise 包装，不换线程。
- 主库 `database.sqlite` 未设 WAL/busy_timeout/synchronous，仅 `foreign_keys` 且未 await `knex.ts:142-154`；对比 AiHelper 已有 WAL/busy 10000/NORMAL `knexAiHelper.ts:124-130`。
- 会话索引 WAL/NORMAL/5000 良好 `sessionTranscriptIndexDb.ts:29-31`；统计有跨进程写锁；history 驱动 WAL+IMMEDIATE+savepoint。
- N+1/全表：列表 count+list `knex.ts:493,370-431`；深 offset `:449,488`；知识删库逐项删块 `knowledge.ts:366-371`；群聊 `LIKE %kw%` `messageModel.ts:163`；scheduledTask/video/skill 过滤无索引；`JobStore SELECT *`+逐行 JSON.parse；plugin/forge 整列 JSON 读改写。
- 启动串行 44 个 `registerSqlCreate` `knex.ts:122-129,244-278`。
- usage 每事件复制≤40000 数组、落盘整快照 `usageStatsService.ts:114,539-547`。
- 缓存：tokenizer 512/16KB、WeakMap、toolDef 64、fsScan 1s/16/64MiB、readFile 512；无界：`SharedCache`、符号索引、statsQuery Map、recentByThread、TraceSpanStore 满额 O(N) 扫描。
- 跨进程 `new Store('Yuna')` 多处各自内存缓存，最后写覆盖。

### 9.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 主库 WAL+NORMAL+busy_timeout | 减写阻塞/BUSY | 低 |
| P0 | usage 改 append-only journal+rollup | 写放大降 1-2 个量级 | 中 |
| P0 | 列表去重复 count、keyset 分页 | 去双查询/offset 扫描 | 中 |
| P1 | 批量写/事务化；补索引；plugin JSON 拆行；TraceSpanStore 索引化 | 高 | 中 |
| P2 | 只读连接、后台迁移、统一 LRU、SharedCache 落盘 | 中 | 中 |

### 9.3 基准

1k/100k 行；批量 1k 写；复杂 join/LIKE；并发 10/100；冷/热缓存；查询 P50/P95、写放大、busy 次数、主线程长任务、heap/句柄。

---

## 10. 横切结论

1. **工具/编辑**：最大问题是每次调用/编辑都全量序列化、全文读、全文解析与等 LSP；不是单点算法。
2. **Shell/构建**：最大问题是输出无增量、spill 同步、分片串行、minimizer 未接线。
3. **Web**：最大问题是正文提取在主进程做 2 次 DOM，且超时叠乘。
4. **媒体**：最大问题是附件每轮重编码、TTS 整段、STT 累计预览。
5. **设置**：最大问题是 27 次 get、整根重写、catalog 同根、15 域广播。
6. **下载**：最大问题是续传被 catch 删除、同步摘要/复制、zip 整包入内存。
7. **DB**：最大问题是主库无 WAL、usage 全量快照、count+offset、无界缓存。
8. **共性**：缺少“增量/单次/批处理/worker/背压”四个模式；先做 Wave 0 测量，再按模块改。

## 11. 未验证

- 所有毫秒/倍数均为静态估算，未跑真实基准。
- 未在 100MB 输出、1GB 下载、100MB PDF、1h 音频、1000 模型、100k 行 DB 上实测。
- 未验证 Windows Job Object/进程树、杀软锁文件、代理、弱网、真实 LSP/格式化交互。
- 未确认现有 `perfBudgetCore`/`omp-baseline-*` 是否覆盖这些模块；新增指标需 Wave 0 采集。
