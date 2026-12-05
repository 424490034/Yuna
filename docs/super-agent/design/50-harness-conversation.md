# 50 · Harness 对话视图与调度助理交互设计

> 状态：评审中（待用户确认后进入 build）
> 前置：设计文档 17/18/19（面板架构/视觉/入口）、27（UI→后端流）、32（视图层）、33（页面）、28（任务理解）、30（审批与人）、44（agent 交付）、45（poll cursor）、48（渠道规范）
> 原型参照：`docs/super-agent/prototype.html`、`D:\code\dsh-superagent-prototype`（thread 时间线 / 阶段徽标 / 自动化折叠）、`docs.png`（设计探索原文）

---

## 一、问题定位（用户投诉的三个根因）

| 投诉 | 根因 | 本设计对应章节 |
|------|------|----------------|
| ① 发消息后窗口毫无反应，工单回复了也不展示 | home 对话区**零数据消费**：`onSent` 回执只进 `useState` 单条「已受理」行，无 thread 轮询/订阅；`ThreadDetailDto` 本身只含 triggers+decisions，**不含对话与执行内容**；worker 回复落在无头会话线程 + 工单报告，面板无渲染通道 | §三 §四 §五 |
| ①' 用户没指定工作区却开工单 | 这是既有设计行为（28 号文档三事实判定）：orchestrator 对显式请求直接 `orchestrator_route` accept 并自行产出 `title/scope/worktree_name`；**判定过程与目标工作区完全静默**，用户无从知晓 | §5.4 决策透明卡 |
| ② 切控制台/设置再切回来消息丢失 | `HarnessContent` 条件卸载 home；回执与草稿无持久化；路由只持久化页面键 | §5.6 状态保持 |
| ③ harness 只会调度不会互动 | orchestrator 的 `orchestrator_reply`（确认/澄清/追问）是纯文本回复，无人消费；person 阶段工单的 human_action 提问无人呈现 | §5.3 §5.5 |

**关键事实（可行性基础，已验证）**：orchestrator 与 worker 的所有轮次都跑在**真实 IDE chat 线程**里（`headlessThread.ts`：`superagent-orchestrator` 逻辑键 / 工单逻辑键 → `threads:createScoped` 真实线程 id），消息存储在主进程会话快照（按 threadId 键，跨窗口可读）。因此「复用 IDE 已有对话展示」不是方案假设，而是既有事实的直接利用。

---

## 二、设计目标与原则

1. **harness 首页 = 与调度助理（Main Session）的真实对话**：用户说一句话，看得见助理的受理、判定、开工单、派工、追问与结果；不再只是「已受理」。
2. **最大化复用 IDE 会话栈**：消息气泡/流式/Markdown/工具卡/子代理卡/todo 卡全部复用 `yuna/components/panel` 既有渲染组件；harness 只做数据绑定与注入，不自造对话 UI。
3. **调度透明、绝不静默**：评估决策（accept/ignore + 理由 + 目标工作区）以**决策卡**进入对话流；被 ignore 的消息也明确回话（对应 02 号文档「被过滤也留痕」的既有约定）。
4. **机器话折叠、人话完整**（原型 `automatedRuns` 设计）：orchestrator 的工具调用/任务提示等自动化条目默认折叠成一行摘要，可展开；用户消息、澄清提问、最终报告永远完整可见。
5. **互动闭环在对话流内**：澄清问题以可交互卡呈现，回答直接回灌工单 answer 槽位，无需跳控制台。
6. **切页不丢**：对话绑定线程由主进程存储，页面切换只丢 UI 态；路由 + 关键 UI 态持久化，回来即恢复。

---

## 三、总体架构

```
Harness 窗口（渲染层）
├─ 对话视图（新 HarnessConversationView）
│   ├─ 数据层：orchestrator 线程消息（复用 IDE 会话 IPC + 流式订阅）
│   ├─ 注入层：superagent 引擎事件 → 事件卡（决策/工单/报告/澄清）
│   └─ 渲染层：复用 yuna 面板组件（UserBubble/AssistantBody/工具卡/子代理卡）
├─ HarnessComposer（已有，微调：发送后等待对话流接管）
└─ 右栏态势卡（已有，微调：点击跳控制台对应页）

主进程
├─ superagent 引擎（eventsCore 已有带 seq 事件总线 → 新增只读暴露）
├─ headlessThread（逻辑键 → 真实线程 id → 新增查询路由）
└─ 会话快照（threadId → 消息，跨窗口共享）
```

---

## 四、数据通道设计（3 条新路由 + 复用既有）

### 4.1 `GET events`（引擎事件流，对话视图的驱动源）

- 主进程 `eventsCore` 已有 seq 游标事件总线与落库 replay（`runtime.ts` 已把 ticket-created/updated/ended、decision-recorded 等引擎事件 publish 进去），**只缺 HTTP 暴露**。
- 契约：`GET events`，query `{ after?: number; limit?: number }`，response `{ seq: number; events: EngineEventDto[] }`。
- `EngineEventDto` 最小形态：

```ts
export interface EngineEventDto {
  seq: number;
  kind: 'trigger.received' | 'decision.recorded' | 'ticket.created' | 'ticket.updated'
      | 'ticket.ended' | 'ticket.report' | 'thread.handback' | 'executor.state';
  at: string;
  /** 事件主体 id（triggerId / ticketId / threadKey） */
  subject: string;
  /** 决策/报告的结构化载荷（kind 决定形状；DTO 联合类型，前端按 kind 投影） */
  payload: Record<string, unknown>;
}
```

- 拉取策略：harness 对话视图 1s 间隔轮询（比控制台 5s 快，因为对话视图要求即时反馈）；`after` 游标增量；页面隐藏退避到 6s；响应 seq 未推进则不 setState（原型的轮询卫生原则）。nodeServer 走既有 POST-only 约定时以 `GET events` 特批登记（同 `nodeServer/router` 既有 GET 特批路径）。
- 每类事件的 UI 投影见 §5.2。

### 4.2 `GET sessions`（会话绑定：逻辑键 → 真实线程 id）

- 契约：`GET sessions`，response `{ orchestrator: { logicalKey: string; threadId: string }; workers: Array<{ ticketId: string; logicalKey: string; threadId: string; ticketTitle: string; directory: string }> }`。
- 实现：`headlessThread.ts` 的映射已具备，补一个只读导出；orchestrator 键常量 `superagent-orchestrator`，worker 键即派工时的工单线程键。
- 对话视图启动时调一次 + 收到 `ticket.created` 事件后重拉，拿到 threadId 后走 §5.1 绑定。

### 4.3 用户消息入线程（编排保证）

- 现状：`POST triggers/human` 只入 superagent 存储，orchestrator 评估轮收到的用户内容是**任务提示里的 preview 文本**（assessmentRunner），对话流里看不到用户原话。
- 设计：engine 在受理 human trigger 时，把**用户原话以用户消息身份写入 orchestrator 线程**（`chat:send` 前的用户消息注入，非模型轮次），orchestrator 的任务提示轮保持自动化消息身份（渲染时折叠）。这样对话流的叙事是：用户说 → （折叠的评估轮）→ 决策卡 → 后续。
- 若注入失败（线程未就绪）降级：对话流以「收到的请求」事件卡呈现原文，不阻塞受理。

### 4.4 复用既有路由（不变）

- 发送：`POST triggers/human`（回执 threadKey/triggerId 已返回）。
- 控制台页继续走既有 5s 轮询（overview/threads/tickets/settings），本设计不改控制台。
- 澄清回答提交：`PUT settings/:block` 不适用；answer 回灌走工单通道 —— 新增 `POST tickets/:id/answer`，body `{ text: string }`，engine 把 answer 写入该工单的 answer 槽位（30 号文档 answer 状态机：显式清除语义保持不变），并把回答以用户消息身份写入该 worker 线程（等价于人在原会话回答，worker 下一轮可见）。

---

## 五、对话视图设计

### 5.1 orchestrator 线程绑定（复用 IDE 会话栈）

- `HarnessConversationView` 挂载时经 `GET sessions` 取 orchestrator threadId，用既有会话读取/流式订阅通道拉取消息（与 IDE 主面板同一套 IPC；若会话快照的窗口登记阻塞跨窗口读，放宽为「只读登记」：读侧自动把线程登记进请求窗口快照，不产生自动续跑）。
- 渲染复用清单（全部来自 `yuna/components/panel`，不新建对话 UI）：
  - 用户气泡 `UserMessageBubble`、助手正文 `AssistantMessageBody` / `ChatMarkdown`
  - 工具调用卡 / 子代理摘要卡 `SubAgentDigestCard` / todo 卡 `AgentBottomTodoPanel`（worker 会话投影，§5.2）
  - 消息行稳定 key / 流式订阅 / 时间线锚点等既有工具函数
- **不引入**的 AgentChatPanel 耦合件：计划评审、ACP 流式区、队列表单、aside 会话等 harness 语境无意义的面板（AgentChatPanel 60+ props 全量照搬不可取；取「消息渲染 + 流式 + 输入」最小子集，具体装配见 §八阶段拆解）。

### 5.2 事件卡（对话流中的调度步骤可视化）

事件按 kind 投影为固定形态的窄条卡片（时间线内，最新在下），全部有折叠态：

| 事件 kind | 卡片形态 | 可折叠内容 |
|-----------|----------|------------|
| `trigger.received`（human） | 「收到的请求」引用条（用户原话，若 §4.3 注入失败则兜底显示） | 完整文本 |
| `decision.recorded` accept | **决策卡**：开工单 ✅ 标题 + 目标工作区 + 一句话理由 + 「打开执行页」跳转 | 评估依据（候选来源、强度） |
| `decision.recorded` ignore | **不静默**：灰条「已评估，未开工单」+ 原因码人话（46 码表） | 判定详情 |
| `ticket.updated` | 工单进度条卡：阶段徽标（STAGE_LABELS 人话）+ 最近报告一行 | 报告全文、订阅关系 |
| `ticket.report`（human_action 提问） | **澄清卡（可交互）** §5.5 | 提问上下文 |
| `ticket.ended` | 结果卡：终态 + 结果摘要 + 打开工单详情 | 完整 result |
| `thread.handback` | 「已交回主会话」提示条 | 原因 |
| `executor.state` | 右栏/头部状态条更新（不进对话流） | — |

### 5.3 worker 会话投影（执行过程看得见）

- worker 线程也是真实会话线程：工单卡展开后，把该 worker threadId 的会话以**子代理摘要卡**形态内嵌展示（复用 `SubAgentDigestCard` 的展开式渲染：进度摘要 + todo + 关键工具调用，不铺全量对话）。
- 展开深度两级：默认收起（一行：阶段 + 最近一句话）；点开显示 worker 会话时间线（只读，流式跟随）。
- 用户要看全量执行过程 → 「在控制台打开」跳执行页工单详情（既有路由）。

### 5.4 决策透明卡（回应投诉①'）

- accept 决策卡必须展示：**目标工作区**（scope/worktree 落点）+ 决策理由。用户由此知道「助理为什么认为该做、做在哪」。
- 用户 @ 指定工作区（@ 菜单既有能力）时，trigger 的 context 带上工作区锚点，决策卡显示「按你指定的 xxx 工作区」。
- ignore 决策显示原因码人话（no-source / no-allowed / undetermined 等既有 21 理由码表），并在卡上给出补救入口（如 no-source → 「去控制台添加来源」）。

### 5.5 澄清互动卡（回应投诉③：助理能与用户互动）

- 触发：`ticket.report` 载荷含 `human_action`（恰好一个问题，`question_for_trigger_id` 定位）。
- 形态：对话流内嵌卡片 —— 问题正文 + 输入框 + 发送按钮（loading 门控，规则强制）。
- 提交：`POST tickets/:id/answer`；成功后卡片翻转为「已回答 ✓」，工单回到 working；回答同时以用户消息写入 worker 线程（worker 下一轮可见）。
- 未回答期间：卡片常驻（对话流不滚动出视野的关键条目），控制台执行页同阶段徽标同步「等待回答」。

### 5.6 状态保持（回应投诉②）

- **数据层天然不丢**：对话内容在主进程线程存储，页面卸载重进即重新拉取（含事件 replay）。
- UI 态持久化（sessionStorage，扩展既有 `yuna:harness-route-v1`）：当前视图（home/console + 页键）、对话视图滚动锚点、各事件卡折叠态、控制台页内 tab。
- 草稿：composer 草稿已在 composerSegmentsStore（内存级，窗口内存活）；跨窗口场景不承诺（与 IDE 一致）。
- 回 home 时对话视图自动重放最近 N 条事件卡（eventsCore 落库 replay 已支持），无需等待下一轮轮询。

---

## 六、页面结构与信息架构（微调，不推翻 17 号文档）

```
Harness 窗口
├─ home（重做）：对话视图 + 底部 Composer + 右栏态势卡（保留）
│    右栏点击 → 控制台对应页（去执行页/去触发页等既有跳转）
├─ console（保留六页 + settings，5s 轮询不变）
│    执行页工单详情增加「会话」入口 → 在 harness 内直接内嵌 worker 全量会话（或跳 IDE，见 §八 P3）
└─ 设置（保留）
```

- home 头部：Super-agent 名称 + 运行态 + 当前对话线程标签；不再出现「对话流说明文案」（被真实对话替代）。
- 空态：无 orchestrator 会话时展示引导（说明 harness 能做什么 + 示例一句话），不显示假对话。

---

## 七、交互闭环（发送一条消息的完整叙事）

1. 用户在 Composer 输入并发送 → `POST triggers/human`（发送中按钮 loading，既有）。
2. 受理即时反馈：对话流立刻追加**用户消息气泡**（§4.3 注入 orchestrator 线程；前端本地乐观插入，落库后由会话流自然接管，避免重复渲染）。
3. 1s 内 `trigger.received` 事件 → 若注入失败补「收到的请求」卡。
4. orchestrator 评估轮跑在折叠的自动化条目里（「正在评估…」进行中指示）。
5. 决策卡出现（accept/ignore + 工作区 + 理由）。
6. accept → `ticket.created` → 工单进度卡（阶段徽标实时走）；worker 会话摘要卡出现（可展开）。
7. 若需澄清 → 澄清卡常驻等用户输入 → `POST tickets/:id/answer` → 工单续跑。
8. 结束 → 结果卡（摘要 + 详情入口）；报告经既有 outbox 语义回原信道不变（面板只是可视面）。

---

## 八、实施拆解（4 阶段，每阶段可独立验收）

| 阶段 | 内容 | 验收标准 |
|------|------|----------|
| P1 数据通道 | `GET events` + `GET sessions` 路由（主进程，TDD：eventsCore 暴露 + DTO 契约测试）；`POST tickets/:id/answer`（engine 槽位回灌） | 路由可调通；事件按 seq 增量返回 |
| P2 对话视图骨架 | HarnessConversationView：orchestrator 线程绑定 + 消息渲染复用 + 用户消息注入（§4.3）+ 1s 事件轮询 | 发消息 → 对话流出现用户气泡 → 评估条目 → 决策卡 |
| P3 互动与投影 | 事件卡全集 + worker 会话摘要卡 + 澄清互动卡 + 结果卡 | 澄清问题在对话流可回答且工单续跑；结果卡显示报告 |
| P4 状态保持 | sessionStorage 扩展 + 空态 + 折叠态持久化 + 控制台联动入口 | 切控制台/设置再回，对话与折叠态完整恢复 |

每个阶段完成即实机验证（CDP + 截图），不攒批交付。

---

## 九、风险与边界

1. **AgentChatPanel 耦合面**：不整面板照搬；按 §5.1 最小子集装配，harness 侧新装配 hook 单独维护（不回归 IDE 行为）。IDE 侧共享组件若需小改（如消息行组件的展示性 prop），先确认不影响 IDE 再动。
2. **跨窗口会话读取授权**：会话快照若按窗口登记拦截读侧，放宽为只读登记（不触发自动续跑/不写 side effects）；此改动影响面在 chatRpc 读通道，需回归 IDE 主窗口。
3. **双写去重**：用户消息乐观插入 + 引擎注入（§4.3）可能双份 —— 以 triggerId 幂等键去重（消息 meta 带 triggerId，渲染层按 key 去重）。
4. **无 SSE 依赖**：坚持 HTTP 轮询（契约冻结原则），1s 轮询的成本以「seq 未推进不 setState + 隐藏退避」控制。
5. **禁 mock**：所有卡片数据来自真实路由与真实线程；无工单时不渲染假进度。
6. **报告双通道不改变**：worker 正式报告仍走 orchestrator_report → outbox 回原信道；对话流的结果卡是**可视化镜像**，不是新发送通道。

---

## 十、对既有文档的增量声明

- 17 号文档「对话流不在面板里渲染」在 Yuna 落地语境下修订为：**home 对话视图 = orchestrator 主会话的镜像 + 调度事件注入**（用户直接要求）；Trigger/Execution 页的「事件与去向」职责不变，两者互补不重复（对话视图给叙事，控制台给全局事实）。
- 30 号文档 human_action 非阻塞报告字段语义不变；本设计只增加其 UI 呈现位置（对话流澄清卡）与 answer 回灌路由。
- 48 号文档「渠道发言经 Main Session/Outbox」不变；用户在 harness 对话视图的输入全部经 `POST triggers/human` 进入引擎，不直写渠道。
