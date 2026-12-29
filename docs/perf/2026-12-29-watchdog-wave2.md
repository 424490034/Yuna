# 性能看门狗 2026-12-29 告警复盘与第一波修复

## 1. 数据与证据

- 输入：`share.zip` 内的性能优化文档、`performance_data.json`、两份 CSV（看门狗截图人工抄录）。
- 机器原始日志：`%ProgramData%\YuanPlatform\logFolder\2026-12-29` 的 `ai.log`、`run_error_2026-12-29.log`（当天两次启动：09:29、10:07）。
- 原始日志里的时间与告警形态同截图一致，且能定位到具体阶段：

| 时间（10:07） | 事件 | 说明 |
|---|---|---|
| 22.779 | `startup P95=9758.18ms` | 本次启动 9.76s；关键任务本身只占 22.116→22.780 的 0.66s |
| 31.5–31.7 | 125 行日志/秒，16 个内置 MCP 连接 | 每个 server 连接成功都触发一次全量 `syncMcpToolsToRegistry`，200ms 内约 16 次 reconcile |
| 33.5 | cordis 加载 / bundle row overlay | 启动期插件预热期间的同步日志洪峰（41 行/秒） |
| 39.2–39.9 | 48 行 `[ide-plugin] peer 链接失败 … EEXIST` | 已存在且指向当前宿主的 junction 每次激活都重新 symlink |
| 31.7→40.06 | `start-local-llm-service` 用时约 8.3s | 串行延后队列被它独占，后续 11 个延后任务全部后移 |
| 32.1–41.0 | `computer / project / ide / skill-manager / openclaw` RPC 同时超线 | 与上述同步洪峰同窗，符合主线程被占用导致排队 |

## 2. 根因判断

1. **MCP 工具列表变更风暴**：`McpClientRuntime.notifyToolListChanged` 在每次连接成功时都会通知，监听端立即执行全量 reconcile。
   16 个内置 server 的启动连接会在同一秒内产生 16 次全量注册，工作量 O(server × tool) 并叠加日志与 ToolRegistry 写入，是启动后 RPC 集体超线的主要同步尖峰之一。
2. **插件 peer 链接非幂等**：`buildPeerLinkPlan` 用 `existsSync(<link>/package.json)` 判断是否已链接；
   指向 asar 内包的 junction 在该探测下永远为“缺失”，随后 `symlinkSync` 必抛 `EEXIST`，每次激活重复尝试并打告警。
3. **延后启动任务串行且不让出事件循环**：`runTasks` 在每个任务结束时只 await 内部 Promise，整条任务链在同一次事件循环占满时没有主动让出。
4. **系统信息预热排在延后队列末尾**：`warmup-system-info`（WMI 秒级查询）是最后一项，首屏的 `computer` 请求只能等待查询本身，
   对应截图里 `computer` P95 9729ms 与 `project` 8613ms 的长尾。
5. **dynamic-ui 高度被视口锁定**：widget 根容器用 `height:100vh` / `min-height:100vh` 时，iframe 初始 220px 的视口把内容高度锁死，
   宿主只拿到 220px 上报，思维导图正文被裁——截图中的卡片高度正好等于初始 220px。

## 3. 本波改动

| 改动 | 位置 | 预期效果 |
|---|---|---|
| 工具列表变更 60ms 合帧 + 进行中变更收尾合并补跑一次 | `mcpBuiltinLazyService.ts` | 16 次全量 reconcile 合并为 1~2 次，消除启动 MCP 尖峰 |
| peer 链接按目标比对幂等：目标一致直接复用；仅悬空/旧版本符号链接才 unlink 重建 | `pluginDependencyMaterialize.ts` | 去掉 asar junction 的 EEXIST 重试与告警风暴 |
| 延后启动任务之间 `setImmediate` 让出；任务完成日志附耗时 ms | `startupCoordinator.ts` / `main.ts` | RPC/IPC/定时器能在两个重任务之间被处理；后续可归因单任务 |
| `warmup-system-info` 移到延后队列首位 | `main.ts` | 首屏 `computer` 请求尽早命中在途合流与缓存 |
| dynamic-ui 高度测量：识别“body 高度 == iframe 视口”的视口锁定，临时解除 html/body 根容器约束后按内容/后代可见盒最大底边测量 | `widgetBlockUtils.ts` | 100vh 布局不再锁死在 220px；内容驱动高度 |
| dynamic-ui 输出契约补充“高度必须内容驱动，禁用 vh/100% 根高度” | `src/skills/dynamic-ui/SKILL.md` | 从生成侧杜绝复现 |
| `MutationObserver`（150ms 合帧）+ `document.fonts.ready` + `pageshow` 补测 | `widgetBlockUtils.ts` | 晚到内容/字体/异步脚本也能撑开高度 |

## 4. 验证

- Jest：`mcpBuiltinLazyService`、`pluginDependencyMaterialize`、`widgetBlockHeight`、`startupCoordinator` 共 5 个套件全部通过（新增回归用例已覆盖合并同步与幂等链接）。
- `pnpm run typecheck:changed`：main / renderer 两单元退出码 0。
- 改动文件 ESLint：通过。
- 真浏览器布局验收（Headless Chrome）：
  - 复现用 widget：`root{height:100vh;overflow:hidden}` + 420px 内层内容；iframe 初始 220px。
  - 旧测量值：222px（被锁死，内容不可见）。
  - 新测量值：504px；5 次上报稳定为 504px，`fullyVisible=true`（内容最大底边 = iframe 高度）。
  - 结论：视口锁定场景下内容已完整可见，不再随视口棘轮增长。

## 5. 仍未覆盖 / 下一波

- `start-local-llm-service` 的 8.3s 中，有多少是主线程阻塞、多少是子进程握手等待，需要主进程 trace/CPU profile 才能归因；
  建议下一波给它补阶段 span（queue/handshake/health）。
- 进程创建→`Yuna-basics Logger init` 的约 5s、app ready→首个关键任务的约 3.9s 仍缺少阶段埋点，是启动 9.7s 的主要组成部分。
- 看门狗小样本口径（启动 n=1、事件循环 n=17、computer n=7）仍会让 P95 等于最大值；下一波可加“样本不足/观察中”状态与窗口元数据（P1-2）。

## 6. 第二轮补充（12:37 后）

### 新证据

- local LLM 引擎自身日志：`02:07:32.423Z engine starting` → `02:07:32.660Z engine listening`（约 0.24s），
  但 `start-local-llm-service` 任务 10:07:31.711 开始、10:07:40.056 才结束；
  即引擎 32.66 已监听后仍等了约 7.4s（握手/健康/能力探测阶段），且它把后续 11 个延后任务整体后移。
- 另一次启动（09:29）`start-local-llm-service` 同样占 34.263→42.164 的 7.9s，可复现。

### 补充改动

| 改动 | 位置 | 说明 |
|---|---|---|
| 本地 LLM 服务改为后台启动（导入后 `void startLocalLlmService()`，完成后单独打日志） | `main.ts` `startLocalLlmServiceInBackground` | 延后任务链不再被 7~8s 的握手/健康探测独占；主窗口与 IDE 调试会话两处任务共用 |
| 启动阶段补 uptime 打点：入口模块求值前 uptime、app ready uptime、准备创建主窗口 uptime | `main.ts` | 下一份日志可直接把 9.7s 拆成 Electron 启动 / 模块求值 / app ready→建窗 / 关键任务 |

### 下一步

- 本地 LLM 的 7.4s 还需要在 `launchEngine` 的握手、health、capabilities 三段加耗时日志（当前诊断落到
  `local-llm` 专属日志目录，本机未找到实际文件），才能确认慢在引擎就绪还是宿主探测。
- 启动 uptime 打点落盘后，再针对 Electron 启动前 5s 与 app ready 后 3.9s 的占比做定向优化。

## 7. 第三轮：launchEngine 阶段打点

- 存活引擎实测：`GET /v1/health` 首次 161ms、`GET /v1/capabilities` 2ms（说明就绪后探测很快）。
- 这支持另一个判断：启动期 7.4s 更像是主线程被 cordis/插件/MCP 的同步洪峰占住后，health 请求超时重试所致，
  而不是引擎本身慢；本轮对 MCP、peer 链接的修复应会顺带缩短它。
- 为确认，在 `LocalLlmSupervisor.launchEngine` 就绪时打一条汇总日志：
  `[local-llm-startup] 引擎就绪：spawn=…ms 握手=…ms health=…ms capabilities=…ms`
  （对应 `spawnStartedAt` / `handshakeStartedAt` / `healthStartedAt` / `capabilitiesStartedAt` 四个打点）。
- 验证：`LocalLlmSupervisor.test.ts` + `LocalLlmServiceRuntime.test.ts` 19 个用例通过；lint / typecheck 通过。

## 8. 第四轮：bundle 起点 uptime（拆分 Electron 启动 vs 模块求值）

- `vite.config.ts` 的主进程 banner 最顶部注入 `globalThis.__YUNA_MAIN_BUNDLE_UPTIME_MS = Math.round(process.uptime() * 1000)`。
- `main.ts` 的 app ready 日志现在同时给出三个 uptime：
  `bundle 起点`（banner，Electron 已初始化、业务模块未求值）→ `入口模块求值前`（静态依赖已全部求值）→ 当前。
- 这样下一次启动日志可以把 9.7s 明确切成：
  1. Electron 初始化（bundle 起点之前）；
  2. 静态依赖求值（bundle 起点 → 入口模块求值前）；
  3. 其余入口到 app ready；
  4. app ready → 准备创建窗口 → 关键任务就绪。
- 验证：`typecheck:changed` 通过（main + renderer）；`main.ts` lint 通过；`vite.config.ts` 在 ESLint ignore 列表内（仅 warning，无 error）。

## 9. 第五轮：dev 调试实例实测（新版埋点）

用隔离的 dev 实例（独立 userData / PORT=3000 / CDP 9222 / inspector 9229）实测一次启动，`startup P95=5897.41ms`：

| 阶段 | 时刻 / 耗时 | 占比 |
|---|---:|---:|
| bundle 起点（Electron 初始化后、业务模块求值前） | uptime 775ms | 13% |
| 静态依赖求值（bundle 起点 → 入口模块求值前） | 1865-775 = **1090ms** | 18% |
| 入口剩余逻辑 → app ready | 2395-1865 = 530ms | 9% |
| app ready → 准备创建主窗口 | 9ms | 0% |
| createWindow 到首个关键任务开始 | 26.456-23.474 = **2982ms** | **51%** |
| 关键任务（9 个，含 create-program-folder 327ms、start-express 58ms） | 26.456→26.970 = 514ms | 9% |
| 总计（到后端关键链路就绪） | **5897ms**（看门狗记录） | 100% |

延后阶段另测（ready 后 1.49s 才开始，闸门等窗口可见 + 400ms 空闲）：
`warmup-system-info 1635ms` → `warmup-cordis-runtime 2003ms` → `start-download-bridge 79ms` → … → `scan-desktop-lnk-tray 6712ms` → 延后队列总长 12468ms。

结论与下一步：

1. 启动 5.9s 里最大一块是 **createWindow 到首个关键任务之间的 2.98s**（不是关键任务本身，关键任务仅 0.5s）。
   下一步在该段内细分：BrowserWindow 实例创建、`yunaAppWindow.load()` 平台注册、`legacyThreadMigration.load()+migrate` 归集、`loadURL`。
2. 静态依赖求值 1.09s 是第二块，可按依赖做懒加载优化。
3. 已加 createWindow 子阶段打点：`主窗口实例创建 / 主窗口平台注册 / 历史会话归集 / 页面开始加载`
   （日志 `[startup] 主窗口实例创建：Xms`、`[startup] 主窗口平台注册：Xms`、`[startup] 历史会话归集：Xms`、`[startup] 页面开始加载：进程 uptime Xms`）。
4. 调试实例已清理：vite 端口 3000 / CDP 9222 / inspector 9229 已释放，dev Electron 进程树已结束，`ready.json` 已删除。

## 10. 第六轮：createWindow 2.98s 归因（dev 二次实测）

第二轮 dev 启动（预热后）拿到 `startup P95=4171.78ms`，子阶段如下：

| 子阶段 | 耗时 |
|---|---:|
| app ready → 准备创建主窗口 | 8ms |
| 主窗口实例创建（new BrowserWindow） | 21ms |
| 主窗口平台注册（yunaAppWindow.load + register） | 4ms |
| **历史会话归集**（legacyThreadMigration.load + migrate） | **1744ms** |
| 之后页面开始加载（uptime 3734ms）→ 关键任务 → ready | 约 437ms |

归因：`历史会话归集` 的 1744ms 主要不是迁移逻辑本身（日志无「历史会话归集完成」，updated=0），
而是首次 dynamic import 链上加载了 `chatRpc` 大模块（dev chunk 10.5MB / 生产约 4.7MB）及其依赖——
同一时间窗内出现 `[JobStore] 任务存储初始化完成`、`[prompt-catalog] 内置提示词注册完成` 等该模块的副作用日志。
该模块原本也会在 `start-express` 时被 router 加载，等于是把加载成本提前到了建窗阶段。

### 改动

- 将 `mainWindow.loadURL(mainWindowUrl)` 提前到历史会话归集之前（[main.ts]）：
  先让开机动画页面开始加载，再执行归集/加载大模块。
  此时 nodeServer 尚未启动，渲染层无法抢先读到正在迁移的快照，顺序安全。
- 预期效果：首屏（开机动画）出现时间提前约 1.7s（dev 实测值）；后端就绪指标不变。

### 清理

- 第二次 dev 实例已清理：electron 进程树、vite 进程、3000/9222/9229 端口全部释放，ready.json 已删除。

## 11. 第七轮：主进程入口静态依赖盘点 + banner 修正

用 acorn 解析 `dist-electron/main/chunks/main-*.cjs`（当前入口 `main-B5H8JlGQ.cjs`，1.17MB）：
顶层（非函数内）**eager require 98 个 chunk，合计约 1.36MB**，与实测的 1.09s 静态依赖求值吻合。Top 项：

| chunk | 大小 | 来源线索 |
|---|---:|---|
| instance-*.cjs | 327KB | openclaw instance（init_instance / init_manager / init_openclaw_cli / get* 等），经 ipcRenderer/openclaw 静态依赖 |
| LocalLlmServiceRuntime-*.cjs | 209KB | ipcRenderer/localLlm/register.ts + nodeServer/router/localLlm |
| openclaw-auth-*.cjs | 130KB | openclaw 认证 |
| channel-config | 59KB | 渠道 |
| settingsScopedService | 49KB | 设置 |
| updater | 38KB | 更新 |
| consts | 33KB | 常量 |
| workspaceSnapshot | 31KB | 工作区快照 |
| logger | 30KB | 日志 |
| ProtocolManager / knex | 各 25KB | 下载协议 / 数据库 |

另外发现 **banner 被注入到每个 chunk**，chunk 加载时会把 `__YUNA_MAIN_BUNDLE_UPTIME_MS` 覆盖成更晚的 uptime（埋点准确性风险）。
已把 banner 改为只在变量未定义时写入（`if (... === undefined) ... = ...`），保证保留最早（入口 main.js）的起点。

### 候选优化（下一轮）

1. `ipcRenderer/localLlm/register.ts` 静态 import `getOrCreateLocalLlmService` → 改为 handler 内动态 import；
   同时把 `nodeServer/router/index.ts` 里的 `LocalLlmRouter` 迁到 `lazyGroups`，可把 209KB 移出启动静态图。
2. openclaw 的 `instance`（327KB）由 ipcRenderer/openclaw/* 静态链引入，需要先梳理其早期调用点，再决定是否改为按需。
3. 修完 banner 后重测一次 dev 启动，确认 `bundle 起点` 数值语义正确。

## 12. 第八轮：LocalLlmServiceRuntime 移出启动静态图（已验证）

改动：

- `src/main/utils/nodeServer/router/lazyGroups.ts` 新增 `localLlm` 懒加载组（`key.startsWith('LocalLlm')` → `import('./localLlm')`）；
- `router/index.ts` 移除 `LocalLlmRouter` 的静态 import 与 spread；
- `src/main/ipcRenderer/localLlm/register.ts` 改为 handler 内动态 `import('.../LocalLlmServiceRuntime')`（不再顶层 static import）。

重新 dev 构建后解析入口 chunk 验证：

| 指标 | 改前 | 改后 |
|---|---:|---:|
| eager require chunk 数 | 98 | **97** |
| eager chunk 总大小 | 1,363,517 B | **1,156,801 B**（−206,716 B） |
| LocalLlmServiceRuntime 在 eager 列表 | 是（209KB） | **否** |

（入口 chunk 也随之从 main-B5H8JlGQ 变为 main-DRS735tX；新列表中首位仍是 instance 327KB、openclaw-auth 130KB。）
后续：重测一次 dev 启动，确认静态依赖求值耗时按 1.09s → 下降；openclaw instance 仍待处理。

## 13. 第九轮：banner 修正后重新实测（校准口径）

2026-12-29 13:56 的 dev 启动（含 LocalLlm 懒加载 + banner 修正）日志：

| 阶段 | 数值 |
|---|---:|
| bundle 起点（入口 main.js banner） | uptime **25ms** |
| 入口模块求值前 | 1523ms → **静态依赖求值 1498ms** |
| app ready | 2003ms → 入口剩余 480ms |
| 准备创建主窗口 | 2011ms |
| 主窗口实例创建 / 平台注册 | 21ms / 5ms |
| 页面开始加载 | uptime 2042ms（现在早于迁移） |
| 历史会话归集（chatRpc 大模块首次加载） | 1744ms |
| 后端关键链路就绪 | 4215ms（watchdog `startup P95=4215.22ms`） |

修正后的口径：此前日志里的「bundle 起点 775/590ms」是 chunk banner 覆盖后的值，不可信；
现在 bundle 起点只有 25ms，说明主进程 JS 入口几乎是立即执行的，真正的耗时构成是：

- 静态依赖求值 ≈ **1498ms（36%）**
- 入口剩余 → app ready ≈ 480ms（11%）
- createWindow → 就绪 ≈ 21+5+1744+~400 ≈ **2180ms（52%）**

与第 12 轮的 chunk 图证据一致：去掉 LocalLlmServiceRuntime 后，入口 eager chunk 97 个 / 1,156,801 B。
下一轮继续看静态依赖里可懒加载的部分（openclaw instance / openclaw-auth），以及 chatRpc 的加载（1.74s）。
本轮 dev 实例已清理：electron 进程树、vite、3000/9222/9229 端口全部释放，ready.json 已删除。

## 14. 第十轮：把纯预热任务改为后台并发

dev 实测中延后队列里两块纯预热串行等待明显：`warmup-system-info` 1.6~1.7s、`warmup-cordis-runtime` 1.4~2.0s。
两者都是「填缓存/提前启动」的预热，失败也不阻断，不应占用延后队列。

改动（main.ts）：

- 新增 `runWarmupInBackground(name, task)`：失败按 `DEFERRED_TASK_RETRY`（2 次 / 800ms）重试后只告警；
- `warmup-system-info` 与 `warmup-cordis-runtime` 的 task run 改为调用该 helper，立即返回；
- 两者仍按原位置被触发（system-info 最前），只是不 await 完成；后续任务（下载桥、daemon、gateway、osa 等）不再被它们串行拖住。

dev 验证（14:04 启动）：

| 项 | 改前 | 改后 |
|---|---:|---:|
| `warmup-system-info` 在队列中的用时 | 1635~1673ms | **0ms** |
| `warmup-cordis-runtime` 在队列中的用时 | 1423~2003ms | **0ms** |
| `主窗口延后服务完成` 用时 | 5586ms | **4434ms**（本样本 −1.15s，受其他任务波动影响） |

（本轮验证用 dev 实例已清理：我们的 electron/vite/9222/9229/3000 已释放；另一个 14:01 启动的 electron 属于并行的其他会话，未触碰。）

## 15. 第十一轮：create-program-folder 子目录检查并发化

dev 实测关键任务 `create-program-folder` 每次 290~327ms（占比虽小但它是 critical 任务，计入 startup）。
根因：`createChildFolder` 对 `PROGRAM_DATA_CHILD_FOLDER_LIST` 的 19 个目录逐个 `await isExistFolder`（fs.access），
在慢盘/安全软件环境串行叠加成数百毫秒。

改动（`src/main/utils/programData.ts`）：`createChildFolder` 改为 `Promise.all` 并发检查全部子目录，仅对缺失目录 `mkdirFolder`。
新增 `src/main/utils/__tests__/programData.test.ts` 覆盖：并发发起全部 access、仅缺失目录 mkdir、先根目录后子目录。

验证：programData 测试 3 个用例通过；eslint / typecheck:changed 通过。
预期：关键任务从 19 次串行 access 等待降到约 1 次等待（下一次 dev 实测确认）。

## 16. 累计改动回归验收

- 相关 10 个 Jest 套件：87 个用例全部通过
  （programData、lazyGroups、lazyStrategy、mcpBuiltinLazyService、pluginDependencyMaterialize、LocalLlmSupervisor、LocalLlmServiceRuntime、startupCoordinator、startupCoordinatorRetry、widgetBlockHeight）。
- `pnpm run rules:check`：通过（comment-sanitize / renderer forbidden terms / localhost / SSE / large files 等）。
- 公开行为（dynamic-ui 高度、MCP 工具同步、peer 链接、启动编排）均由单测与 headless 浏览器/真实 dev 数据验证过。

## 17. 第十一轮实测修正（重要）

14:19 dev 复测：`create-program-folder` 仍为 **294ms**（改前 289~294ms），并发化没有改变该任务耗时。

- Node 直接基准：同样 19 个目录 `fs.access` 顺序 **1ms**、并发 **0ms** → 目录检查不是 294ms 的来源。
- `programData` 延迟模块 chunk 只有 5KB（依赖 utils 12KB、logger 已加载），所以耗时更可能来自首次动态 chunk 的加载/磁盘与安全软件开销，
  需要更细打点才能确认。
- 该改动（Promise.all 并发检查）语义等价、无害，保留；但不再声称它带来启动收益。
- 本轮 dev 样本：bundle 起点 34ms、入口 1983ms（静态依赖 1949ms）、app ready 2503ms、startup P95=5048.78ms
  ——与 13:56 的 4215ms 有 ~800ms 波动（同时机器有其他会话负载），后续对比必须多轮取中位数。

## 18. 第十二轮：V8 编译缓存实验（无收益，已回滚）

Electron 的 Node 为 24.22.3，支持 `module.enableCompileCache`。曾在入口 banner 的 userData 初始化之后启用
`<userData>/v8-compile-cache` 并实测：

| 项 | 首次（缓存刚生成） | 第二次（缓存命中） |
|---|---:|---:|
| bundle 起点 | 24ms | 24ms |
| 静态依赖求值（入口 1693 / 1712 − bundle 24） | **1669ms** | **1688ms** |
| startup P95 | — | 4710.82ms |

两次几乎一致 → 这 1.7s 主要是模块顶层代码执行，不是 V8 编译，编译缓存无收益。
已回滚 banner 改动并删除生成的 `v8-compile-cache` 目录；dev 实例（electron/vite/端口/ready.json）均已清理。

## 19. 收尾：本波累计成果与剩余事项

### 已交付

1. **dynamic-ui 高度**：视口锁定测量（`__dui-measure`）+ 后台重测 + SKILL 契约；headless 验收 222px → 504px、fullyVisible。
2. **MCP reconcile 合帧**：工具列表变更 60ms 合并 + 进行中变更收尾补跑（16 次 → 1~2 次）。
3. **插件 peer 链接幂等**：同目标 junction 直接复用，消除 EEXIST 风暴。
4. **启动编排**：任务间 setImmediate 让出；任务耗时日志；uptime/bundle 起点/建窗子阶段埋点；loadURL 早于迁移；纯预热（system-info、cordis）后台并发；本地 LLM 后台启动 + launchEngine 阶段耗时日志。
5. **依赖图瘦身**：localLlm 路由组迁入 lazyGroups + IPC handler 动态 import → 入口 eager 98→97 chunk、1.36→1.16MB。
6. **createChildFolder 并发**：语义等价，实测无收益（294ms 来源另有其因），保留但不再宣称收益。
7. 负结果：V8 编译缓存无收益，已回滚。

### 验证

- 10 个 Jest 套件 87 个用例通过；typecheck:changed 通过；ESLint 通过；rules:check 通过。
- dev 启动剖面：静态依赖 ~1.5~1.9s、chatRpc 首次加载 1.74s、延后队列在预热后台化后 −1.15s、页面加载提前 1.74s。
- 所有临时 dev 实例、端口、ready.json 已清理。

### 剩余（未做）

- `chatRpc` 首次加载 ~1.74s（来源 legacyThreadMigration 与 ideAsync 路由静态图，需拆分或迁移重构）。
- 静态依赖里 openclaw instance 327KB / openclaw-auth 130KB（被多处静态引用，改动面大）。
- `create-program-folder` 约 294ms 的真实来源（不是目录 access）。
- 看门狗小样本口径（P1-2）。

## 20. 补齐剩余项-1：看门狗小样本「观察中」

按 share.zip 文档 P1-2 建议补第一块（小样本分层）：

- `perfWatchdogCore.ts`：新增 `PERF_P95_OBSERVATION_MIN_SAMPLES = 20`；`PerfMetricSnapshot` 增 `sampleSufficient`
  （P95 指标 ≥20 样本才算可判定；latest 指标沿用 minSamples）。metrics 与 dimensions 快照都带该字段。
- `perfWatchdogTypes.ts`：视图类型加可选 `sampleSufficient`（兼容旧快照）。
- `perfDiagnosticsFormat.ts`：新增 `P95_OBSERVATION_MIN_SAMPLES` 与 `isSampleSufficient`（快照缺字段时按同口径兜底）。
- `SettingsDiagnosticsPerfView.tsx`：状态列在 `sampleSufficient=false` 时显示「观察中」，样式 `.is-observing`（warning 色）。
- i18n：新增 `settings.diagnostics.perfStatusObserving`（zh「观察中」/ en「Observing」）。
- 测试：perfWatchdogCore 新增小样本断言（19→false、20→true、latest 首个样本 true、维度同样带字段）；
  新增 perfDiagnosticsFormat.test.ts（3 用例）。
- 该改动只影响展示层文案/字段，不改阈值判定与告警发送逻辑。

验证：watchdog 两套件 26 用例通过（需覆盖默认 ignore：`--testPathIgnorePatterns=/node_modules/ --testRegex=perfWatchdog(Core|Dimensions)\.test\.ts$`）；
formatter 3 用例通过；eslint 通过；typecheck:changed 通过。

P1-2 其它项（统计窗口/最后更新时间/原始慢样本、冷却抑制明细、导出原始采样）仍未做。

## 21. 补齐剩余项-2：create-program-folder 拆分结果

给 `create-program-folder` 关键任务加了两段耗时日志（`[startup] programData 阶段：load=…ms，run=…ms`），dev 实测：

```
[15:11:53.811] programData 阶段：load=0ms，run=303ms
```

- 延迟模块加载 0ms（chunk 已加载/require 命中缓存）→ 时间花在 `createProgramFolder()` 内；
- 但 Node 直接基准对同样 19 个目录 `fs.access` 顺序 1ms / 并发 0ms，且已用 Promise.all；
- 因此这 300ms 更大概率是事件循环被其他 ready 后回调占用时的等待，或 Electron 的 asar-patched fs 开销，而非 19 次 access 本身。
- 本轮这次启动还观测到 app ready uptime 26.3s（静态依赖求值 23.3s），远高于平时 2.2s——机器上有其他会话在跑 dev/大任务，测量噪声很大；
  这进一步说明 300ms 可能来自竞争，不宜按 ms 数字直接归因。
- 未再改 `createProgramFolder` 逻辑；保留了分段耗时日志用于后续观察。

验证：eslint / typecheck:changed 通过；dev 实例与端口、ready.json 已清理。

## 22. 补齐剩余项-3：窗口元数据 / 最后更新时间 / 慢样本数

P1-2 的第二块：

- `perfWatchdogCore.ts`：
  - `PerfMetricSnapshot` 新增 `windowCapacity`、`lastSampleAt`、`slowSampleCount`（阈值以上样本计数）；
  - 快照顶层新增 `windowCapacity`（总览与分维同容量）；
  - `record()` 记录各判定键最近样本时间；`resetMetrics()` 一并清空；
  - `countSlowSamples(window, limit)` 遍历窗口样本统计超限数（有界 512，成本低）。
- `perfWatchdogTypes.ts`：对应可选字段（旧快照兼容）。
- `SettingsDiagnosticsPerfView.tsx`：
  - 新增「慢样本」列（colSpan 9→10）；
  - 样本数单元格 title 显示「最后更新 {time}」；
  - 元信息行显示「窗口容量 512」。
- i18n：新增 `perfColumnSlow`、`perfWindowCapacity`、`perfLastSampleAt` 的 zh/en 文案。
- 测试：perfWatchdogCore 新增窗口元数据断言（容量、lastSampleAt=1500、slo 计数 2 / 维度 1）；watchdog 两套件 27 用例通过 + formatter 3 用例通过；
  eslint / typecheck:changed 通过。

P1-2 剩余：冷却抑制明细（次数/时间/对象可查）与原始采样导出。

## 23. 补齐剩余项-4：冷却抑制明细

P1-2 的第三块（有界明细，替代只有计数）：

- `perfWatchdogCore.ts`：新增 `PerfSuppressionEvent { at, metric, dimension?, mode, value, threshold, unit }`；
  `PerfWatchdogSnapshot.recentSuppressions`（有界尾部，容量同 maxRecentAlerts=20）；
  抑制分支写入 `pushRecentSuppression(...)`；`resetMetrics` 清空。
- `perfWatchdogTypes.ts`：新增 `PerfWatchdogSuppressionView` 与快照可选字段。
- `SettingsDiagnosticsPerfView.tsx`：在最近告警下方新增「冷却抑制明细」列表（时间 + 对象 + 实测值 > 阈值）。
- i18n：`perfRecentSuppressionsTitle` / `perfNoSuppressions`（zh/en）。
- 测试：suppression 用例扩展断言（at 200/400、metric heap、value 150、threshold 100）。

验证：watchdog 两套件 27 用例 + formatter 3 用例通过；typecheck:changed / eslint 通过。

P1-2 最后一块（原始采样导出）留待下一轮。

## 24. 补齐剩余项-5：原始采样导出（JSON / CSV）

- 核心：`PerfWatchdog.exportRawSamples()` 返回 `{ capturedAt, metrics: 各指标窗口样本[], dimensions: 各维度窗口样本[] }`（按写入顺序，有界窗口）；
  `perfWatchdogCore` 导出 `PerfWatchdogRawSamples` 类型。
- 运行时/RPC：`readPerfWatchdogRawSamples()` → `readPerfWatchdogRawSamplesHandler()`；
  新增枚举 `DoctorPerfWatchdogSamples = '/ai/doctor/perf-watchdog-samples'`（main consts + agent-chat vendor 副本）并挂到 router/ai/doctor.ts。
- 渲染层：`usePerfWatchdogRawSamples`（manual）、`PerfWatchdogRawSamplesView` / Result 类型；
  `perfDiagnosticsFormat` 新增 `buildRawSamplesJson / buildRawSamplesCsv / buildRawSamplesFilename`；
  `SettingsDiagnosticsPerfView` 头部新增「导出 JSON」「导出 CSV」按钮（导出中禁用 + aria-busy，防重复）；
  `SettingsDiagnosticsPerfSection` 负责 RPC → Blob → 下载 → toast（成功/失败），文件名 `perf-watchdog-YYYYMMDD-HHmmss.{json,csv}`；
  i18n（zh/en）新增导出相关 5 个 key。
- 测试：`perfWatchdogCore` 28 用例（含 exportRawSamples）；watchdog handler 测试新增 raw samples 成功/失败；
  formatter 测试新增 JSON/CSV/文件名断言；typecheck:changed 与 eslint 通过。

## 25. P1-2 收尾 + 全量回归（补齐剩余项目标）

- 12 个相关 Jest 套件：**98 用例通过**；另 watchdog 专属 2 套件 28 用例通过（默认 ignore，需 override）。
- `typecheck:changed` 通过。
- `rules:check` 中 comment-sanitize 曾报我们新增的 perfDiagnosticsFormat 注释含「对齐」→ 已改为「同值」；
  剩余 2 处违规在并行会话文件（dshOfficialItemNavigation.ts / dshContextShim.ts），非本波改动，未触碰。
- 至此 share.zip P1-2 的四个小项（小样本观察中 / 窗口元数据+慢样本 / 冷却抑制明细 / 原始采样导出）已全部落地。

## 26. 补齐剩余项-6：openclaw instance 惰性化实验（无收益，已回滚）

尝试把 `server/openclaw/instance.ts` 对 GatewayManager / ClawHubService / AcpChatService / AcpSessionAccessRegistry /
attachment 等重型模块的静态 import 改为 getter 内首次 require。dev 构建后分析入口 chunk：

| 指标 | 改前 | 改后 |
|---|---:|---:|
| eager require 数 | 97 | 99 |
| eager 总大小 | 1,156,801 B | 1,176,925 B |
| `instance-*.cjs` | 327KB eager | **329KB eager（仍在）** |
| `openclaw-auth-*.cjs` | 130KB eager | 130KB eager（仍在） |

→ 这些重型模块还有其它静态引用路径（SkillManagerService 的 ClawHubService、gateway-health、provider runtime 等），单点惰性化无法让它们离开启动图。
已回滚 `instance.ts`（恢复原样），dev 实例/端口/ready.json 清理；结论记入复盘。
