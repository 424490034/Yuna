# yuna CLI（命令提示符形态）实施方案

> 状态：方案草稿（待评审）
> 日期：2026-09-30
> 范围：新增全局 `yuna` 命令，终端启动命令提示符形态的 IDE Agent。UI 层复用 omp（oh-my-pi）已打包的 TUI 渲染引擎，后端 Agent 内核完全复用 IDE yuna 的 `aiRuntime`，不 fork 逻辑。

---

## 一、背景与目标

### 1.1 需求

在软件启动时向全局 `cmd` 注册一条 `yuna` 命令。用户执行 `yuna` 后进入命令提示符形态的 IDE 工具，要求：

- 能看到对话与模型的操作过程
- 后端内核复用 IDE yuna 的既有逻辑
- UI 直接复用 omp 的设计

### 1.2 已确认的四项范围决策

| 编号 | 决策 | 影响 |
|------|------|------|
| D1 | **形态为 Agent**：能看到对话与模型操作，IDE 那套（文件树、编辑器、内嵌终端）作为后续规划 | Phase 4 只做 transcript + 工具卡片，不做 IDE 布局 |
| D2 | **跨平台**：Windows + macOS + Linux 均需支持 | Phase 5 成本翻倍（natives 六平台构建 + macOS 签名公证） |
| D3 | **共享会话**：CLI 与 GUI 完全一致，任一端操作后另一端可继续，但**同时只允许一处操作** | 转为「会话归属权」模型，见第五章。风险等级已由「高」下调为「中」 |
| D4 | **交互审批**：跟随「设置 → 执行与安全」的工具访问策略，需 TUI 交互审批 | 成本几乎为零，见 4.3 |

### 1.3 结论先行

**可行。** 三部分工作量的难度分布极不均衡：

| 部分 | 难度 | 依据 |
|------|------|------|
| 全局命令注册 | 低（1~2 天） | openclaw shim 三件套可完整复用 |
| TUI 渲染引擎复用 | 中（3~5 天验证） | 引擎已完整打包在现有产物中，未被 tree-shake |
| 内核无头化 | 高（3~4 周） | 唯一必经改造点是一个 sink 接口 |

关键判断：**"复用 UI"不是移植源码，而是新写一个 Bun 入口去驱动已打包的渲染引擎。**

---

## 二、现状事实（已验证）

以下均为本次调研实测结果，标注文件路径与行号。

### 2.1 TUI 渲染引擎已在现有产物中

仓库已内置 Bun 与 omp 的完整构建产物：

| 事实 | 位置 |
|------|------|
| 捆绑 Bun | `resources/binaries/win32-x64/bun.exe` |
| omp worker 产物 | `build/omp/dist/omp-worker.js`（实测 33.21 MB） |
| 外置 natives | `build/omp/vendor/@oh-my-pi/pi-natives-*` → 安装为 `resources/omp/node_modules/` |
| extraResources 映射 | `package.json:767-774` |
| 打包脚本 | `scripts/bundle-omp.mjs`（bun build --target=bun + natives 探测 + 握手自检） |

对 `omp-worker.js` 做标记扫描，结果如下：

| 标记 | 命中数 | 含义 |
|------|--------|------|
| `pi-tui` | 461 | TUI 模块完整保留 |
| `setRawMode` | 10 | 终端原始模式 |
| kitty 键盘协议 | 98 | 增强键盘能力探测 |
| `InteractiveMode` | 25 | 交互模式 |
| `pi-natives` | 123 | Rust 原生绑定 |
| `Bun.write` / `Bun.stringWidth` | 120 / 37 | Bun 运行时依赖 |

**结论：TUI 渲染代码完整保留在产物中，未被 tree-shake 剔除。** 复用方式是照 `ompWorker.ts` 的模式新写一个 Bun 入口去驱动它，而不是搬运源码。

### 2.2 现有 omp worker 不含界面

`src/main/utils/ai/tools/omp/worker/ompWorker.ts:66` 明确 `hasUI: false`。它只做 read / write / edit / grep / glob 五件套的工具执行，无任何渲染。

**结论：omp 提供的是渲染引擎 + 工具层，TUI 组装层需要新写。**

### 2.3 全局命令注册有完整蓝本

`src/main/utils/openclaw/utils/openclaw-cli.ts`（827 行）已实现全部所需能力：

| 能力 | 实现位置 |
|------|----------|
| shim 目录 | `getShimDir()` :261 → `~/.openclaw/bin` |
| Windows shim | `createWindowsShim()` :277，写 `openclaw.cmd`（cmd 脚本，mise node 直跑） |
| Unix shim | `createUnixShim()` :312，bash 脚本 |
| PATH 写入 | `ensureShimDirInPathWindows()` :416，调 `assets/update-user-path.ps1` |
| 触发时机 | `startup.ts:82` → `autoInstallOpenClawCli()` :95，失败降级不阻塞 |

运行时可用：mise 托管 node 位于 `~/.yuan-platform/bin/mise/installs/node/24.19.0/`，`getMiseNodeExecutablePath()`（`binaryEnv.ts:134`）直接给出可执行路径。`~/.yuan-platform/bin` 已是 `getBinarySearchDirs()` 的首选搜索路径，语义天然匹配。

### 2.4 内核耦合度低于预期

| 层 | 文件数 | import electron | 占比 |
|----|-------|-----------------|------|
| `nodeServer/**` | 1281 | 76 | 5.9% |
| `aiRuntime/**` | 958 | 56 | 5.8% |

关键发现：

- `aiRuntime/agentSession/**` —— **零 electron import**，含 `AgentSessionRuntimeService`、`startAgentSessionRun`、`persistence/`
- `aiRuntime/core/stream/StreamManager.ts` —— imports 无 electron；仅 :534-541 用 `webContents.id`（number）做归属校验，是纯数据
- `aiRuntime/core/session/*` —— imports 仅 uuid / store / 类型 / logger
- `aiRuntime/runtimes/**` —— 仅 2 处 `import type`（纯类型）
- `nodeServer/router/**` —— 80 个文件中 3 个碰 electron，全是 `import type`

**唯一的 Electron 运行时耦合点**：`aiRuntime/core/stream/listeners/IpcWebContentsListener.ts`。该文件对 `sender` 的使用收敛为两个方法——`send()`（:189/:242/:295/:319/:342/:362/:397/:424）与 `isDestroyed()`（:168/:237/:290/:336/:403/:442）。

**结论：sink 抽象面极小，改造代价低。**

### 2.5 entry 层强耦合，不可直接复用

- `nodeServer/index.ts:101` 签名 `openServe(mainWindow: BrowserWindow)`，:103-104 强制注入窗口句柄
- `bootstrapUserData.ts` 依赖 `app.setPath`，且必须是 `main.ts` 首个 import
- 调用点仅 2 处，均在 Electron 主进程内（`main.ts:572`、`main.ts:734`）

**结论：需新增无头入口，而非改造 `openServe`。**

### 2.6 electron-store 在纯 Node 下不崩

`nodeServer/store/basicsModel.ts:25` 在模块顶层 `new Store({ projectName: 'Yuna' })`。实测 `node_modules/electron-store/index.js:49` 的判断为 `else if (ipcMain && app)`，纯 Node 下 `require('electron')` 返回字符串路径，解构得 undefined，条件为 false，**跳过 IPC 监听，不抛错**。

但 `options.cwd` 会回退到 env-paths 默认位置，落盘目录与 Electron 下不同。**需显式注入 cwd 对齐。**

---

## 三、总体架构

### 3.1 双进程结构

```
yuna.cmd
  └─ mise node
       └─ CLI 内核进程（Node，跑 yuna aiRuntime）
            ↕ stdio JSONL（复用 omp/protocol.ts 编解码）
         Bun TUI 进程（跑 pi-tui 渲染引擎）
```

**为什么必须双进程**：`better-sqlite3` 编译时绑定 ABI。GUI 侧运行在 Electron Node ABI，CLI 侧运行在 mise 托管的普通 Node ABI，两者不通用；且 omp TUI 必须跑在 Bun。合并为单进程不可行。

### 3.2 与现有 omp 架构同构

现有 `OmpWorkerClient.ts` + `protocol.ts` 的 JSONL RPC 已是同构模板：

- 父进程 spawn Bun worker
- stdin/stdout 走 JSONL，`OmpJsonlParser` 增量解析
- 按 `sessionKey` + `cwd` 路由

TUI 进程可直接套用这套模式，协议编解码零新增。

### 3.3 通信通道

CLI 走 **stdio JSONL 而非 HTTP**，天然规避 nodeServer 三处硬编码端口（14520 / 13114 / Gateway 18789 / ApiGateway 23333）的冲突问题。

---

## 四、核心设计

### 4.1 Phase 1：sink 接口抽象

**这是内核复用的唯一必经改造点。**

现状：`IpcWebContentsListener` 持有 `sender: WebContents`，全程只用 `send` 与 `isDestroyed`。

改造：

1. 在 `aiRuntime/core/stream/types.ts` 新增 `StreamSink` 接口，最小面为 `send(channel, payload)` + `isDestroyed()`
2. `IpcWebContentsListener` 的 `sender` 类型改为 `StreamSink`（`WebContents` 天然满足，零行为变更）
3. 新增 `SocketSink` 实现，走 stdio JSONL

**GUI 侧零变更。** 变更面限于 `IpcWebContentsListener` 的构造函数类型标注与其 :6 的 `import type`。

### 4.2 Phase 2：CLI 无头内核

新增 `src/cli/kernel/`，直接装配：

- `aiRuntime/core/stream` 的 StreamManager
- `aiRuntime/agentSession` 的会话运行时
- `aiRuntime/core/tools` 的工具集
- `ai/tools/omp` 的 OmpWorkerClient（可原样复用，`workerPaths.ts` 与 bun 解析均为纯 Node）

需处理三处宿主差异：

| 问题 | 处理方式 |
|------|----------|
| 路径层（`app.getPath` 在 `src/main` 下 54 文件 73 处调用） | 收敛为可注入的 `pathResolver`；主数据目录经核实**不依赖** `app.getPath`，见 5.1 |
| `electron-store` cwd 漂移 | 显式注入 cwd，与 GUI 对齐 |
| `bootstrapUserData` 依赖 `app` | CLI 入口绕开该模块，不 import |

另需接入 5.2 的会话独占控制。

**新增代码需接入 `tsconfig.main.json:7-14` 的 include 与 `scripts/typecheck-split.mjs`**，否则不被 typecheck 覆盖。

### 4.3 Phase 4：审批链路（成本接近零）

D4 要求的"跟随设置 + 交互审批"**天然成立**，因为审批决策全部在主进程内，不依赖渲染进程。

统一入口 `resolveApprovalRespondPayload()`（`src/main/ipcRenderer/aiToolApproval.ts:77`）内部三路径：

```
路径 0  waiter       approvalWaiter.ts:75   （SSE 统一流等待）
路径 1  registry     ToolApprovalRegistry
路径 2  continue-conversation
```

IPC 通道 `ai:tool-approval:respond`（:148）与 HTTP 端点 `unifiedStreamApproval.ts:72` **共用同一决策函数**，两通道语义严格一致。

审批策略由 `ToolPolicySnapshot` 统一裁决（`toolAdapter.ts:191` 委托），配置存于 electron-store：

- **CLI 侧读同一份 `ToolPolicySnapshot`** → auto / explore / ask 三档行为自动与 GUI 一致
- **TUI 侧只需把审批卡片做成可交互组件**，回传走 `resolveApprovalRespondPayload`，内核零改动

补充：`StreamManager.ts:1013` 会 emit `tool-approval-request`；`IpcWebContentsListener.ts:510-522` 的 `convertToAiSdkChunks` 已处理该类型的 `toolCallId` 配对。TUI 侧照此契约消费即可。

**唯一需调整**：`approvalWaiter.ts:29` 的 `DEFAULT_TIMEOUT_MS` 为 5 分钟，CLI 侧应暴露为可配置（长任务场景 5 分钟不足）。

### 4.4 Phase 4：事件映射

`IpcWebContentsListener` 的 `convertToAiSdkChunks`（:450-531）已产出规范化的 AI SDK UIMessageChunk：

| chunk 类型 | 来源 |
|-----------|------|
| `text-start` / `text-delta` / `text-end` | coalescing 路径（:197-310） |
| `reasoning-start` / `reasoning-delta` / `reasoning-end` | coalescing 路径 |
| `tool-input-start` / `tool-input-available` | `tool-call` 转换（:460-483） |
| `tool-output-available` | `tool-result` 转换（:485-508） |
| `tool-output-error` | 中止补发（:315-332） |
| `tool-approval-request` | 透传 + toolCallId 配对（:510-522） |
| `done` / `error` / `token-usage` | default 透传（:524-527） |

映射目标明确：TUI 侧按 AI SDK chunk 协议驱动 pi-tui 的 chat transcript 组件。

**注意**：`IpcWebContentsListener` 内含 16ms / 2048 字符的 chunk coalescing 逻辑（:24-25）。走 sink 抽象后该逻辑保留，CLI 侧天然受益于同样的流量整形。

### 4.5 Phase 3：全局命令注册

照 `openclaw-cli.ts` 实现三件套：

| 项 | 取值 |
|----|------|
| shim 目录 | `~/.yuan-platform/bin`（已是 `getBinarySearchDirs()` 首选） |
| Windows | 写 `yuna.cmd`，mise node 直跑（无需 `ELECTRON_RUN_AS_NODE`） |
| Unix | 写 `yuna` bash 脚本 |
| PATH 写入 | 复用 `assets/update-user-path.ps1`（含 WM_SETTINGCHANGE 广播） |
| 挂载点 | `startup.ts:82` 同位置，失败降级不阻塞启动 |

**必须处理的坑：单实例锁**

- `main.ts:315` `requestSingleInstanceLock()` + :319 `app.quit()`
- `main.ts:976` `second-instance` 处理器在 argv 分发前拦截并 `app.quit()`

若 CLI 入口内联进 `yuna.exe` 启动链，`yuna xxx` 会被吞掉。

**缓解**：CLI 走独立进程 + 独立 shim 入口，绕过 Electron 主流程，从根本上规避锁争抢。

---

## 五、共享会话（D3）：数据一致性与独占操作

D3 明确为：**前端页面与 CLI 完全一致，任一端操作后另一端可继续；但同时只允许一处操作。**

这比"两端并发读写同一份数据"简单得多——不需要 CRDT、不需要消息合并、不需要冲突解决。代价是需要引入一层**会话独占控制**。

### 5.1 数据完全一致：可达成，且比预期容易

会话数据最终落盘位置已核实：

| 项 | 位置 | 依赖 Electron？ |
|----|------|---------------|
| agentSession 消息持久化 | `AgentSessionSqliteBackend.ts` → `AgentSessionMessageService` → `KnexDatabase` | 否 |
| knex client | `knex.ts:145` `client: 'better-sqlite3'` | 是（原生模块 ABI） |
| db 文件路径 | `knex.ts:147` `path.join(DATABASE_PATH, dbBaseName)` | 否 |
| `DATABASE_PATH` | `folderAssets.ts:96` | **否** |

**关键发现：`DATABASE_PATH` 完全不依赖 `app.getPath`。** 其推导链为（`folderAssets.ts:6-15,69,96`）：

```
documentsDir  = win32: process.env.ProgramData || process.env.SystemDrive
                        其他: '/'
PROGRAM_PATH  = path.join(documentsDir, PROGRAM_DATA_NAME)
DATABASE_PATH = path.join(PROGRAM_PATH, 'databaseFolder')
```

`PROGRAM_DATA_NAME` 为 `isDevelopment ? 'YuanPlatform-Dev' : 'YuanPlatform'`。而 `isDevelopment`（`config.ts:10-13`）在无 electron 时回退到 `process.env.NODE_ENV !== 'production'`。

**结论：CLI 侧只要复现 `isDevelopment` 的取值，即可算出与 GUI 完全一致的 db 路径。** 这比原先"精确复现 Electron userData"的预估乐观得多。

注意 `dbBaseName`（`knex.ts:8`）同样区分 `dev_database.sqlite` / `database.sqlite`，必须与 GUI 一致，否则会连到不同库。

### 5.2 同时只允许一处操作：需引入会话独占

这是 D3 的真正设计内容。需在 CLI 与 GUI 两侧各加一层守卫：

```
用户执行 yuna
  → 尝试获取会话独占锁
      ├─ 成功 → CLI 进入 TUI，标记 owner=cli
      └─ 失败 → 提示"该会话正在 GUI 中操作"，并给出跳转/拒绝选项
```

反向同理：GUI 打开一个已被 CLI 持有的会话时，需提示并要求先在 CLI 结束。

实现要点：

| 要点 | 说明 |
|------|------|
| 锁载体 | 建议用 electron-store 或独立小文件，**不占用 SQLite 事务**——避免与业务读写互相阻塞 |
| 锁粒度 | 按会话（topicId / sessionId），不按全局。这样不同会话可分别在 GUI 与 CLI 进行 |
| 持有者标识 | `owner: 'gui' \| 'cli'` + `pid` + `heartbeatAt` |
| 崩溃恢复 | 需 TTL 或 pid 存活探测，否则 CLI 异常退出会永久锁死会话 |
| 心跳 | CLI 与 GUI 均需定期刷新，避免长任务中被误判为失效 |

**这是一处需要与您确认的设计选择**（见第十章 Q5）：锁的粒度与失效策略。

### 5.3 ABI 分裂：仍需解决

`knex.ts:145` 的 client 是 `better-sqlite3`，其原生模块编译时绑定 ABI：

- GUI：Electron Node ABI
- CLI：mise 托管的普通 Node ABI

**同一份 `node_modules` 不能通用**，需为 Node ABI 另出一份预编译产物。这是打包的实质难点，但影响面可控——只需 CLI 侧独立安装，不影响既有 GUI 链路。

补充：另有 `KnowledgeSnapshotReader.ts:88` 用 `better-sqlite3` 打开知识库 `index.sqlite`（`readonly: true`），CLI 侧若需读知识库同样受此约束。

### 5.4 并发写：因独占而大幅简化

有了 5.2 的独占控制，"同时只允许一处操作"使得真正的并发写不再发生。仍建议：

- CLI 侧启用 WAL 模式并设置 `busy_timeout`（`knex.ts:153` 现有代码只设了 `PRAGMA foreign_keys = ON`）
- 交接瞬间（CLI 退出、GUI 接管）仍存在短暂重叠，需靠锁的心跳延迟释放来规避

### 5.5 验证要求

Phase 2 的首个交付物（go/no-go 关口）：

1. CLI 算出的 `DATABASE_PATH` 与 GUI 逐字符一致
2. CLI 连上的 `dbBaseName` 与 GUI 一致（dev/prod 对应正确）
3. CLI 能读到 GUI 写入的会话记录，且不破坏其完整性
4. 独占锁：CLI 持锁时 GUI 打开该会话被拒并有明确提示；反之亦然
5. 持锁方进程被强杀后，另一方可自动接管（不永久锁死）

---

## 六、实施计划

| 阶段 | 内容 | 工期 | 依赖 |
|------|------|------|------|
| **P0** | Bun TUI 渲染冒烟：新增 `build/omp/tui/` 入口，跑假 transcript（静态文本 + 流式 text-delta + 工具卡片）。**必须在 Windows Terminal 与 conhost 双宿主下验证** | 1-2 天 | 无，可立即开工 |
| **P1** | sink 接口抽象：`StreamSink` 定义 + `IpcWebContentsListener` 改造 + `SocketSink` 实现 | 1-1.5 周 | P0 |
| **P2** | CLI 无头内核 `src/cli/kernel/`，**含 5.1 的路径一致性验证与 5.2 的会话独占控制** | 1.5 周 | P1 |
| **P3** | yuna 全局命令 shim + PATH 注册 | 2-3 天 | P2 |
| **P4** | TUI 事件映射 + 审批交互组件 | 1 周 | P2 |
| **P5** | 跨平台 + 双 ABI 打包 | 1.5-2 周 | P3、P4 |
| **P6** | 合规收尾：注释脱敏、jest 测试、跨平台终端回归、智能体验收 | 3-5 天 | P5 |

**合计 6-8 周。**

### 6.1 Phase 0 是 go/no-go 关口

`setRawMode`×10 + kitty 键盘协议×98 意味着 TUI 深度依赖终端能力。

**Windows conhost 不支持 kitty 键盘协议**，按键可能无响应或光标错乱。必须双宿主实测，不能只测 Windows Terminal。

若 P0 证伪，P1~P5 全部不成立，需回头评估替代 UI 方案。

### 6.2 建议的并行策略

- **P0 与 P2 的路径一致性验证可并行**——两者互不依赖，且都是高风险项
- P0 不触碰内核，只做渲染验证
- 5.5 的路径一致性验证是 P2 的第一交付物，不通过则 P2 立即中止

---

## 七、风险清单

| 风险 | 等级 | 说明 | 缓解 |
|------|------|------|------|
| conhost 终端兼容性 | **最高** | 不支持 kitty 键盘协议，`setRawMode` 行为与 Windows Terminal 不同 | P0 双宿主实测，go/no-go |
| 会话数据不一致 | 中 | 已确认 `DATABASE_PATH` 不依赖 `app.getPath`，但 `isDevelopment` 与 `dbBaseName` 取值必须与 GUI 一致 | 5.5 路径一致性验证前置 |
| 会话独占锁死 | 中 | CLI 异常退出会永久锁住会话，用户无法在 GUI 继续 | 锁加 pid 存活探测 + 心跳延迟释放 |
| `better-sqlite3` ABI | **高** | GUI 侧 Electron ABI，CLI 侧 Node ABI，同一份 node_modules 不通用 | P5 出双 ABI 预编译产物 |
| 跨平台 natives | **高** | `pi-natives` 有 6 个平台子包，当前 vendor 仅 win32-x64；macOS 签名与公证链路要重走 | `bundle-omp.mjs:41-47` 已有按平台动态探测机制可沿用 |
| 端口冲突 | 中 | nodeServer 14520/13114、Gateway 18789、ApiGateway 23333 硬编码 | CLI 走 stdio JSONL，天然规避 |
| 工具审批交互缺失 | 中 | 现有 omp worker 是无 UI 执行器，不含审批机制 | 4.3 已给出零内核改动方案 |
| 配置落盘漂移 | 中 | electron-store 在无 electron 时 cwd 回退到 env-paths 默认位置 | P2 显式注入 cwd |
| 单实例锁冲突 | 中 | `main.ts:315` / `:976` 会吞掉 argv | CLI 独立进程，绕过主流程 |
| 内核行为分叉 | 中 | 同一份 aiRuntime 跑两份，`app.getPath` 语义差异可能导致隐蔽 bug | 5.1 路径收敛 + P2 专项验证 |
| 注释脱敏拦截 | 低 | `pnpm run rules:check` 机械拦截（`check-comment-sanitize.mjs:41-45`），新写注释须避免特定表述 | P6 收尾时统一校验 |

**注**：注释脱敏检查的扫描根为 `src`（`check-comment-sanitize.mjs:7`），本方案文档位于 `docs/`，不在扫描范围内。

---

## 八、涉及文件清单

### 8.1 改造

| 路径 | 变更 |
|------|------|
| `src/main/utils/aiRuntime/core/stream/types.ts` | 新增 `StreamSink` 接口 |
| `src/main/utils/aiRuntime/core/stream/listeners/IpcWebContentsListener.ts` | `sender` 类型改为 `StreamSink`（仅类型标注，行为不变） |
| `scripts/bundle-omp.mjs` | 扩展为同时打包 omp-worker 与 TUI 入口，复用 natives 探测与握手自检 |
| `tsconfig.main.json` | include 追加 `src/cli/**` |
| `scripts/typecheck-split.mjs` | 接入 `src/cli` 分片 |
| `package.json` | extraResources 追加 TUI 产物映射 |
| `src/main/utils/aiRuntime/agentSession/…`（独占守卫接入点） | 接入会话独占检查，GUI 与 CLI 共用同一守卫实现 |

### 8.2 新增

| 路径 | 职责 |
|------|------|
| `src/cli/kernel/index.ts` | CLI 无头内核入口 |
| `src/cli/kernel/socketSink.ts` | `StreamSink` 的 stdio JSONL 实现 |
| `src/cli/kernel/pathResolver.ts` | 复现 `folderAssets.ts` 的路径推导，保证 `DATABASE_PATH` / `dbBaseName` 与 GUI 一致 |
| `src/cli/kernel/sessionLock.ts` | 会话独占锁：获取/释放/心跳/pid 存活探测 |
| `src/cli/commands/yuna.ts` | yuna 命令入口与子命令分发 |
| `src/cli/register/globalCommand.ts` | 全局 shim + PATH 注册 |
| `build/omp/tui/yunaTui.ts` | Bun TUI 入口 |
| `build/omp/tui/chatMapper.ts` | AI SDK chunk → pi-tui 组件映射 |

---

## 九、验证要求

### 9.1 Phase 0 验证

- [ ] Windows Terminal 下渲染正确（静态文本、流式 delta、工具卡片）
- [ ] conhost 下渲染正确
- [ ] 键盘输入响应正常（无 kitty 协议时降级可用）
- [ ] 中文与 emoji 显示正常（`Bun.stringWidth` 宽度计算依赖）

### 9.2 Phase 2 验证

详见 5.5 清单：

- [ ] CLI 算出的 `DATABASE_PATH` 与 GUI 逐字符一致
- [ ] `dbBaseName` 对应正确（dev/prod）
- [ ] CLI 可读到 GUI 写入的会话记录且不破坏完整性
- [ ] 会话独占：CLI 持锁时 GUI 打开被拒并有明确提示，反之亦然
- [ ] 持锁方被强杀后另一方可自动接管
- [ ] `ToolPolicySnapshot` 读取结果与 GUI 一致

### 9.3 Phase 4 验证

- [ ] 三档工具策略（auto / explore / ask）在 CLI 侧行为与 GUI 一致
- [ ] 审批卡片可交互，决策回传后对话正常续跑
- [ ] 中止场景下未完成工具正确收到 `tool-output-error`（:315 逻辑经 sink 后行为一致）

### 9.4 全局验收

- [ ] `pnpm run rules:check` 通过
- [ ] 改动文件过 ts / eslint / typecheck
- [ ] 三平台终端渲染回归
- [ ] 智能体验收

---

## 十、待确认事项

| 编号 | 事项 | 状态 |
|------|------|------|
| Q1 | 会话共享的具体范围 | **已确认**：前端页面与 CLI 完全一致，一端操作后另一端可继续 |
| Q2 | 同时操作的排他行为 | **已确认**：同时只允许一处操作 |
| Q3 | 会话独占锁的粒度——按会话（可两端各操作不同会话），还是全局（任意时刻仅一端可操作）？ | **待确认**，倾向按会话粒度 |
| Q4 | 独占锁的失效策略——TTL 固定时长，还是 pid 存活探测 + 心跳？ | **待确认**，倾向 pid 探测 + 心跳（避免长任务被误判失效） |
| Q5 | CLI 侧的审批超时是否需要独立于 GUI 的 5 分钟默认值（`approvalWaiter.ts:29`）？ | **待确认** |
| Q6 | 是否需要在 CLI 内提供会话选择/切换入口（GUI 侧多话题）？ | **待确认** |
| Q7 | omp TUI 引擎的版本升级策略——随 omp 产物升级，还是锁定当前版本？ | **待确认** |

---

## 附录 A：证据索引

| 结论 | 证据位置 |
|------|----------|
| omp worker 无 UI | `src/main/utils/ai/tools/omp/worker/ompWorker.ts:66`（`hasUI: false`） |
| TUI 未被 tree-shake | `build/omp/dist/omp-worker.js` 标记扫描：`pi-tui`×461、`setRawMode`×10、kitty×98 |
| 内核唯一耦合点 | `IpcWebContentsListener.ts` 全文仅用 `send` / `isDestroyed` |
| electron-store 纯 Node 可用 | `node_modules/electron-store/index.js:49` |
| openServe 强耦合窗口 | `src/main/utils/nodeServer/index.ts:101,103-104` |
| shim 蓝本 | `src/main/utils/openclaw/utils/openclaw-cli.ts:261,277,312,416` |
| mise node 路径 | `src/main/utils/binary/binaryEnv.ts:134` |
| 单实例锁 | `src/main/main.ts:315,319,976` |
| 审批统一决策 | `src/main/ipcRenderer/aiToolApproval.ts:77,148` |
| 审批 HTTP 端点共用 | `src/main/utils/nodeServer/server/ai/unifiedStreamApproval.ts:72` |
| 审批策略裁决 | `src/main/utils/aiRuntime/core/toolAdapter.ts:191` |
| chunk 转换契约 | `IpcWebContentsListener.ts:450-531` |
| natives 平台探测 | `scripts/bundle-omp.mjs:41-47` |
| extraResources 映射 | `package.json:767-774` |
| typecheck include | `tsconfig.main.json:7-14` |
| 注释脱敏扫描根 | `scripts/check-comment-sanitize.mjs:7` |
| 会话持久化落盘链路 | `AgentSessionSqliteBackend.ts` → `AgentSessionMessageService.ts:5` → `KnexDatabase` |
| knex 底层 client | `src/main/utils/sqlite3/knex.ts:145`（`client: 'better-sqlite3'`） |
| db 文件名区分 dev/prod | `src/main/utils/sqlite3/knex.ts:8`（`dbBaseName`） |
| `DATABASE_PATH` 不依赖 app | `src/main/config/folderAssets.ts:6-15,69,96`（由环境变量推导，非 `app.getPath`） |
| `isDevelopment` 兜底分支 | `src/main/config/config.ts:10-13`（无 electron 时读 `NODE_ENV`） |
| 知识库独立 sqlite | `src/main/utils/aiRuntime/core/KnowledgeSnapshotReader.ts:88`（readonly 打开） |
