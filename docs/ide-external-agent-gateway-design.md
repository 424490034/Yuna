# IDE 对外智能体网关设计方案（外部调用 · openclaw 渠道）

- 状态：**方案设计（未实施）**
- 范围：`src/main/utils/nodeServer/`（网关路由、socket 通道、鉴权）、`src/main/utils/routerWin/ide/`（窗口类型）、`src/main/utils/aiRuntime/ide/`（会话与门回执）、`src/renderer/packages/ide/`（surface 消费）、`.yuna/skills/`
- 前置：现有 nodeServer（Express + socket.io）、IDE RPC 全套、OpenClaw 渠道适配器、内置 ApiKeyManager
- 关联：`docs/agent-debug.md`（RPC 调用约定与 `chat:send` 的 `yunaWinId` 约束）

---

## 一、背景与目标

### 1.1 需求来源

希望把 IDE 的核心能力（工作区、会话历史、取指定会话输出、给指定会话提交）开放为**对外的 Node API 与 WebSocket 接口**，并封装成技能（skill），使**本软件内部的 openclaw**（用户经其他渠道触达）能够调用 yuna 的智能体能力。

能力清单：

| # | 能力 | 说明 |
| --- | --- | --- |
| 1 | 工作区 | 读取/挂载工作区、参考项目、文件树与磁盘读写 |
| 2 | 会话历史 | 列出会话、读取指定会话消息、历史检索 |
| 3 | 获取指定会话输出 | 取整段（Node API）或流式（WebSocket） |
| 4 | 给指定会话提交 | 提交消息到指定会话，支持默认/指定智能体与模型 |

### 1.2 目标

- 复用既有主进程 RPC，不重造会话/工作区内核。
- 对外暴露**独立鉴权的白名单路由**，不直接开放全量内部能力。
- 提供「Node API 取整段 + WebSocket 取流式」的双通道；**API 为权威数据源，WS 为过程加速**。
- 提交链路必须闭环：外部调用方既能拿到完整结果，也能响应**交互门**，不出现会话永久挂起。
- 产出可直接交付给 openclaw 的 skill（含 `SKILL.md`）。

### 1.3 非目标（本期明确不做）

- 不做公网暴露；仅面向本机/局域网内的 openclaw 调用。
- 不做新的人机对话内核改造；不改会话存储模型与上下文压缩实现。
- 不做 headless 无窗口身份（列为远期，见 §8）。
- 不改造现有 yuna→openclaw 正向链路（GatewayManager 客户端行为保持不变）。

---

## 二、需求确认结论（已与需求方锁定）

| 议题 | 结论 |
| --- | --- |
| 默认智能体含义 | 即对话框智能体选择：**智能体 / 计划 / 专家团**（内部枚举 `agent` / `plan` / `team`） |
| 输出通道 | Node API 取整段**必须**；WebSocket 流式**可选增强** |
| 输出完整性要求 | openclaw 能感知到**完整执行结果**（不得省略）即可 |
| 调用身份 | 新增 **openclaw 专属 editor 窗口类型**，与用户窗口隔离 |
| 调用方 | **本软件内部 openclaw**，方便用户走其他渠道调用 |
| 总体方案 | 方案 B（独立网关 + 鉴权 + 事件外发 + 门回执 + skill 封装） |
| 优先级取向 | **稳定性优先**，不接受「先上再说」的方案 |
| 功能启用开关 | **IDE 设置 - 通用** 新增「外部网关」控制开关（**默认关闭**），开启后网关 HTTP/WS 才可访问 |

---

## 三、现状盘点（含代码依据）

### 3.1 对外 HTTP 服务已内置于 Electron 主进程

依据 `src/main/utils/nodeServer/index.ts`：

```
app.use('/api', localNetworkCheck, registerRouter(...));          // 全量 NodeIPCServerUrl，仅内网校验
app.use('/public-api', totpGateway, registerPublicRouter(...));   // 白名单 PublicNodeIPCServerUrl + TOTP
app.use('/manage-api', totpGateway);                              // 管理面
listen(port) → writeDebugReadyFile(port)                          // 实际端口写入 ready.json 供外部发现
```

- 服务与 socket.io **共用同一个 http server**（`src/main/utils/nodeServer/io/index.ts`）。
- 调试模式下实际端口写入 `node_modules/.cache/yuna-debug/ready.json`（`src/main/utils/debugReady.ts`），外部 agent 可据此发现端口，无需硬编码。

**判定**：对外通道基建现成，无需新建 HTTP 服务。

### 3.2 WebSocket 现状：有基建，但**无服务端主动推送能力**

依据 `src/main/utils/nodeServer/utils/registerSocket.ts:26`：

- 仅注册 URL 含 `/socket/` 的路由（如 `router.ts` 的 `VideoFormatProgress = '/socket/video/format/progress'`）。
- 模式为 `socket.on(url, data => ...)` → 处理 → `socket.emit(url, values)`，即**请求-响应**，回包给发起 socket。
- **没有房间（room）/定向 emit 机制，服务端无法主动向订阅者推流**。

**判定**：WS 流式必须**新增**旁路通道，不能复用现有模式。

### 3.3 IDE 能力已全部是主进程 RPC

依据 `src/main/utils/nodeServer/consts/router.ts:1392-1420`：

| 路由常量 | 路径 | 覆盖能力 |
| --- | --- | --- |
| `IdeWorkspaceRpc` | `/ide/workspace/rpc` | 工作区挂载、参考项目、文件树、磁盘读写、LSP |
| `IdeChatRpc` | `/ide/chat/rpc` | 会话列表/消息/创建/重命名/删模型、提交、排队、中断 |
| `IdeSettingsRpc` | `/ide/settings/rpc` | 设置读写（`ui` / `agent` / `models` 域） |
| `YunaWindowOpen` / `YunaWindowManage` | `/yuna/window/open` · `/yuna/window/manage` | 窗口打开/管理（surface 与生命周期） |

调用信封统一为 `{ action, args, yunaWinId }`（见 `docs/agent-debug.md` 第四节）。

**判定**：四条能力路径均可被 HTTP 直接调用。

### 3.4 会话提交链路与并发门（关键）

依据 `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`：

| 项 | 现状 | 位置 |
| --- | --- | --- |
| 提交 | `case 'chat:send'`，`mode === 'team'` 分流团队编排器，否则普通轮 | `chatRpc.ts:3697-3704` |
| 并发硬门 | `isTeamSessionRunning(threadId) \|\| isIdeChatRunning(threadId)` → 返回 `{ ok:false, error:'chat-in-flight' }` | `chatRpc.ts:1666-1668` |
| 排队 | `queue:enqueue`（空闲即退化为直发） | `chatRpc.ts:3706` |
| 运行中追加 | `chat:steer` | `chatRpc.ts:3939` |
| 中断 | `chat:abort` | `chatRpc.ts:3927` |
| 完全空闲判定 | `isThreadFullyIdle`（轮 / 团队 / 后台任务 / 子 Agent / 门 全空） | `chatRpc.ts:1873` |
| 线程派发窗口 | `readThreadWin(threadId)`（记忆优先，回退聚焦该线程的窗口） | `chatRpc.ts:1775` |
| 门回执 | `case 'agent:toolApprovalRespond'` | `chatRpc.ts:3986` |

**判定**：同 thread **不可能并发两轮**，写侧不会脏。且 `chat:send` 的正文不经回包返回（异步流式），必须靠事件或轮询取回。

### 3.5 输出事件只进 Electron 窗口

依据 `src/main/utils/aiRuntime/ide/chat/ideChatService.ts`：

- 通道常量 `IDE_CHAT_EVENT_CHANNEL = 'ide-chat:event'`（`:765`）。
- 推送函数 `pushIdeChatEvent(yunaWinId, payload)`（`:8661`）：直连窗口 `webContents.send`；窗口不存在则**回退宿主窗口**；仍不存在则**静默丢弃**。
- 运行态：`runningTurns` 注册表、`isIdeChatRunning(threadId)`（`:8677`）。
- 流式呈现有**尾部截断**：`live 尾部截断（上限 20_000 字符）`，实现为 `raw.slice(-max)`（`:595-597`）——即长输出只保留末尾 2 万字符。

**判定（重要）**：纯靠 WS 流会丢开头，**不能作为权威数据源**；取完整结果必须走落盘消息（轮询/拉取）。

### 3.6 模型解析链现成

依据 `resolveIdeModelRuntimeConfig(modelId?, threadId?)`（`ideChatService.ts:7956-7973`）：

```
显式 modelId → 设置中的 defaultModel → 条目列表首个
（全空时返回 { ok:false, error:'IDE 设置中尚未配置任何模型' }）
```

会话级覆盖：`threads:setModelId`；提交级覆盖：`chat:send` 的 `payload.modelId`。

**判定**：默认/指定模型**现成**，无需新增。

### 3.7 智能体（mode）现状：有枚举，**无持久化默认值**

依据 `src/main/utils/aiRuntime/ide/chat/chatModeCore.ts:8`：

```ts
export type IdeComposerMode = 'agent' | 'plan' | 'team' | 'debug' | 'ask';
```

- `parseIdeComposerMode`（`:11-16`）对非法/缺省值**回退 `agent`**（`chatModeCore` 单测已覆盖）。
- `temperatureForIdeComposerMode` 提供各档温度（`:56`）。
- 设置域（`settingsRpc.ts` 注释）含 `ui` / `agent` / `models`；**未见「默认智能体」设置项**。

**判定**：需求 1 需要**新增一个持久化设置项**（如 `agent.defaultComposerMode`），并在 `chat:send` 缺省时读取。

### 3.8 窗口体系与 surface 扩展点

依据 `src/main/utils/routerWin/ide/yunaAppWindow.ts`：

| 维度 | 取值 | 备注 |
| --- | --- | --- |
| `YunaWindowKind` | `host` / `layout` / `browser` / `terminal` | 窗口大类 |
| `YunaWindowSurface` | `agent` / `editor` / `browser` | 布局变体 |

- 布局窗口 childKey 按 **`layout:${surface}`** 派生（`resolveChildKey`）→ 新增 surface 值**天然获得独立子窗口键**，不会与 `layout:editor` 撞车。
- 布局窗口一律 `registerWindowRoot` 登记独立窗口根（工作区身份隔离）。
- `getYunaWindowSurfaceById(yunaWinId)`（`:592`）供主进程判定 surface。
- `resolveYunaWindowHostId`（`:620`）返回宿主窗口 id。

**判定**：新增 `openclaw-editor` surface 是**最优扩展点**——隔离度由类型系统保证，且复用现有身份/事件/审批链路。

### 3.9 专属窗口所需的既有范式

- 全屏置顶遮罩范式：`src/main/utils/routerWin/recorderFullScreen/win.ts:42-111`（`frame:false` / `transparent` / `alwaysOnTop('screen-saver')` / blur 重刷置顶）。
- 窗口打开/管理 RPC：`src/main/utils/nodeServer/server/asyncWindow/open.ts`、`manage.ts`。

**判定**：遮罩与窗口管理零探索成本。

### 3.10 skill 目录约定现成

- OpenClaw 侧技能发现：`src/main/utils/aiRuntime/skills/systemSkillSources.ts` 的 `discoverSystemSkills`，扫描 bundled（`OpenClaw/AI 目录/skills`）、installed（`~/.openclaw/skills`）、preset；**每个技能一个子目录 + `SKILL.md`**（frontmatter: name/description/author/version/tags）。
- Yuna 内置技能同步：`SkillService.syncBundledSkills`（`backgroundInit.ts:31-39`）。
- IDE agent 自用技能：`.yuna/skills/<slug>/SKILL.md`（仓库已有范例）。

### 3.11 鉴权与 API Key 基建

- TOTP 网关：`src/main/utils/nodeServer/middleware/totpGateway`（用于 `/public-api`、`/manage-api`、页面路由）。
- API Key 体系：`src/main/utils/nodeServer/server/gateway/ApiKeyManager.ts`（`list` / `create` / `revoke`），初始化于 `backgroundInit.ts:49-51`。

**判定**：鉴权可复用两条既有机制之一（见 §6.3）。

### 3.12 openclaw 与 yuna 的现有方向是反的

依据 `src/main/utils/openclaw/gateway/manager.ts`：yuna 用 mise node **拉起** openclaw gateway，并作为 **WS 客户端**连它，以 `{type:'req', id, method, params}` 调 `health` / `status` / `channels.status`。

**判定**：需求要求的是**反向入口**（openclaw → yuna），属新增，不改现有正向链路。

---

## 四、可行性结论

| 能力 | 现状 | 判定 | 关键前提 |
| --- | --- | --- | --- |
| 对外 Node API | `/api` 已全量暴露，但仅内网校验 | ✅ 可行 | 需独立白名单路由 + 鉴权 |
| 对外 WebSocket | socket.io 已有，但无主动推送 | ⚠️ 需新增 | 需房间/定向 emit 旁路 |
| 工作区 | 全套 RPC | ✅ 直接可用 | 需正确窗口身份 |
| 会话历史 | 全套 RPC | ✅ 直接可用 | 需正确窗口身份 |
| 取指定会话输出（整段） | `threads:messages` 全量 | ✅ 直接可用 | 需确认返回体原样（见 §7 待实测项） |
| 取指定会话输出（流式） | 只推 Electron 窗口 | ⚠️ 需新增 | 需事件外发通道 |
| 给指定会话提交 | `chat:send` 等 | ✅ 可用 | **必须**配套门回执，否则挂起 |
| 指定模型 | 现成 | ✅ 直接可用 | — |
| 默认模型 | 现成（`defaultModel`） | ✅ 直接可用 | — |
| 默认智能体 | 枚举有、无持久化默认 | ⚠️ 需新增小设置项 | — |
| skill 封装 | 目录约定现成 | ✅ 直接可用 | — |

**总判定：可行，属「接线 + 补口」。** 唯一必须新建的难件是**事件外发通道 + 门回执闭环**，二者必须成对交付。

---

## 五、目标架构（方案 B）

```
外部调用方（本软件内部 openclaw / 其他渠道）
        │
        ├── HTTP（权威）──→ 对外智能体网关（新增独立路由）
        │                      · API Key / TOTP 鉴权
        │                      · 能力白名单（不复用 /api 全量）
        │                      · 调用身份绑定（openclaw 专属窗口）
        └── WS（加速）────→ 事件订阅通道（新增）
                               · 流式正文片段（过程信号）
                               · 交互门事件（需回执）
                               · 会话状态变化（running / done）
        │
   ┌────▼──────────────────────────────────┐
   │ 复用现有主进程 RPC                      │
   │  /ide/workspace/rpc  /ide/chat/rpc     │
   │  /ide/settings/rpc   /yuna/window/*    │
   └────┬──────────────────────────────────┘
        │ 旁路
   ┌────▼──────────────────────────────────┐
   │ 新增：ide-chat 事件外发通道             │
   │  （在 pushIdeChatEvent 旁 emit 到订阅） │
   └───────────────────────────────────────┘
```

**数据权威性纪律（不可违反）**：任何时刻都能用 Node API 拉回完整正文与终态；WS 只提供更快的中间过程与门信号。WS 断线 → 回退 API 补齐。

---

## 六、详细设计

### 6.1 能力接口清单（对外契约）

所有接口走统一信封 `{ action, args }`，鉴权经请求头或查询参数（见 §6.3）。

#### 6.1.1 工作区组

| action | 入参 | 出参 | 内部映射 |
| --- | --- | --- | --- |
| `workspace.get` | — | `{ root, folders[] }` | `IdeWorkspaceRpc: workspace:get` |
| `workspace.setRoot` | `{ path }` | `{ ok }` | `IdeWorkspaceRpc` 对应挂载动作 |
| `workspace.addReference` | `{ path, mainPath? }` | `{ ok }` | `workspace:addReference` |
| `workspace.removeReference` | `{ path }` | `{ ok }` | `workspace:removeReference` |
| `workspace.listFiles` | `{ dir?, depth? }` | `{ entries[] }` | `workspace:listFiles` |
| `fs.readFile` / `fs.writeFile` | `{ path, ... }` | 内容 | `fs:*` |

> `workspace.setRoot` 作用域为**目标工作区对应的专属窗口**（§6.4.1）：按工作区粒度路由，切换 root 仅影响该窗口的工作区身份与会话归属；不同项目的并发调用落在不同专属窗口，互不影响，用户窗口不受波及。

#### 6.1.2 会话组

| action | 入参 | 出参 | 内部映射 |
| --- | --- | --- | --- |
| `thread.list` | `{ workspaceRoot? }` | 轻量会话列表 | `threads:listLight` |
| `thread.create` | `{ title?, mode?, modelId? }` | `{ threadId }` | `threads:create` |
| `thread.messages` | `{ threadId }` | 全量消息 + 会话快照 | `threads:messages` |
| `thread.setModel` | `{ threadId, modelId }` | `{ ok }` | `threads:setModelId` |
| `thread.search` | `{ query }` | 命中列表 | `threads:searchHistory` |

#### 6.1.3 提交组

| action | 入参 | 出参 | 内部映射 |
| --- | --- | --- | --- |
| `chat.send` | `{ threadId, text, mode?, modelId? }` | `{ ok }`（异步流式） | `chat:send` |
| `chat.enqueue` | `{ threadId, text, ... }` | `{ ok }` | `queue:enqueue` |
| `chat.steer` | `{ threadId, text }` | `{ ok }` | `chat:steer` |
| `chat.abort` | `{ threadId }` | `{ ok }` | `chat:abort` |
| `chat.status` | `{ threadId }` | `{ running }` | `isIdeChatRunning` 口径 |
| `chat.gateRespond` | `{ threadId, gateId, decision, ... }` | `{ ok }` | `agent:toolApprovalRespond` |

**mode 解析优先级**（需求 1）：

```
payload.mode（显式）
  → 新增设置 agent.defaultComposerMode（默认智能体）
  → 'agent'（既有兜底，parseIdeComposerMode 语义不变）
```

**modelId 解析**：保持既有链（显式 → `defaultModel` → 首条目），不新增语义。

#### 6.1.4 完成结果获取（推荐流程）

```
1. POST chat.send             → { ok }
2. 循环 POST chat.status      → 直到 running === false
3. POST thread.messages       → 读取末条 assistant 消息（完整正文）
```

> 该流程与 WS 无关，**单靠 Node API 即可满足「完整结果」要求**；也是推荐给 openclaw 的默认策略。

### 6.2 事件外发通道（WS）设计要点

- **新增订阅语义**（与现有请求-响应模式并存）：
  - `subscribe`：`{ threadIds: string[] }` → 加入房间 `ide-chat:<threadId>`；
  - `unsubscribe`：退订；
  - 断线自动清理房间成员。
- **服务端推送事件**（定向 emit，不广播）：

| 事件 | 载荷 | 用途 |
| --- | --- | --- |
| `chat.stream.delta` | `{ threadId, text }` | 过程加速（**非权威**） |
| `chat.status` | `{ threadId, running }` | 状态变化 |
| `chat.gate.request` | `{ threadId, gateId, kind, payload }` | 交互门（**需回执**） |
| `chat.gate.resolved` | `{ threadId, gateId }` | 门已解决（含被他人回执） |
| `chat.turn.done` | `{ threadId, messageId }` | 轮终结（可触发拉取） |

- **接入点**：在 `pushIdeChatEvent(yunaWinId, payload)` 旁路一份到订阅房间（同一个事件源，不做第二套状态机）。旁路需带**窗口→线程映射**以便仅推给订阅了该线程的客户端。
- **背压**：delta 需节流（复用现有节流思路），每线程每客户端独立限速。

**明确不建议**：把 `chat.stream.delta` 当正文来源。理由见 §3.5（live 尾部截断 20k，长输出丢开头）。

### 6.3 鉴权与暴露面

**原则：不复用 `/api`（全量 IDE 能力 + 仅内网校验），新建独立白名单路由。**

| 备选 | 机制 | 适用 | 取舍 |
| --- | --- | --- | --- |
| A. TOTP（复用 `totpGateway`） | 人工登录换取会话 | 人类设备 | 不适合长期无人调用 |
| B. API Key（复用 `ApiKeyManager`） | 头部携带 key | 程序化调用 | **推荐**：openclaw 是本机进程，适合长期凭证 |
| C. 二者并列 | 页面走 TOTP、API 走 Key | 混合 | 若后续要开放管理页再考虑 |

建议：**新建 `/agent-api` 前缀路由 + API Key 鉴权 + 能力白名单**，默认仅本机回环可达（沿用 `localNetworkCheck` 思路），端口沿用既有实际端口（`ready.json` 可发现）。

**启用开关前置（最高优先级中间件）**：鉴权之前先校验 §6.11 的启用开关——未启用时所有 `/agent-api` 请求（含 WS 握手与 `subscribe`）统一拒绝，返回 `{ ok:false, error:'gateway-disabled' }`（HTTP 403），不泄露内部细节。开关关闭时网关行为与路由不存在一致。

### 6.4 调用身份：新增 `openclaw-editor` surface（推荐）

**问题**：所有 IDE RPC 按 `yunaWinId` 解析工作区身份（`readIdeIdentityForWindow`）与线程归属；外部调用方无真实窗口 → 传假 id 会得到空工作区；`pushIdeChatEvent` 找不到窗口会静默丢弃。

**方案**：新增 `YunaWindowSurface` 取值 `openclaw-editor`，作为专属承载窗口。

理由：

1. **子窗口键天然隔离**：布局窗口 childKey 为 `layout:${surface}`，故 `layout:openclaw-editor` 与 `layout:editor` 不冲突（绕开单例键撞车）。
2. **身份隔离**：布局窗口 registerWindowRoot 独立登记，不与用户窗口共享工作区身份。
3. **事件/审批链路复用**：窗口存在即可承载门事件与遮罩。
4. **会话隔离**：外部会话绑定该窗口（`rememberThreadWin`），不占据用户视图。

**双操作风险评估（需求方重点关切）**：

| 策略 | 身份 | 会话 | 风险 |
| --- | --- | --- | --- |
| 绑定用户当前窗口 + 共用 thread | ✅ | ❌ | **高**：视图互串、提交互抢（`chat-in-flight`）、门互抢 |
| 绑定用户窗口 + 独立 thread | ✅ | ✅ | 低：UI 多一条可见会话，门可能双弹 |
| **新增专属窗口 + 独立 thread** | ✅ | ✅ | **近零**：用户不可见 |

底层已有 `chat-in-flight` 硬门（`chatRpc.ts:1666-1668`）保证**同 thread 不会并发两轮**，因此**数据不会脏写**；真正的风险是「视图/门串扰」，专属窗口 + 独立 thread 即可消除。

#### 6.4.1 窗口粒度定型（已拍板：按工作区一窗口）

**并发能力核验（单窗口承载多会话本身可行）**：

- 跨线程并发轮无全局限流：并发门严格按 threadId 判定（`chatRpc.ts:1666`），`runningTurns` 为 per-thread Map（`ideChatService.ts:8879`），N 线程各跑各的轮；
- 事件交错不串：全部事件载荷携带 `threadId`（如 `ideChatService.ts:9433`），同一 `webContents` 内按 threadId 路由；
- 多门并存不互抢：挂起门按 threadId 存储、按 `approvalId` 独立回执（`chatRpc.ts:4001-4021`）；
- 专属窗口本质是**身份令牌 + 事件载体**，不是展示面——外部数据源是 Node API / WS 旁路，窗口聚焦哪个线程无关紧要。

**但单例窗口有两个结构性约束**：① 单窗口 = 单工作区，无法并发多项目；② 故障半径 = 该窗口全部会话（窗口关闭 → 全部中止）。

**定型结论：窗口粒度 = 按工作区一窗口（方案乙）**：

| 项 | 定型值 |
| --- | --- |
| 子窗口键 | `layout:openclaw-editor:<wsKey>`，`wsKey` = 工作区根路径稳定哈希 |
| 窗口数量 | 每工作区 1 个，随项目数自然有界 |
| 路由规则 | 网关按调用目标工作区路由到对应专属窗口；不存在则惰性创建并挂载该工作区 |
| 多项目并发 | ✅ 支持（不同项目落在不同窗口） |
| 故障半径 | 收敛到单工作区范围 |

> 对比：全局单窗口（多项目不可用）与一会话一窗口（窗口数爆炸、需绕单例键成本高）均被否决；headless 为 P3 远期终态。

**共享代码红线（实施硬约束）**：`resolveChildKey` 的修改必须是「仅 `openclaw-editor` 追加限定键」的**加法分支**，`agent` / `editor` 的既有键值输出（`layout:agent` / `layout:editor`）**逐字节不变**；严禁把 `layout:${surface}` 整体改为带参数形式（会使所有 layout 窗口键值重算，触及既有子窗口查找与绑定）。

#### 6.4.2 窗口运行语义定型（已拍板）

| 项 | 定型值 | 理由 |
| --- | --- | --- |
| **可见性** | **默认隐藏**（`show: false` + `skipTaskbar`）；横幅/遮罩仅在窗口被主动展示时出现 | 消除 §6.4「用户不可见」与 §6.8 横幅设计的矛盾；横幅兜底「用户排查问题时打开该窗口」的场景 |
| **渲染形态** | **最小壳**：不引导 Monaco/扩展宿主（`ideEntry.tsx` 对新 surface 返回 false），仅承载门审批卡 + 横幅 | 最小化 §6.5 渲染层漏改面与内存占用；数据消费在 API/WS 侧 |
| **创建时机** | **惰性创建**：首次目标工作区的外部调用时拉起，应用启动不预创建 | 避免闲置窗口；开关关闭期间零窗口存在 |
| **重启恢复** | `threadWinByThread` 为内存 Map 不落盘（`chatRpc.ts:1765`），重启后线程→窗口绑定丢失。**网关每次外部调用显式将专属窗口 id 注入 RPC 信封**，绑定每调用重建，天然重启安全 | 绑定不依赖持久化状态 |

### 6.5 新增 surface 改动清单

> ⚠️ 这批改动「单点极小、漏改代价高」：`=== 'editor'` 为**静默比较**，加值后不报错、直接走 else 分支；仅 `switch` 穷尽检查会有编译期护栏。**必须逐项人工核对，并以实机验收**。

**主进程**

| # | 位置 | 改动 | 漏改后果 |
| --- | --- | --- | --- |
| 1 | `yunaAppWindow.ts:31` | `YunaWindowSurface` 联合类型加 `openclaw-editor` | 类型层看不到新 surface |
| 2 | `yunaAppWindow.ts:83` `resolveWindowTitle` | 加标题分支 | 标题回落 "Yuna Agent" |
| 3 | `yunaAppWindow.ts:333-351` `createYunaWindow` layout 种子分支 | 加新 surface 分支（保持空态，不继承全局「上次工作区」） | 落 else → 继承全局种子 → **身份污染** |
| 4 | `yunaAppWindow.ts:510-534` `openOrFocusAsyncSurfaceWindow` | 显式确认新 surface **不继承**调用方工作区种子 | 若误纳入 editor 分支 → 种子污染 |
| 5 | 新增导出函数 | `newAsyncOpenclawEditorWindow` / `createAsyncOpenclawEditorWindow`（childKey 带 `wsKey` 限定，见 §6.4.1；不走既有 `openOrFocusAsyncSurfaceWindow` 单例路径） | 无处创建该窗口 |
| 6 | `asyncWindow/open.ts:6,41` | action 联合类型 + `parseLayoutSurface` 加值 | 外部 RPC 无法开窗 |
| 7 | **`workspaceRpc.ts:1016-1018` `isEditorSurfaceWindow`** | **必须纳入新 surface** | 不纳入则挂载工作区写全局种子 → 与用户窗口串味 |
| 8 | `asyncWindow/manage.ts:44-45` `parseLayoutSurface` | 加值（如需 surfaceStatus 查询） | 查询不可用 |
| 9 | `yunaAppTray.ts:14-38` `getMainYunaWindow` | **显式排除**新 surface | 托盘误把外部窗口当主窗口 |

**渲染层**

| # | 位置 | 改动 | 漏改后果 |
| --- | --- | --- | --- |
| 10 | **`AppMainWorkspace.tsx:352-355`** surface 白名单 | 加 `'openclaw-editor'` | **最易漏**：取不到值 → `undefined` → 落回**内嵌 agent 全功能布局**（带侧栏与聊天面板） |
| 11 | `AppMainWorkspace.tsx:359` `shellLsPrefix` | 纳入则享受独立布局存储 | 布局存储与 agent 窗口串 |
| 12 | `AppMainWorkspace.tsx:1397` `isolatedEditorSurface` | 同上 | 编辑器 tab 隔离失效 |
| 13 | `AppMainWorkspace.tsx:1321-1336` `layoutMode` 映射 | 映射到 editor 布局渲染 | 渲染成 agent 布局 |
| 14 | `ideEntry.tsx:33-45` `shouldBootstrapExtHost` | **新 surface 返回 false**（最小壳定型，见 §6.4.2） | 编辑器核心服务未初始化 / 无谓加载 Monaco |
| 15 | `shellLayoutStorage.ts:4` `ShellLayoutMode` | 按需扩展渲染层类型 | 类型不匹配 |
| 16 | `workspaceWindowRoots.ts:227` `holderSurface === 'editor'` | 决策新 surface 是否参与「持有窗口聚焦」 | 语义歧义 |

### 6.6 交互门闭环（P0，必须与事件通道成对交付）

**门类型**（会话运行中可能触发，需回执才能继续）：

| 门 | 触发 | 回执入口 | 无人回执后果 |
| --- | --- | --- | --- |
| 工具审批 | `tool-approval-request` | `agent:toolApprovalRespond` | 该轮**永久挂起** |
| 结构化提问 | `request_user_input`（1-3 问） | 同上机制 | 同上 |
| 计划提问 | `ask_plan_question` | 同上机制 | 同上 |
| 团队计划审批 | `mode === 'team'` 时 resolve 编排器挂起 | **`team:planApprovalRespond`（独立 case，见 `chatRpc.ts:3986`）** | 同上 |

**门类型分发（缺口补强）**：`agent:toolApprovalRespond` 与 `team:planApprovalRespond` 是**两条独立回执入口**。外部指定 `mode=team` 提交时，计划审批走后者的独立 case——若 `chat.gateRespond` 只映射前者，team 会话的计划审批无法被外部回执，同样会永久挂死。因此：

1. `chat.gate.request` 事件必须携带**门类型标识**（`agent-gate` / `team-plan-approval`），外部据此选择回执参数形态。
2. `chat.gateRespond` 按门类型分发：`agent-gate` → `agent:toolApprovalRespond`；`team-plan-approval` → `team:planApprovalRespond`（载荷为 `{ proposalId, approved, feedbackText? }`）。
3. 实施时需盘点团队编排器是否还有其他挂起等待类型（与 `isThreadFullyIdle` 的「门全空」口径对齐），全部纳入分发表。

**设计要求**：

1. 门事件必须经事件外发通道推给订阅方（`chat.gate.request`）。
2. 外部必须能通过 `chat.gateRespond` 回执（映射 `agent:toolApprovalRespond`）。
3. **可选策略**：允许「只读工具自动放行、其余挂起等外部回执」的默认策略（需需求方确认，见 §9）。
4. 回执幂等语义需实测确认（后到回执的返回码）。

> `docs/agent-debug.md` 已记录相关经验：审批等待器**无超时**，长时间无响应也不会自动拒绝/清理；且涉及 UI 展示的门必须「主进程状态 + DOM」双重取证。

### 6.7 默认智能体设置（P1，小改）

- 在设置 `agent` 域新增 `defaultComposerMode`（取值同 `IdeComposerMode`；写入校验用 `parseIdeComposerMode`）。
- `chat:send` 缺省解析：`payload.mode` → `agent.defaultComposerMode` → `agent`。
- 设置读写复用 `IdeSettingsRpc`（对象域逐子键合并）。
- 决策点：是否支持工作区级覆盖（设置分 global / workspace 两层）。

### 6.8 专属窗口接管态（遮罩）

**前置语义（§6.4.2 已定型）**：专属窗口默认隐藏（`show: false` + `skipTaskbar`），用户日常不可见。本节的接管态仅在**窗口被主动展示**（排查问题、门审批需要人工介入展示等场景）时生效：

- 窗口展示时显示横幅：「⚠️ 此窗口由外部智能体（openclaw）接管，请勿手动操作」。
- 可选半透明遮罩**仅覆盖该窗口**，阻止误点（不覆盖全屏，避免锁死用户桌面）。
- 提供「收回接管」入口，人工抢占即中止外部会话并通知调用方。

**全屏级拦截**（若确需）：范式见 `recorderFullScreen/win.ts`，但需额外处理多屏定位与置顶维护，且会阻断用户全部操作，**不建议默认启用**。

### 6.9 窗口生命周期纪律

专属窗口是 `kind='layout'` 子窗口：关闭/崩溃后 `pushIdeChatEvent` 会**回退宿主窗口**，导致事件串到用户窗口且遮罩消失。

必须补：

1. 专属窗口 `closed` 事件 → **中止该窗口承载的外部会话 + 通知订阅方**（不得裸奔到宿主）。按 §6.4.1 定型，故障半径收敛为该工作区窗口内的会话。
2. 身份键稳定性：窗口根注册/身份解析必须与 `addReference` / folders 组装同源（否则命中既有的 `not-referenced` 类问题）。
3. **惰性创建 + 每调用重建绑定**：窗口不存在时由网关按目标工作区惰性创建（§6.4.2）；`threadWinByThread` 为内存态、重启即失，网关每次外部调用显式注入专属窗口 id，绑定不依赖持久化。
4. 决策：窗口关闭后「自动重建」还是「仅通知」（见 §9）——定型为**按需重建**：下一笔目标工作区的外部调用触发惰性重建，不做后台自动重建。

### 6.10 skill 封装

**双落点**：

| 落点 | 路径 | 面向 |
| --- | --- | --- |
| OpenClaw 技能 | bundled（`OpenClaw/AI 目录/skills`）或 installed（`~/.openclaw/skills`） | openclaw 侧发现与调用 |
| Yuna 内置技能 | `.yuna/skills/<slug>/SKILL.md` | IDE agent 自用/团队共享 |

`SKILL.md` 需包含（对齐既有 frontmatter 约定）：

```
---
name: IDE 智能体对外调用
description: 通过本机 Node API 与 WebSocket 调用 yuna IDE 的工作区/会话/提交能力
slug: ide-agent-gateway
---
```

正文需写清：端口发现（`ready.json`）、鉴权方式、接口清单、**「提交 + 轮询 + 拉取完整结果」推荐流程**、门回执要求、**「WS 非权威」纪律**、常见错误码（`gateway-disabled` / `chat-in-flight` / `thread-not-found` / `no-workspace`）。

### 6.11 功能启用开关（IDE 设置 - 通用，P0 前置）

**需求**：该功能默认不可用，仅当用户在 **IDE 设置 - 通用** 页显式开启「外部网关」开关后才可启用。

**设置项设计**：

| 项 | 取值 | 说明 |
| --- | --- | --- |
| 设置域 | 新增 `gateway` 域（复用 `IdeSettingsRpc` 对象域逐子键合并机制，见 `settingsRpc.ts:206`） | 不挂 `ui` 域，避免外观广播（`broadcastYunaUiSettings`）误带业务开关 |
| 键 | `externalGatewayEnabled: boolean` | **默认 `false`**（稳定性优先：不开启则整条外部链路不存在） |
| 渲染层 | 设置 - 通用页新增开关控件 | 附说明文案：「开启后本机程序可通过外部网关调用 IDE 智能体能力」 |

**生效语义**：

1. **读侧实时**：网关中间件每次请求实时读设置（或经既有设置缓存失效机制），不做长缓存——关闭开关需立即生效，不要求重启。
2. **HTTP**：`/agent-api` 全部路由前置开关校验（§6.3），未启用返回 `gateway-disabled`。
3. **WS**：未启用时拒绝 `subscribe`（断开已订阅连接可选：立即断开或等自然断线，实施时从简——仅拒绝新订阅，存量连接随轮次结束自然失效）。
4. **专属窗口**：开关关闭**不**自动中止运行中的外部会话、**不**销毁专属窗口（避免用户误关导致会话中断）；仅阻止新的外部提交（`chat.send` / `chat.enqueue` 同样返回 `gateway-disabled`）。窗口销毁仍走 §6.9 生命周期纪律。
5. **skill 文档**：`SKILL.md` 需写明前置条件——用户需先在 IDE 设置中开启外部网关，否则收到 `gateway-disabled`。

**为什么默认关闭**：对外暴露面是高风险面，遵循「能力默认最小化」原则；且开关本身是用户对「本机智能体可被外部程序调用」的知情同意。

---

## 七、风险与回归面

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| **会话挂死（最高）** | 只做提交不做门回执 → 永久等待 | 事件通道与门回执成对交付；默认策略明确 |
| **结果不完整（高）** | 用 WS live 当正文源 → 长输出丢开头（20k 尾部截断） | 强制 API 为准；WS 仅过程信号 |
| **身份污染（高）** | 新 surface 漏改 `isEditorSurfaceWindow` / 渲染层白名单 | §6.5 逐项核对 + 实机验收 |
| 暴露面过大 | 直接开 `/api` 给外部 | 独立白名单路由 + API Key |
| 事件串扰 | 专属窗口关闭后事件回落宿主 | §6.9 生命周期纪律 |
| 门双弹/双回执 | 用户窗口与外部同时持门 | 专属窗口用户不可见；回执幂等需实测 |
| 令牌/Key 泄漏 | 长期 Key 落盘 | 复用 `ApiKeyManager`，支持 revoke；不硬编码 |
| 轮询风暴 | 高频 `chat.status` | 退避轮询 + WS 状态事件辅助 |

**待实测确认项**（实施前必做）：

1. `threads:messages` 返回体是否**原样**包含 assistant 完整正文（有无展示层裁剪）。
2. `agent:toolApprovalRespond` 的**幂等/冲突返回码**（双回执场景）。
3. 专属窗口关闭时现有注册表清理与事件回退的**确切时序**。
4. **轮询终态竞态**：末条 assistant 消息落库与 `runningTurns` 清除的先后顺序——若 `isIdeChatRunning` 先于消息落库清除，推荐流程「轮询至 `running === false` → 拉 `thread.messages`」存在拉到不完整末条消息的竞态窗口。实测确认时序；若竞态成立，`chat.status` 终态需附带「末轮消息已落库」信号（如 `lastTurnMessageId`），或延迟清除运行态标记。

---

## 八、分期实施计划

| 阶段 | 内容 | 量级 | 交付判据 |
| --- | --- | --- | --- |
| **P0-1** | 新增 `openclaw-editor` surface + **按工作区窗口粒度**（§6.4.1/§6.4.2/§6.5 全清单） | 中偏小 | 各工作区窗口可惰性创建、独立身份、不污染全局种子、**agent/editor 行为零变化（AC-10）** |
| **P0-2** | 对外网关路由 + API Key 鉴权 + 能力白名单 + **启用开关（§6.11，默认关闭）** | 中 | 鉴权失败拒绝；白名单外 404；开关关闭时全部请求返回 `gateway-disabled` |
| **P0-3** | 身份绑定（外部会话钉到专属窗口，每调用显式注入窗口 id） | 小 | 工作区解析正确；线程归属正确；重启后绑定可重建 |
| **P0-4** | 门回执闭环（`chat.gateRespond`） | 中 | 审批/提问可被外部回执并继续 |
| **P1-1** | 事件外发通道（订阅 + 定向 emit + 节流） | **大** | 多客户端订阅隔离；断线清理 |
| **P1-2** | 默认智能体设置项 + 缺省解析 | 小 | 缺省 mode 生效且可配置 |
| **P1-3** | 接管态 UI（横幅/窗口级遮罩/收回） | 中 | 用户可见接管提示；可收回 |
| **P2** | skill 封装（`SKILL.md` + 示例） | 小 | openclaw 可依文档完成端到端调用 |
| **P3** | headless 无窗口身份（远期） | 大 | 需独立事件投递目标 + 身份登记入口 + 审批闭环齐备 |

**最小可用闭环**：P0-1 ~ P0-4 → 支持「Node API 提交 + 轮询取整段 + 门回执」，先满足需求 2 的「整段」部分；WS 流式（P1-1）随后补。

**headless 为什么不现在做**：`pushIdeChatEvent` 找不到窗口会静默丢弃，需新造投递目标；身份需新造登记入口；审批需无 UI 承载的闭环。三项齐备前做不稳（稳定性优先原则）。

---

## 九、验收标准（AC）

**AC-1 工作区读写**

- 给定：专属窗口已创建且鉴权通过
- 当：调用 `workspace.get` / `workspace.setRoot` / `workspace.addReference`
- 那么：返回该专属窗口自身工作区（非用户窗口），且**全局「上次工作区」不被改写**（另开用户窗口验证）

**AC-2 会话历史**

- 当：调用 `thread.list` → `thread.messages`
- 那么：仅返回该专属窗口工作区范围内的会话；消息条数与落盘一致

**AC-3 取完整输出（不省略）**

- 给定：提交一个会产生**超 2 万字符**输出的任务
- 当：轮询至 `running === false` 后调 `thread.messages`
- 那么：末条 assistant 正文**完整**（含开头），长度显著大于 2 万字符

**AC-4 提交与模型/智能体**

- 当：`chat.send` 分别指定 `mode=plan` / `mode=team`、显式 `modelId`、缺省两者
- 那么：缺省 mode 取设置中的默认智能体；缺省 model 取 `defaultModel`；指定值生效

**AC-5 并发不脏写**

- 给定：同一 thread 已在运行
- 当：再次 `chat.send`
- 那么：返回 `chat-in-flight`，不产生第二条并发轮

**AC-6 门闭环**

- 给定：任务触发工具审批 / 结构化提问
- 当：外部经事件通道收到门事件并回执
- 那么：会话继续推进至终结；无永久挂起

**AC-7 窗口隔离与生命周期**

- 当：创建专属窗口 + 开启接管态 → 用户在主窗口操作 → 关闭专属窗口
- 那么：用户窗口无外部会话事件串入；专属窗口关闭后外部会话被中止且订阅方收到通知

**AC-8 鉴权**

- 当：无 Key / 错误 Key 调用网关
- 那么：拒绝且不泄露内部错误细节；白名单外 action 返回未授权

**AC-9 启用开关（默认关闭）**

- 给定：API Key 正确
- 当：设置中「外部网关」开关为关闭状态，调用任意 `/agent-api` 接口与 WS `subscribe`
- 那么：全部返回 `gateway-disabled`，不产生任何会话副作用
- 当：在设置 - 通用页开启开关后重试
- 那么：接口正常可用；再次关闭开关后新请求立即被拒，且运行中的外部会话不被动中止、专属窗口不销毁

**AC-10 既有窗口回归（P0-1 交付判据）**

- 当：完成 §6.5 全清单改造后，开 editor 窗口挂载工作区
- 那么：不写全局「上次工作区」种子，布局存储键仍为 `void-shell:editor:*`（行为与改造前一致）
- 当：开 agent 窗口并操作子窗口（editor/终端面板等）
- 那么：子窗口查找/绑定行为与改造前一致（`layout:agent` / `layout:editor` 键值未变）
- 且：全仓 `pnpm run typecheck` 通过（穷尽 switch 的编译报错即为改造点核对清单）

---

## 十、待确认项（实施前需需求方拍板）

> 已拍板项移出本清单：窗口粒度 = 按工作区一窗口（§6.4.1）；窗口可见性 = 默认隐藏（§6.4.2）；渲染形态 = 最小壳（§6.4.2）；窗口关闭处置 = 按需重建（§6.9-4）；功能启用开关 = 设置-通用、默认关闭（§6.11）。

1. **遮罩范围**：窗口级接管态（推荐）／真·全屏拦截？
2. **人工可否抢回**：允许「收回接管」中止外部会话吗？
3. **API Key 来源**：复用 `ApiKeyManager`（网关 key）／为外部工具单独签发？
4. **默认智能体覆盖粒度**：仅全局／同时支持工作区级覆盖？
5. **门默认策略**：只读工具自动放行、其余挂起等外部回执（推荐）／一律必须外部回执？

---

## 十一、附：关键证据索引

| 主题 | 位置 |
| --- | --- |
| 对外挂载（/api、/public-api、/manage-api）与端口写入 | `src/main/utils/nodeServer/index.ts`（`app.use` 段、`writeDebugReadyFile`） |
| 端口发现 | `src/main/utils/debugReady.ts`（`ready.json` / `ready-ide.json`） |
| socket 注册（仅 `/socket/`、请求-响应） | `src/main/utils/nodeServer/utils/registerSocket.ts:26` |
| 全量业务路由枚举 | `src/main/utils/nodeServer/consts/router.ts` |
| 公开路由白名单 | `src/main/utils/nodeServer/consts/publicRouter.ts`、`publicRouter/index.ts` |
| API Key 管理 | `src/main/utils/nodeServer/server/gateway/ApiKeyManager.ts`、`backgroundInit.ts:49-51` |
| IDE 路由常量 | `router.ts:1392-1420` |
| 提交/并发门/门回执 | `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts:3697` / `:1666` / `:3986` |
| 运行态与空闲判定 | `chatRpc.ts:1873` `isThreadFullyIdle`、`:1775` `readThreadWin` |
| 工作区 RPC 与 editor 判定 | `src/main/utils/nodeServer/server/ideAsync/workspaceRpc.ts:1016-1018` |
| 设置域 | `src/main/utils/nodeServer/server/ideAsync/settingsRpc.ts` |
| 事件推送（只进窗口） | `ideChatService.ts:765` / `:8661` |
| live 尾部截断 20k | `ideChatService.ts:595-597` |
| 模型解析链 | `ideChatService.ts:7956-7973` |
| 智能体枚举 | `chatModeCore.ts:8-16` |
| 窗口类型与 surface | `src/main/utils/routerWin/ide/yunaAppWindow.ts:31` / `:83` / `:510-534` / `:592` / `:620` |
| 托盘主窗口选取 | `src/main/utils/routerWin/ide/yunaAppTray.ts:14-38` |
| 遮罩范式 | `src/main/utils/routerWin/recorderFullScreen/win.ts:42-111` |
| 渲染层 surface 白名单 | `AppMainWorkspace.tsx:352-355` / `:359` / `:1321-1336` / `:1397` |
| 扩展宿主引导判定 | `src/renderer/packages/ide/ideEntry.tsx:33-45` |
| 布局类型 | `shellLayoutStorage.ts:4` |
| skill 发现与约定 | `src/main/utils/aiRuntime/skills/systemSkillSources.ts`、`.yuna/skills/*/SKILL.md` |
| openclaw 正向链路 | `src/main/utils/openclaw/gateway/manager.ts` |
| RPC 调用约定（信封/`yunaWinId` 约束） | `docs/agent-debug.md` 第四节 |
