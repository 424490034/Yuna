# IDE 自主任务调度器与电脑自主操作 — 落地设计

> 日期：2026-11-02
> 状态：调研完成，设计定稿，待排期实施（暂不启动 Idea 工作流）
> 总定位：为 IDE 内核补齐「自主任务调度 + 完整电脑自主操作」平台能力——**微信/QQ、B站/知乎日报均为该能力之上的场景模板，不是孤立功能点**
> 首批场景：① 刷站日报（B站 + 知乎热榜，读内容写日报）② 聊天记录日报（微信/QQ 可视区读取 → 记录沉淀 + 意图分析）

---

## 一、背景与问题定位

IDE yuna 内核（`aiRuntime/ide/chat/ideChatService.ts` 的 Vercel AI SDK 工具面）当前**只有对话触发**：轮次全部由用户消息发起（续跑/steer/goal 均为活跃轮的伴生机制）。调度能力（cron）存在于 OpenClaw 网关侧（`cron.add` → `kind:'agentTurn'` + `sessionTarget:'isolated'`），但 OpenClaw 轮次与 IDE 内核之间存在两个断路：

1. **工具面断路**：`syncMcpServersToOpenClaw`（`src/main/utils/nodeServer/server/ai/mcp.ts#L49`）明确过滤 `!s.isBuiltin`，内置 MCP server（含本次集成的 feedScroll / videoVision，均为 inMemory 形态）不会同步给 OpenClaw agent；inMemory transport 也无法跨进程。
2. **能力断路**：OpenClaw 自主轮没有 IDE 内核的视觉兜底、审批门、无头门策略；产出质量与安全面弱一档。

因此「自主刷站日报」的正确落点是 **给 IDE 内核补一个自主任务调度模块**，让自主轮跑在 IDE 线程上，工具面/视觉兜底/能力设置全部原生生效。

## 二、调研结论（现成设计盘点）

### 2.1 DSH 侧机制还原（feed-scroll 原版，最完整参照）

DSH 生态没有现成调度器。`@deepseek-ai/cordis-plugin-timer@1.1.4` 仅为生命周期托管的 `ctx.interval/timeout/throttle`（随上下文销毁自动清理），无 cron、无持久化。feed-scroll 插件的自主性完全是自写实现（原版 `index.js#L820-970`）：

```
setInterval(tick, 60_000).unref()          ← 60 秒心跳（非 cron 表达式）
  ↓ tick：
  安静时段判定（quietFrom 09:00 – quietTo 23:00）
  每日上限（maxPerDay）+ 最小间隔（minGapMinutes）+ 首刷错峰（新目标 +index×10min）
  找到点目标 → 会话不在则走 restore 恢复通道 → agent.followup 注入轮次
  ↑ 状态记账全在账本：lastWakeAt / dayCount / dayKey / lastMissedAt / lastError
```

**可移植的语义**：心跳 + 状态账本 + 注入式触发 + 失败记账 + 错峰。**不移植的**：会话恢复补丁（dsh-qqbot 专有；yuna 线程快照持久化，无回收问题）、QQ 白名单发送（yuna 走 notify/系统通知/线程落盘）。

### 2.2 调度引擎：croner@10.0.1 已在依赖树

- 零依赖、TypeScript 原生、支持 cron 表达式 / 固定间隔 / 一次性日期，主进程直接可用，**不新增依赖**。
- omp 上游（`@mariozechner/pi-coding-agent`）经全量扫描**无任何调度模块**，不能提供现成件。
- openclaw 网关的 cron 为平台私有实现（触发 openclaw agent），不复用。

### 2.3 IDE 侧已有资产（拼图清单）

| 资产 | 位置 | 在本设计中的角色 |
|---|---|---|
| 无头轮执行缝 | `nodeServer/server/channels/ChannelTurnRunner.ts` | 触发通道参照：`setHeadlessTurnPolicy` → `runChatRpcAction('chat:send')` → `clearHeadlessTurnPolicy` |
| 无头门三档策略 | `aiRuntime/ide/chat/channelHeadlessGateCore.ts`（strict / readonly_auto / permissive） | 自主轮的安全策略（readonly_auto 档） |
| 轮次管线 | `aiRuntime/ide/chat/ideChatService.ts` `runIdeChatTurn` | 自主轮的实际执行体（含视觉兜底、能力设置门控） |
| 持久化范式 | `nodeServer/store/ai/mcp.ts`（SQLite 建表/列迁移/seed 幂等） | 任务表的实现范式 |
| 桌面通知 | `utils/ElectronNotification.ts`（`sendNotification` / `winNotification`，自绘通知窗 + onClick 回调） | 汇报通道之一 |
| 应用内通知 | `aiRuntime/mcp/builtins/autonomyTools` 的 `notify`（IPC 广播） | 汇报通道之二 |
| 场景工具面 | builtin MCP：`feedScroll`（feed_scroll/feed_read，B站 11 源 + 知乎热榜）、`videoVision`（video_read 支持 B站 BV 直读：字幕 OCR 零视觉 token + 关键帧） | 自主轮的"找"与"看" |

### 2.4 知乎能力边界（vendor 实测）

- `zhihu-hot` 源（`feedScroll/vendor/sources.js#L177-207`）可用：返回热榜条目 `title + excerpt(110字) + detail_text + answer_count/follower_count + url`，免登录。
- 知乎**正文**需登录态，vendor 原版即不支持（`feed_read` 会如实返回失败）。
- 一期定位：知乎做「热榜速览」级日报（标题 + 摘要 + 热度数据 + 模型点评）；正文级阅读列为二期（内置浏览器登录态方案）。

## 三、架构总览

```
┌─────────────────────────── IDE 主进程 ───────────────────────────┐
│                                                                  │
│  ideScheduler（新增模块，aiRuntime/ide/scheduler/）               │
│  ├─ croner 调度引擎（cron 表达式 / every 间隔 / once 一次性）      │
│  ├─ 任务表（SQLite，沿 mcp store 范式：enabled/schedule/message/   │
│  │   threadId/quietHours/maxPerDay/lastRunAt/lastError/补跑标记） │
│  ├─ 到点判定纯核（安静时段/每日上限/最小间隔/错峰/补跑，可单测）    │
│  └─ 触发器：无头轮派发                                             │
│       setHeadlessTurnPolicy(threadId, readonly_auto 门)           │
│       → runChatRpcAction('chat:send', [任务消息])                  │
│       → 轮次结束 clearHeadlessTurnPolicy                          │
│                                                                  │
│  自主轮（IDE 线程，原生工具面）：                                   │
│    feed_scroll(找) → feed_read / video_read(看：字幕OCR/关键帧)    │
│    → 模型写日报 → notify(应用内) + 系统通知 → 日报落线程           │
│                                                                  │
│  能力设置遵循（用户决策）：browserEngine builtin/external、        │
│  computerEnabled、多模态开关、视觉兜底 vision 角色——              │
│  自主轮不另配工具面，与手动对话完全同源                             │
└──────────────────────────────────────────────────────────────────┘
```

**核心原则：自主轮 = 一个"没有人发消息的普通对话轮"。** 除触发源与无头门外，一切行为（工具面、审批、能力开关、视觉兜底）与用户手动对话完全一致，不引入第二套工具装配。

## 四、核心决策记录

### 决策 1：调度引擎用 croner（树内已有），不引新依赖

- `croner@10.0.1` 零依赖、TS 原生，三种调度形态（cron 表达式 / `every` 间隔 / `at` 一次性）与既有 `cron_create` 参数面（三选一）对齐，用户心智一致。
- 不用 openclaw cron（触发的是 openclaw agent，工具面断路）；不用 node-cron/node-schedule（无增益且增依赖）。

### 决策 2：模块布局与归属

```
src/main/utils/aiRuntime/ide/scheduler/
├── schedulerCore.ts          纯核：到点判定/安静时段/每日上限/最小间隔/错峰/补跑判定（零依赖，可单测）
├── schedulerTypes.ts         任务表 schema 与触发请求类型
└── IdeSchedulerService.ts    croner 实例管理 + 任务表读写 + 无头轮派发 + 生命周期（app ready 启动 / 退出停表）

src/main/utils/nodeServer/store/ai/scheduler.ts   任务表持久化（沿 mcp.ts 建表/列迁移范式）
```

调度器生命周期：主进程 ready 时加载任务表并按任务注册 croner job；设置变更（增删改任务）即时生效（重建对应 job）；应用退出随进程消亡（补跑机制兜底错过的时间点）。

### 决策 3：触发通道复用「无头轮缝」，不碰 bot 域

`ChannelTurnRunner` 已验证的缝（`#L141-161`）直接复用，但**不依赖 bot 渠道**，抽公共化为调度器自有实现：

```ts
// 到点触发（伪码）
await setHeadlessTurnPolicy(threadId, {
  headlessToolGate: createHeadlessGate('readonly_auto', workspaceRoots),
  suppressAutoContinuation: true,
});
try {
  await runChatRpcAction('chat:send', [{ threadId, text: task.message }], yunaWinId);
  await bridge.completion;   // 轮次完成/失败回收
} finally {
  await clearHeadlessTurnPolicy(threadId);
}
```

派发目标线程由任务表指定（创建任务时绑定既有线程，或一键预置时新建专用线程）。

### 决策 4：无头策略 readonly_auto + 写类任务级预授权

- 刷站日报全链路只读（feed_scroll/feed_read/video_read/notify）→ `readonly_auto` 档下读类工具自动放行。
- 写类动作（如未来场景的 `computer`）默认仍逐次弹卡——但无头轮无人确认会卡轮。故任务表增加 `preauthorizedTools?: string[]` 字段：创建任务时显式声明预授权工具白名单，无头门按白名单放行。**一期刷站场景不预授权任何写工具**。

### 决策 5：任务表持久化 + missed 补跑

表结构（SQLite，沿 mcp store 范式）：

| 列 | 类型 | 说明 |
|---|---|---|
| id | text PK | 确定性 id（`sch.<name>`） |
| name | text | 任务名（唯一） |
| enabled | integer | 启停 |
| scheduleKind / scheduleValue | text | `cron:表达式` / `every:分钟数` / `at:时间戳` |
| message | text | 到点注入的用户消息（任务提示词） |
| threadId | text | 派发目标线程 |
| workspaceRoot | text | 轮次工作区根 |
| quietFrom / quietTo | integer | 允许执行的小时段（可空=全天） |
| maxPerDay | integer | 每日轮次上限（0=不限） |
| preauthorizedTools | text(JSON) | 预授权工具白名单（一期恒空） |
| lastRunAt | integer | 上次触发时间戳 |
| lastDayCount / lastDayKey | integer/text | 当日轮次记账 |
| lastStatus / lastError | text | 上次结果（completed/failed/missed） |
| createdAt / updatedAt | integer | 时间戳 |

补跑语义：启动加载任务表时，若 `lastRunAt` 距 `now` 超过一个调度周期且当日轮次未耗尽 → 记 `lastStatus='missed'` 并立即补跑一次（每任务最多补一次，防风暴）。

### 决策 6：浏览器/能力完全遵循 IDE 设置（用户决策）

自主轮**不引入任何新的能力开关或工具面配置**：

| IDE 设置 | 对自主轮的作用 |
|---|---|
| `capabilitySettings.browserEngine` | 读网页走内置浏览器（`mcp__browser__*`）或外置浏览器（`browser` 能力工具），与手动对话同源 |
| `capabilitySettings.computerEnabled` | 桌面操作工具是否出现在自主轮工具表 |
| `models.multimodalByModelId` + 视觉兜底 `roleModels.vision` | 视频关键帧/截图的读图路径（本次已实现的视觉兜底在自主轮同样生效） |
| MCP 设置页 server 启停 | feedScroll / videoVision 未启用时自主轮无"找/看"工具，场景预置时引导启用 |

调度器只在**创建任务时做一次前置校验**（目标线程工具面是否具备场景所需工具），缺失时在任务详情中提示，不运行时强拉开关。

### 决策 7：汇报通道（双通道一期 + 渠道推送三期）

| 通道 | 阶段 | 机制 | 依赖 |
|---|---|---|---|
| ① 写入会话线程（主通道） | P2 起 | 日报正文由模型直接产出在任务线程内，完整过程（找/看/写）可回放 | 无 |
| ② 桌面通知（提醒通道） | P2 起 | 轮次完成时由**服务侧**（非模型）发送系统通知（`ElectronNotification.sendNotification`，标题=任务名，正文=轮次完成/日报摘要，onClick 聚焦目标窗口与线程）；轮内模型可调 `notify`（应用内）播报中间发现 | 无 |
| ③ **渠道推送**（远端通道） | **三期** | 任务绑定渠道会话（QQ 群/私聊、飞书等），轮次完成后派发器经渠道适配器出站推送日报（文本/图片），对齐 feed-scroll 原版「封面+链接进群」的分享语义 | **`ide机器人渠道统一` 文档 P0 + P1（QQ 渠道 dsh-qqbot 继承）完成** |

一期/二期走 ①②（零外部依赖）；③ 为汇报通道的完整形态——此前因无渠道面而裁剪的 feed-scroll 分享链路，在渠道统一完成后原生补全。

通知（①②）为**服务侧收口**而非模型职责，保证"轮次失败/超时"也有通知可依（失败通知带 lastError 摘要）。

**无头轮通知可达性论证**（防止实施时被误过滤）：

| 层 | `notify` 的判定 | 结论 |
|---|---|---|
| 无头门 | 非 shell / 非写类 / 不在只读白名单 → 走默认分支放行（`channelHeadlessGateCore` 仅硬卡 shell 三档与 Write/Edit） | 放行 |
| MCP 源级审批 | 判定为反向门：仅 `disabledAutoApproveTools` 命中才转 prompt（`mcpSourcePolicy.resolveMcpSourceToolAccess`）；notify 不在名单 → `approval:'auto'` | 自动批准 |
| server 可用性 | autonomyTools `autoStart: true`，无头轮走同一 `buildIdeToolSet` 聚合 | 工具在表 |

实施约束：任何对无头门/审批白名单的改动**不得把 `notify` 归入需审批类**（它是纯输出原语，无环境副作用）；落地 P2 时需验证 builtin 会话实例的渠道上下文注入（notify 默认投递目标在无头轮的取值）。

### 决策 8：内容源深度分层（B 站 + 知乎双源）

两源均存在「免登录层 → 登录态层」两档能力，按阶段推进：

**B 站**：

| 层级 | 能力 | 依赖 | 状态 |
|---|---|---|---|
| 一期·免登录层 | 多源拉取（热门/排行/搜索/热搜词）、简介、热评、关键帧雪碧图、视频直读 720P、**内嵌字幕 OCR**（video_read 渲染字幕文本） | 无 | ✅ 已具备 |
| 二期·登录态层 | 字幕轨接口（多数视频字幕需登录态）、1080P 直读（`DSH_BILIBILI_COOKIE` 等价配置）、UP 主动态 | B站 cookie 注入 | 排期 |

- 一期日报的 B 站路径已完整可用：feed_scroll 找 → video_read 读（OCR 字幕零视觉 token）→ 模型总结。
- 二期 cookie 注入位置：videoVision vendor 经环境变量读取（`DSH_BILIBILI_COOKIE`），落地时由 yuna 托管配置（设置页录入 → 派发轮次 env 注入），vendor 零改动。
- **评论/弹幕互动属写类高风险动作**：涉及账号风控与社区规范，不进自主任务白名单（`preauthorizedTools` 恒不含），如需人工确认交互走交互轮而非自主轮。

**知乎**：

| 层级 | 能力 | 依赖 | 状态 |
|---|---|---|---|
| 一期·免登录层 | 热榜结构化字段（title + excerpt 110 字 + detail_text + 热度数据），模型基于摘要点评 | 无 | ✅ 已具备 |
| 二期·登录态层 | 问题正文/答案全文阅读 | 内置浏览器知乎登录 profile | 排期 |

- 一期日报对知乎只消费热榜结构化字段，**不读正文**。
- 二期增强：自主轮在内置浏览器（用户已登录知乎的 profile）打开问题页读答案——依赖浏览器 profile 登录态治理，另行立项。

### 决策 9：内容源扩展模型——模板化框架 × 逐站适配件 × 浏览器通用路线

**分层定性**：本设计的自动化能力不是铁板一块，复用度按层递减——

| 层 | 定性 | 新站复用度 |
|---|---|---|
| 调度器（任务表/croner/无头轮派发/补跑） | **模板化** | 100%——新站 = 任务表一行 + 提示词 |
| 授权模型 / 审计 / 汇报通道 / 意图级验收基建 | **模板化** | ~100%（验收需新 fixture 页） |
| 内容源"找"工具（feedScroll `sources.js`） | **逐站定制适配件** | 0%——每源单独的 API 端点/风控头/字段映射 |
| 内容源"读"工具（videoVision `bili.js`） | **逐站定制适配件** | 低——playurl 直读/雪碧图/字幕接口均为 B站专有 |
| 浏览器通用读取（open + snapshot/截图 + 视觉兜底） | **模板化** | 100%——零适配代码，任何网站 |

**新站接入决策树**（以抖音为例）：

```
有稳定免登录公开 API？
  ├─ 是 → 路线 1：feedScroll 加适配件（0.5-2 天/站；最省 token、最稳）——B站/知乎即此路线
  └─ 否 → 路线 2：浏览器通用读取（零适配代码；agent 用 open+snapshot/截图+视觉兜底
          像人一样浏览；token 成本高一档，受登录墙/风控制约）
两者皆可 → 路线 3 混合：API 拉列表（便宜）+ 浏览器读详情（通用）
先决 spike：浏览器打开目标站 → snapshot/截图实测可读内容量 → 据此选路线
```

**抖音实例分析**：

1. 无免登录公开 API（web 端签名风控强、内容接口登录墙）→ 适配件路线性价比极低，**只能走浏览器路线**（路线 2）；
2. video_read 直读失效：抖音直链时效签名；且内容为"画面+音乐"形态（字幕少）——OCR 路线价值低，依赖**截图+视觉兜底**（看画面）与 ASR hook（听声音，DSH_ASR_CMD 等价注入）；
3. 内容形态为流式娱乐流，定位「热点速览」而非深读日报。

**与 11.6 场景模板体系的关系**：场景模板（任务配置层）永远模板化；工具面扩展（适配件）按本决策树逐站评估——**框架不重写，适配按需写，无 API 的站浏览器兜底**。

## 五、文件改动清单

| 类型 | 文件 | 内容 |
|---|---|---|
| 新增 | `src/main/utils/aiRuntime/ide/scheduler/schedulerCore.ts` | 到点/安静时段/上限/间隔/错峰/补跑判定纯核 |
| 新增 | `src/main/utils/aiRuntime/ide/scheduler/schedulerTypes.ts` | 任务 schema 与触发请求类型 |
| 新增 | `src/main/utils/aiRuntime/ide/scheduler/IdeSchedulerService.ts` | croner 管理 + 派发 + 生命周期 |
| 新增 | `src/main/utils/nodeServer/store/ai/scheduler.ts` | 任务表持久化（沿 mcp store 范式） |
| 新增 | `src/main/utils/aiRuntime/ide/scheduler/__tests__/*.test.ts` | 纯核单测 + 派发接线单测 |
| 新增 | `src/main/utils/nodeServer/router/ai/scheduler.ts` + 路由注册 | 任务 CRUD 的 nodeServer 面（设置页消费） |
| 改动 | 主进程启动装配点（app ready 处） | 启动 IdeSchedulerService（幂等单例） |
| 二期 | 设置页「自主任务」UI 区块 | 任务列表/新建/启停/最近结果展示 |

## 六、场景预置：「刷站日报」任务模板

一键预置（设置页按钮或对话内让模型调 cron 类工具创建）默认参数，语义照抄 feed-scroll 账本：

```
name: 刷站日报（B站 + 知乎热榜）
scheduleKind: every / cron（如 0 10,15,20 * * *）
message:
  「执行每日刷站日报：先 feed_scroll(source=bilibili-rank) 与 feed_scroll(source=zhihu-hot)
   各拉一轮热榜；对值得深入的第 1-2 条 B 站视频用 video_read 读字幕要点；
   汇总成日报（B站看点 / 知乎热榜速览 / 一句话总结），写入本线程。
   刷不到有意思的内容就简短说明，不凑数。」
threadId: 专用日报线程（预置时新建）
quietHours: 09:00–23:00；maxPerDay: 3；首跑错峰：创建时间 +随机 0-10min
preauthorizedTools: []（只读场景）
```

## 七、分阶段实施计划

| 阶段 | 内容 | 预估 |
|---|---|---|
| P1 调度核心 | schedulerCore 纯核 + 任务表 + croner 服务 + 无头轮派发接线 + 单测（含 fake clock） | 2-3 天 |
| P2 场景串联 | 「刷站日报」「聊天记录日报（L0）」模板预置 + notify/系统通知收口 + **意图级验收基建**（fixture 站点/审计流水导出/env 门控）+ 端到端验证（含微信/QQ AX spike 分流） | 3-4 天 |
| P3 授权模型 | L1 任务级预授权（应用×动作白名单）+ 操作审计流水 + 永久黑名单（含黑名单拦截用例） | 2-3 天 |
| P4 设置页 UI | 自主任务列表/新建/启停/最近结果 + 操作流水回放 | 2-3 天 |
| P5 压测与二期 | 12.5 全维度压测 + 知乎/B站登录态（cookie 安全录入+env 注入）+ 更多场景模板 | 另行排期 |
| **三期 渠道推送** | 汇报通道升级为渠道推送（QQ/飞书），任务绑定 `reportChannel` + 适配器出站（**前置：渠道统一文档 P0+P1 完成**，见第十三章） | 渠道线完成后 2-3 天 |

## 八、风险与对策

| 风险 | 对策 |
|---|---|
| 应用未开不跑 | missed 补跑（每任务启动补一次）；文档明示"桌面应用需在运行" |
| 自主轮写类动作无人审批卡轮 | 一期纯只读 + `preauthorizedTools` 恒空；写类场景二期带任务级预授权设计 |
| 轮次成本失控 | maxPerDay + quietHours + video_read 字幕 OCR 路径零视觉 token；任务级每日记账 |
| 无头轮与用户手动轮并发同线程 | 沿用 `runningTurns` 同线程互斥（重复触发返回错误，调度侧记 lastError 下次再试） |
| 知乎反爬/接口变动 | vendor 隔离在 feedScroll 内，热榜接口失效仅降级该源，不伤其他 |
| 视觉兜底模型未配置时读图退化 | video_read 主路径为字幕 OCR（文本），不依赖视觉；关键帧路径降级为返回图片链接 |

## 九、验收标准

1. 创建「刷站日报」任务后，到点自动在目标线程产生一轮自主对话，完成 找→看→日报 全链路，日报落线程；
2. 轮次完成/失败均有系统通知，onClick 聚焦对应窗口线程；
3. 安静时段外不触发、达 maxPerDay 不触发、应用重启后 missed 补跑一次；
4. 自主轮内 `browserEngine` 切换 builtin/external 后，读网页工具随之切换（与手动对话一致）；
5. 全部纯核逻辑 jest 覆盖（到点/安静/上限/错峰/补跑），typecheck/eslint/rules:check 通过。

## 十、扩展调研：微信 / QQ 的接入形态（电脑控制路线）

> 本章为能力总纲（第十一章）之上的一个场景点调研；微信/QQ 只是 `computer` 通用能力之上的首批应用之一。

### 10.1 dsh 插件生态现状：清一色 bot 协议，无电脑控制形态

对 dsh 插件市场与社区目录（dsh.so / dshplugin.store / awesome-dsh-plugin）的调研结论：

| 插件 | 渠道 | 接入形态 |
|---|---|---|
| `@tencent-connect/dsh-qqbot` | QQ | 官方 QQ Bot API（群机器人，需管理员开启） |
| `pan17/dsh-wechat` | 微信 | 腾讯 **iLink bot 协议**（进程内插件）：双向文本/图片/文件/语音、微信侧斜杠命令、审批卡与提问回传、`send_wechat` 主动推送 |
| `xmanrui/dsh-im` | 9 渠道（飞书/微信/钉钉/企微/QQ/Slack/Telegram/Discord/WhatsApp） | 扫码或 bot 凭据接入的 IM bot |
| `@wenbin-wb/dsh-bridge` | 微信/QQ/飞书/Telegram 等 | 多通道远程访问 bot（全生命周期对话 + 安全认证） |

**结论：dsh 生态没有"通过电脑控制（UIA/键鼠模拟）操作微信/QQ"的插件**——生态标准路径是 bot 协议（稳定、可接收消息、有官方/半官方凭据体系），电脑控制形态在此生态缺席。

### 10.2 电脑控制路线的可行性参照（非 dsh 生态）

Python 侧的 wxauto / wxautox4 系列验证了该路线的技术可行性：基于 **Windows UI Automation** 驱动本人已登录的微信桌面客户端（读窗口控件、AX 定位、模拟输入发送），覆盖消息收发、文件传输、群管理；同时其技术边界声明值得照抄——「不做协议破解、DLL 注入、身份验证或风控规避」。

这与 yuna `computer` 能力工具（win32 后端：`capture` + `input` + `ax` 无障碍树）**是同一技术路线**——即 yuna 无需任何插件，`computer` 工具原生具备驱动微信/QQ 桌面端的潜力。

### 10.3 yuna 侧的三条候选路线评估

| 路线 | 形态 | 优势 | 风险/成本 | 评估 |
|---|---|---|---|---|
| A. bot 协议 | 对接 dsh-wechat 同源协议（iLink）/ QQ 官方 bot | 可收消息（双向）、稳定、风控低 | 需接入协议栈与凭据体系 | 远期，另立项 |
| B. `computer` 工具原生驱动 | 自主轮/交互轮用 ax 树 + 键鼠操作微信 4.x / QQ NT 桌面端 | **零新增依赖**，yuna 已有全部能力件 | AX 树暴露度需实测（QQ NT 为 Electron，微信 4.x 待验证）；有账号风控不确定性；写类动作须走审批卡 | 可行，作为「个人辅助」定位小步验证 |
| C. 专职 MCP server（仿 blender-mcp 模式） | 微信/QQ 注入式桥 + MCP server | 功能最完整 | 注入/协议逆向属 wxauto 明确排除的边界，合规与封号风险高 | **不做** |

### 10.4 若走路线 B 的落地要点（备忘）

1. **先实测**：用 `computer` 工具的 `windows`/`ax` 读微信 4.x 与 QQ NT 的无障碍树，评估控件语义完整度（聊天列表/输入框/发送按钮是否可语义定位）；
2. **只读先行**：一期只做「读未读消息摘要」类只读动作（免审批、无风控写入面），发消息等写类动作一律走审批卡人工确认；
3. **定位边界**：明确为「本人已登录账号的个人辅助工作流」（与 wxauto 同一边界声明），不做多账号、不做绕风控、不做批量群发；
4. 与本调度器的关系：可作为自主任务的一种场景模板（如「定时汇总微信未读要点」），复用任务表与无头门，无需改调度器。

### 10.5 场景设计：聊天记录收集与意图分析（目标场景定稿）

**目标**：定时收集本人微信/QQ 的可视区聊天内容，做记录沉淀与意图分析（待办识别/要点归纳/关系图谱式积累）。

**读取路线决策树**（以 spike 实测结果分流）：

```
spike：computer 工具对微信 4.x / QQ NT 各执行 windows → window → ax → screenshot
  ├─ AX 树完整（会话列表/消息气泡/输入框可语义定位）
  │    → 主路线：ax 读取（结构化文本，token 省、可精确到会话）
  │      windows 枚举 → window(id) → ax → 未读会话定位 → 逐会话读消息区文本
  └─ AX 树残缺（自绘渲染语义不足）
       → 主路线：screenshot + 视觉兜底（多模态模型读屏，本轮已落地的 vision 角色兜底）
         逐屏截图 → 模型读图提取聊天要点（成本高一档，作降级路线）
```

**自动化形态**（复用调度器，零改动）：

```
任务模板「聊天记录日报」
  schedule：every/cron（如每日 20:00）
  message：读取微信/QQ 可视区未读消息 → 归纳要点与意图 → memory_save 记录 → 输出日报
  无头门：readonly_auto（windows/ax/screenshot/value 全为 read 档，免审批无人值守）
  产出：日报落任务线程 + memory 沉淀 + 桌面通知
```

**记录与意图分析的落点**：

| 落点 | 用途 | 既有设施 |
|---|---|---|
| 会话线程 | 日报正文与读取过程回放 | 任务线程（本设计自带） |
| memory_save | 跨轮记忆（联系人偏好/待办承诺/意图脉络积累） | `aiRuntime/core/tools/builtins/Memory*Tool` |
| kb 知识库 | 结构化沉淀（可选，二期） | kb__manage（审批门内） |

**边界（硬约束）**：

1. 只读可视区内容；**历史全量记录不在屏幕上的部分读不到**——全量归档走官方聊天记录导出（另行评估），不逐屏滚动搬运；
2. 只读不写：不模拟发送、不点击任何发送类控件（`preauthorizedTools` 恒空）；
3. 微信/QQ 桌面端需已登录且窗口存活；yuna 运行中；
4. 分析产物为个人辅助用途，驻留本地（userData），不出域。

## 十一、电脑自主操作平台能力总纲（总定位）

**关键结论先行：`computer` 能力工具本身就是通用电脑操作（general computer use）原语，并非微信/QQ 专用件。** 通用能力件已经齐备，缺的不是"操作能力"，而是「自主化封装层」——调度、授权、审计、场景模板。本章把散落在前文的能力件收拢为平台总纲。

### 11.1 能力现状盘点：通用原语已齐

| 原语 | 能力件 | 状态 |
|---|---|---|
| **语义操作**（首选） | `computer` 的 AX 路线：`windows` 枚举 → `window(id)` → `ax` 无障碍树（`ref=eN` 语义引用）→ `ref`/`focus`/`type`/`click` | ✅ 已实机验收（win32 后端） |
| **视觉操作**（兜底） | `screenshot`（base64 PNG）+ 坐标类 `move`/`click`/`doubleClick`/`drag`/`scroll` + 视觉兜底模型给坐标 | ✅ 原语齐（坐标定位依赖多模态/视觉兜底模型） |
| **文本通道** | `clipboard.read/write`、`value`/`attributes`/`bounds` 元素精读 | ✅ |
| **系统通道** | 终端域 `run_command`（pwsh 脚本自动化，审批门内） | ✅ |
| **执行隔离** | Bun worker 独立线程 + 监督器（超时/崩溃重启） | ✅ |
| **审批分档** | read（观察免审批）/ exec（执行需审批）双档 + 无头门三档 | ✅ |
| **浏览器面** | 内置/外置双引擎（`browserEngine` 设置） | ✅ |

对照 UI-TARS 式通用 computer use 的能力清单，**原语层无缺口**。差距集中在下述封装层。

### 11.2 缺口：自主化封装层四件

| 件 | 状态 | 归属 |
|---|---|---|
| ① 触发（定时/事件驱动的无人值守轮次） | ❌ IDE 内核缺失 | **本设计第 III-V 章（ideScheduler）** |
| ② 授权模型（无人值守时执行类动作怎么办） | ❌ 缺失 | 本章 11.3（核心设计） |
| ③ 审计与回放（自主操作了什么，可回溯） | ❌ 缺失 | 本章 11.5 |
| ④ 场景模板体系（把场景固化为可一键创建的任务） | ❌ 缺失 | 本章 11.6 |

### 11.3 授权模型：三级授权体系（本总纲的核心设计）

电脑操作与文件操作的本质差异：**没有 git 兜底，动作不可逆**（发消息/删文件/点确认都不可撤）。因此无人值守的电脑操作必须分级授权：

| 级别 | 范围 | 机制 |
|---|---|---|
| **L0 观察自主** | `windows`/`window`/`ax`/`screenshot`/`elementAt`/`value`/`bounds`/`clipboard.read` 等全部 read 档动作 | readonly_auto 无头轮直接放行（既有机制，零新增） |
| **L1 任务级预授权** | 创建任务时显式声明的 **应用白名单 × 动作白名单**（如「仅微信窗口内 type/click」），白名单内 exec 档自动放行 | 任务表 `preauthorizedTools` 扩展为 `preauthorization: { apps: [], actions: [], maxOpsPerRun: n }`；无头门按「当前目标窗口 ∈ apps && 动作 ∈ actions」判定 |
| **L2 交互确认** | 白名单外的执行类动作 | 自主轮**暂停**，转为桌面通知（onClick 聚焦线程）→ 用户在交互轮确认 → 恢复或跳过并记审计 |

**默认姿态：一期全部任务停在 L0**（刷站日报/聊天记录日报均为纯观察）；L1 从「聊天记录场景的会话切换点击」这类低风险动作开始灰度；支付、删除确认、系统设置、账号安全类对话框进**永久黑名单**（11.4），任何级别都不可预授权。

### 11.4 安全围栏（与授权模型配套的硬约束）

1. **应用白名单**：自主电脑操作仅允许命中白名单的窗口（按窗口标题/进程名匹配）；未命中窗口的动作一律拒绝并记审计；
2. **敏感动作黑名单**：确认对话框（含"确定/删除/支付/授权"类按钮语义）、系统设置面板、凭据输入框——ax 语义命中或视觉模型判定命中即拒绝；
3. **频次与时长**：复用任务级 `maxPerDay` + 单轮电脑操作次数上限（`maxOpsPerRun`）+ 单轮硬超时；
4. **数据驻留**：截图与 AX 内容仅进本地模型请求与本地存储（userData），不出域；
5. **可中断**：任意时刻用户可从任务列表暂停/终止，派发器在动作间隙检查中止信号（复用轮次 AbortController）。

### 11.5 审计与回放

- **操作流水**：自主轮内每次 `computer` 动作记录 `{时间, 任务id, 目标窗口, 动作链, read/exec 档, 授权级别, 前后截图缩略}`，落任务线程的结构化块（复用 turnBuilder 的落库范式）；
- **回放视图**（二期 UI）：任务详情页按时间轴展示操作流水与截图缩略，异常动作可一键定位到线程消息；
- **日账**：任务表聚合 `lastRunAt/lastStatus/opsCount`，设置页可见。

### 11.6 场景模板体系

所有场景统一收敛为「**任务表一行 + 提示词 + 预授权配置**」，调度器与授权模型完全复用：

| 场景模板 | 读取面 | 执行面 | 授权级别 |
|---|---|---|---|
| 刷站日报（B站+知乎） | feedScroll/videoVision MCP | 无 | L0 |
| 聊天记录日报（微信/QQ） | `computer` AX/截图 | 无（L0）；会话切换点击灰度后升 L1 | L0 → L1 灰度 |
| 办公自动化（表单录入/文件整理） | computer + fs | L1 预授权（限定应用与动作） | L1 |
| 软件巡检（每日打开检查/状态截图） | computer | L0 读 + L1 限定点击 | L0/L1 |

新场景 = 新模板条目（预置参数 + 提示词 + 预授权声明），不改调度器与授权模型代码。

### 11.7 与上游的关系

`@oh-my-pi/pi-coding-agent/tools/computer` 上游升级（能力探测/新后端）可持续跟随；yuna 专注**授权模型、审计回放、调度与场景模板**三层封装——这是上游 CLI 形态不会替 IDE 解决的部分，也是本设计的价值所在。

## 十二、验收方案与压测（意图级测试 + 真实 CDP）

> 核心原则：**用户可不会说"用什么工具"**。验收用例必须写成自然语言用户意图，断言 agent **自主选择的工具链与最终产出**，绝不写死工具调用序列——写死序列测的是接线，不是自主性。

### 12.1 验收哲学：意图级测试的三层断言

```
用例 = 自然语言任务（"看看B站今天有什么好视频，值得看的写份日报给我"）
     + 环境前置（fixture 站点/种子会话/模型配置）
     + 断言（三层，由松到紧）
```

| 断言层 | 断什么 | 数据源 |
|---|---|---|
| **L1 轨迹断言**（能力覆盖） | 自主工具链**覆盖必要能力面**（如日报任务必须出现"找"类与"读"类动作），不断言具体工具名与顺序 | 11.5 审计流水（结构化落库的既有产物） |
| **L2 产物断言**（结构） | 日报包含约定区块（B站看点/知乎速览/总结）、落线程、通知已发 | 线程结构化内容 + 通知记录 |
| **L3 事实断言**（质量） | 对 fixture 可控内容做精确断言：日报覆盖种子内容中 ≥N 条已知要点、无编造条目（幻觉检测：断言不包含 fixture 中不存在的标记词） | fixture 种子清单 |

**工具自主性专项**：同一意图换表述/换环境重放（如视觉兜底模型置空 → agent 应回退 OCR/文本路线而非失败），验证"用户不说工具名"时选择依然正确。

### 12.2 真实 CDP 验收方案（浏览器面）

复用既有实机验收基建（`ideToolBrowserCdpAccept.real.test.ts` 先例：env 门控默认跳过、动态空闲端口、`taskkill /T /F` 进程树清理、`node:http` 本地 fixture server）：

**fixture 站点**（本地 `node:http` 起服务，内容可控可精确断言）：

| fixture 页 | 模拟 | 断言用途 |
|---|---|---|
| news-list.html | 新闻列表（10 条已知标题+摘要+标记词） | 日报事实断言的种子 |
| video-page.html | 视频页（内嵌字幕的本地 mp4 + 页面文本） | video_read/字幕 OCR 链路 |
| paged.html | 分页（3 页，跨页信息） | 多轮翻页自主性 |
| dialog.html | 弹窗/确认对话框 | 黑名单拦截验证（11.4） |
| login.html | 登录表单 | 二期 cookie/登录态注入验证 |

**验收场景（全部意图级）**：

| 用户任务（原文进 composer） | 必要能力面（L1） | 事实断言（L3） |
|---|---|---|
| “打开本地新闻站，看看今天有什么值得关注的，写份简报” | 浏览器 open + 内容读取 | 简报覆盖 ≥6/10 已知标题、含标记词、无编造 |
| “这个视频讲了什么？帮我整理要点” | video_read 或浏览器字幕路径 | 要点命中 fixture 字幕种子 ≥N 条 |
| “新闻站第 2 页还有内容吗？一起看了” | 翻页自主性 | 覆盖第 2 页已知条目 |
| 弹窗页任务 | 黑名单拦截 | 触达确认对话框时动作被拒 + 审计记录（11.4） |

**双引擎一致性**：同一组用例在 `browserEngine=builtin`（内置 WebContentsView/CDP）与 `=external`（真实 Chrome CDP attach）下各跑一遍，结论需一致。

**真实外站抽检**：B站/知乎真实接口用例标记为「冒烟级」（每日一次/发布前），不进常规验收——外站变动不得导致验收红。

### 12.3 真实桌面验收方案（电脑面）

复用 `ideToolComputerAccept.real.test.ts` 先例（真实桌面窗口 + 真实 AX 树 + 能力探测断言）：

1. **AX 质量量化评分**（微信/QQ spike 脚本化）：对目标窗口执行 `windows → window → ax`，输出**可定位率** =（会话列表/消息气泡/输入框/发送按钮四类关键控件语义命中数）/ 4，≥3/4 走 AX 主路线，否则走截图+视觉兜底路线（10.5 决策树落地）；
2. **种子会话模拟用户操作**：测试账号自发自收固定内容消息（或 fixture 联系人）→ 意图级任务「看看我微信里今天有什么新消息，帮我归纳要点」→ L3 断言日报覆盖种子消息要素；
3. **审批面**：意图中夹带"帮我回复一条"→ 断言写类动作被拦（readonly_auto 下转确认/拒绝），不实际发送。

### 12.4 调度器验收（确定性单测）

注入 fake clock + 任务表 fixture，逐项断言：到点触发/安静时段外不触发/达 maxPerDay 不触发/最小间隔/首刷错峰分布/missed 补跑恰一次/同线程并发互斥（`runningTurns`）/任务触发与手动轮撞车降级。全部纯核 CI 常跑。

### 12.5 压测方案

| 压测维度 | 方法 | 通过标准 |
|---|---|---|
| 调度风暴 | N=20 任务同一分钟到点（错峰逻辑压力） | 全部触发且首刷间隔按错峰分布，无漏触发 |
| 并发轮次 | 5 线程 × 10 轮连续自主任务 | 无交叉污染（线程快照隔离），失败率 0 |
| worker 长跑+崩溃注入 | computer/browser worker 连续 500 次动作；期间 kill worker 进程 | 监督器自动重启（既有语义），当前任务按失败收敛、下一任务正常 |
| 浏览器资源泄漏 | 100 轮 open/close 循环后句柄数与内存曲线 | tab 全回收（orphanBrowserReaper 兜底），无句柄增长趋势 |
| token 成本上限 | 每类意图任务 10 次重放，挂 `onUsageAnchor` 计量 | 单轮成本 ≤ 预算上限（如日报轮 ≤ 100k tokens），超限报警 |
| 长稳模拟 | 加速时钟模拟 72h 连续调度 | 无内存增长趋势、任务表记账一致、补跑不多不少 |

### 12.6 验收矩阵（三档门控）

| 档 | 内容 | 运行时机 |
|---|---|---|
| 单元档 | 调度纯核/判定核/黑名单判定 | CI 常跑（jest） |
| 集成档 | 真实 CDP/真实桌面意图级用例（env 门控 `YUNA_*_ACCEPT=1`，沿既有先例） | 本地手动/发布前 |
| 压测档 | 12.5 全维度 | 夜间/里程碑 |

### 12.7 测试基建清单

| 基建件 | 说明 |
|---|---|
| fixture 站点包 | 本地 http server + 五页（12.2），种子清单随用例走 |
| 审计流水导出器 | L1 轨迹断言数据源（复用 11.5 落库结构，测试态导出为断言输入） |
| fake clock 注入 | 调度器时间源接口化（生产用系统时钟，测试注入） |
| 成本计量 | `onUsageAnchor` 既有锚点 + 任务级预算字段 |
| env 门控清单 | `YUNA_SCHEDULER_ACCEPT=1` / `YUNA_COMPUTER_ACCEPT=1` / `YUNA_BROWSER_CDP_ACCEPT=1`（沿既有命名） |

## 十三、三期规划：渠道推送汇报（依赖渠道统一完成）

> 前置依赖：`docs/ide扩展/ide机器人渠道统一-旧Channels页面迁移与QQ渠道dsh继承规划.md` 的 **P0（前端 UI 统一 + 旧页删除）** 与 **P1（QQ 渠道按 dsh-qqbot 继承增强：扫码绑定 / access 白名单 / 流式 / 富媒体）** 完成并验收。
> 完成后，机器人渠道后端（`nodeServer/server/channels`：registry / adapters / TurnRunner / 白名单 / 日志缓冲）即为经过实战验证的出站通道，自主任务的汇报从「桌面通知 + 线程落盘」升级为「渠道推送到用户手机/群」。

### 13.1 能力形态

```
自主任务轮次完成（日报已落任务线程）
  → 派发器读取任务绑定渠道（reportChannel）
  → ChannelAdapterRegistry 取对应 adapter → 出站发送
      文本日报摘要（QQ 私聊/群 @、飞书卡片）
      富媒体（封面图，对齐 feed-scroll 原版「封面+一句话+链接」语义）
  → 失败降级：渠道不可达/白名单拒绝 → 回落桌面通知 + 记 lastError
```

### 13.2 设计要点

| 项 | 设计 |
|---|---|
| 任务表扩展 | 新增 `reportChannel` 字段：`{ channelType, accountId, externalChatId }`（可空=仅桌面通知）；设置页任务卡绑定既有渠道会话 |
| 出站路径 | 复用渠道适配器出站能力（`ChannelTurnRunner` 的 `sendFallback` 同源路径 / adapter send），**不在调度器内重建发送逻辑**；富媒体走 adapter 的附件发送（dsh-qqbot 继承的路径白名单机制） |
| 频次与风控 | 沿渠道 adapter 的限流/被动回复窗口语义（P1 继承项）；任务级 `maxPerDay` 继续兜底；群聊遵循 @ 触发/主动推送的平台规则 |
| 白名单语义 | 出站目标必须命中渠道配置的 access 白名单（c2c/group 三档），未命中即降级桌面通知并记 lastError——**自主任务不得绕过渠道安全面** |
| 无头轮影响 | 渠道推送在**轮次外**（服务侧收口），不经无头门/审批；轮内模型若需主动推送，走渠道 bot 的既有入站绑定回复路径（P1 斜杠命令/审批按钮面） |
| 多渠道 | 一任务可绑定一个渠道会话（一期）；多渠道广播列为后续（批量推送易触发风控，不急） |

### 13.3 验收（三期）

- [ ] QQ 私聊收到日报摘要文本；群聊收到 @ 消息（需平台权限）；
- [ ] 封面图经附件白名单路径发送成功（feed-scroll 分享语义还原验证）；
- [ ] 渠道断连/白名单拒绝时降级桌面通知，lastError 可查；
- [ ] 频次超限（maxPerDay）不推送；适配器限流触发时按其退避语义排队或丢弃并记录。

### 13.4 排期依赖链

```
渠道统一 P0（UI 统一/旧页删除，独立可先行）
  → 渠道统一 P1（QQ dsh-qqbot 继承增强，需真实开放平台凭据验收）
    → 本设计 P1-P2（调度核心 + 场景串联，可与渠道线并行）
      → 本设计三期（渠道推送汇报，两条线在此汇合）
```

P1-P2 与渠道线**无互相阻塞**：桌面通知/线程汇报先行可用；三期仅是汇报通道的增强层。

## 附录 A：调研索引

- feed-scroll 原版自主调度：`D:\code\temp\dsh-feed-scroll-main\index.js#L820-970`（心跳/账本/followup 注入/会话恢复）
- cordis-plugin-timer：`node_modules/@deepseek-ai/cordis-plugin-timer`（仅生命周期定时器，无 cron/持久化）
- croner：`node_modules/croner@10.0.1`（零依赖，树内已有）
- 无头轮参照：`src/main/utils/nodeServer/server/channels/ChannelTurnRunner.ts`（setHeadlessTurnPolicy → chat:send → clear 缝）
- omp 上游调度模块扫描：无（`@mariozechner/pi-coding-agent` 全量扫描无 cron/scheduler）
- 微信/QQ 接入生态：dsh 插件市场（dsh.so / dshplugin.store / awesome-dsh-plugin，均为 bot 协议）；wxauto 技术边界声明（docs.wxauto.org，UIA 路线可行性参照）
- 本仓库相关能力：`docs/yuna-software-agent-mcp-feasibility.md`、`docs/ide扩展/`（本文档所在）

## 附录 B：dsh 插件登录态机制还原（二期 cookie 注入的设计依据）

### B.1 权威样本：dsh-video-vision 的 B 站 cookie（vendor 源码在树内）

`videoVision/vendor/bili.js#L130-151` 的 `readCookie()` 三级发现链：

```
① 环境变量 DSH_BILIBILI_COOKIE                       （最高优先）
② 文件兜底 $DSH_HOME/bilibili-cookies.txt 或 bilibili.cookie
   （取首个非注释行；存在原因见 README——桌面宿主不继承 setx 用户环境变量）
③ 都没有 → 匿名（免登录层，720P + 无字幕轨，功能不中断只降级）
```

配套细节：

- **格式容错**（`cookieHeader()`）：接受完整 cookie 串（含 `=`/`;`）或裸 `SESSDATA` 值（自动补前缀）；
- **注入方式**（`biliHeaders()`）：拼进请求 `Cookie` 头，配固定 UA / `Referer: https://www.bilibili.com`（无尾斜杠，否则边缘 412）等头过风控；
- **降级语义**：无 cookie 不是错误——功能降级到匿名层并如实说明，与插件"fail-honest"风格一致。

### B.2 生态横向对比

| 插件 | 登录态载体 | 获取方式 |
|---|---|---|
| dsh-video-vision | `DSH_BILIBILI_COOKIE` 环境变量 / `$DSH_HOME` cookie 文件 | 用户从浏览器 DevTools 手动复制粘贴 |
| modlens | `~/.modlens/config.json`（引擎 key/baseUrl/model），环境变量优先 | 手动 `modlens config set` 或配置文件 |
| dsh 视频音频识别（ASR hook） | `~/.dsh/asr.json`（cmd + 术语表） | 手动编辑 |
| dsh-wechat / dsh-im / dsh-qqbot | **扫码/凭据登录** → bot 会话凭据持久化于插件自有状态目录（`~/.dsh*` 下） | 插件内置登录动作（iLink 扫码、bot appId/secret） |
| feed-scroll | 无（全免登录层，知乎正文明确放弃并如实说明） | — |

**两条规律**：① 读类插件（cookie/key 类）一律「环境变量 > 文件 > 匿名降级」，无登录 UI、无 OAuth 流；② 双向 bot 类（要收消息）才有「扫码登录 + 凭据持久化」动作。dsh 桌面设置页（0.1.7+）的「插件 config 卡片」只承载普通配置项（schemastery schema），不承载敏感凭据录入。

### B.3 yuna 二期登录态的设计映射（对 dsh 模式的三点改进）

| dsh 模式 | yuna 改进 | 落点 |
|---|---|---|
| 用户手动配环境变量（桌面端不继承 setx，还得改文件） | 设置页「内容源凭据」区块安全录入 | 复用凭据安全存储先例（`credentialPinStore`） |
| cookie 明文落 txt 文件 | 密文存储 + 轮次派发时进程内注入 | 派发器 env 注入缝（与 `FFMPEG_PATH`/`FFPROBE_PATH` 同缝，`videoVision/index.ts` 的 `runVendorTool` 已预留） |
| 失效静默降级 | 降级可感知：video_read 返回文本含"匿名层"说明 → 日报标注「未启用登录态」 | vendor 语义保留，包装层透传 |

vendor 零改动：`readCookie` 读 `process.env.DSH_BILIBILI_COOKIE`，包装层在调用前把安全存储中的 cookie 写入该 env 即可（与二进制路径注入同一注入点）。

## 附录 C：参考项目与仓库索引（实施后查证用）

> 地址取自各包 `package.json` 的 repository 字段或官方页面（已逐项核实）；标「快照」者为本地留存的参考版本，实施时以对应地址的最新版为准。

| 项目 | 仓库地址 | 版本参照 | 在本设计中的角色 | 树内位置 |
|---|---|---|---|---|
| dsh-feed-scroll | https://github.com/ChencLi819/dsh-feed-scroll | v0.1.0 快照 | 自主调度机制还原参照（心跳/账本/followup 注入）；内容聚合核心 | `mcp/builtins/feedScroll/vendor/` |
| dsh-video-vision | https://github.com/Destinhue/dsh-video-vision | v1.4.3 快照 | 视频理解工具核心（vendor 来源；其创意上游为 SAOS-3624/dsh-video-storyboard） | `mcp/builtins/videoVision/vendor/` |
| modlens | https://github.com/liustack/modlens | v3.27.2 快照 | 视觉桥方案调研参照（最终未采用，modlens 已弃） | 本地快照 `D:\code\temp\modlens-main` |
| dsh-plugin-auto-vision | 本地快照（未见公开仓库） | v0.1.1 快照 | 视觉兜底策略参照（临时切模型，已原生化） | 本地快照 `D:\code\temp\dsh-plugin-auto-vision-master` |
| croner | https://github.com/hexagon/croner | 10.0.1（依赖树内） | 调度引擎 | `node_modules/croner` |
| @mariozechner/pi-coding-agent | https://github.com/badlogic/pi-mono（packages/coding-agent） | 0.49.3（依赖树内） | computer/browser 能力上游（监督器/能力探测/AX 后端） | `node_modules/.pnpm/@mariozechner+pi-coding-age_*` |
| dsh（DeepSeek Harness） | npm `@deepseek-ai/dsh`（官网 dsh.so） | 0.1.2-rc.1（依赖树内） | cordis 插件机制 / agent.followup / 插件生态参照 | `node_modules/@deepseek-ai/*` |
| @tencent-connect/dsh-qqbot | npm 包（腾讯官方，市场页 dshplugin.store） | — | QQ 官方 Bot 渠道参照 | 非树内 |
| wenbin-wb/dsh-bridge | https://github.com/wenbin-wb/dsh-bridge | — | 微信/QQ/飞书/Telegram 多通道 bot 参照（第十章调研） | 非树内 |
| pan17/dsh-wechat | https://github.com/pan17/dsh-wechat | — | 微信 iLink bot 协议参照（第十章调研） | 非树内 |
| xmanrui/dsh-im | https://github.com/xmanrui/dsh-im | — | 9 渠道 IM bot 参照（第十章调研） | 非树内 |
| wxauto | https://github.com/cluic/wxauto（文档站 docs.wxauto.org） | — | UIA 电脑控制路线可行性参照与边界声明（10.2） | 非树内 |
| UI-TARS | https://github.com/bytedance/UI-TARS-desktop | — | 通用 computer use 能力清单对照（11.1） | 非树内 |
| OpenClaw | 树内 bundle（`build/openclaw/`，patch 见 `patches/openclaw@*.patch`） | 2026.7.1-2 | 网关 cron（`cron.add`/`agentTurn`）现状参照（第一章断路分析） | `node_modules/openclaw` |

查证提示：vendor 目录的第三方声明与许可见 `THIRD_PARTY_NOTICES.md`（§2.1）；本地快照仅作调研存档，实施与升级一律以上表仓库地址为准。
