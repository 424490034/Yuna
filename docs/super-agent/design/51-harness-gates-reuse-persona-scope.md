# 51 · Harness 审批/提问复用 IDE UI + 人设适用范围

> 状态：待评审
> 用户决策（2026-12-03）：① 提问机制**全面切换** IDE ask 表单 gate，删除自研澄清卡与 `POST tickets/:id/answer`；② 人设「适用范围」采用**全局范围选择**（设置页人设全局 Tab，默认 IDE+Harness 勾选，替换 `followOtherRuntimes` 布尔开关）。

---

## 一、背景与目标

上一轮（50 号）为 harness 自研了澄清互动卡（superagent `human_action` 非阻塞提问 + answer 槽位回灌）。用户指出：IDE 对「模型选择、向用户提问、审批」都有现成 UI，harness 应直接复用，不要重新实现。同时 IDE 人设需支持「适用范围」选择，默认 IDE 与 harness 都适用。

现状事实（已核实）：

| 事实 | 位置 |
|------|------|
| worker 无头轮工具 = IDE 工作工具 ∪ 六个 orchestrator 工具，`ask` 工具存在且会挂起 `waitUserInput` | ideChatService L12817-12866 |
| worker 系统提示**明确禁止** ask 表单（「不要向人提问表单…用 human_action 提问」） | workerTurnBridge.ts L38 |
| worker 事件桥把 tool_approval / user_input / plan_question 三类门**拦截后立即自动拒绝**（`supportsToolApproval:false` → rejectChannelInteraction） | ChannelTurnEventBridge L89-100、channelTurnBridgeCore L270-288 |
| gates 按 threadId 存主进程（agentInteractionCore 五类等待器 + gateResumeCore 持久化 + `chat:pendingInteractions` 快照），窗口只是投递目标 | agentInteractionCore L166-170、chatRpc L11733 |
| 渲染组件零面板耦合：`ToolApprovalInlineCard` / `AskFormDialog` 凭 threadId + 载荷可独立渲染 | yuna/components/panel/ToolApprovalCard.tsx、AskFormDialog.tsx |
| 提交通道现成：`agent:toolApprovalRespond`（L11747）/ `agent:userInputRespond`（L11780）→ `resolveToolApproval` / `resolveUserInput` | chatRpc L11733-11800 |
| harness 已复用 IDE `ModelPickerPopover`（仅数据源指向 superagent 执行组设置） | HarnessComposer L382-398 |
| 人设已有工作区 targets 匹配 + `followOtherRuntimes` 布尔（默认 false=仅 IDE）；superagent orchestrator/worker 系统提示为静态串，**未接人设** | personaCore L231/L340/L371、promptAssembler L43-57、assessmentRunner L35、workerTurnBridge L30 |

---

## 二、设计

### 2.1 审批与提问：worker 门放行 + harness 复用渲染

**主进程（workerTurnBridge / channelTurnEventBridge）**

1. worker 轮的 `ChannelTurnEventBridge` 不再把门事件 relay-or-reject：`superagent` 渠道类型下，`tool_approval` / `user_input` 门**既不转发也不拒绝**，保持挂起（`waitToolApproval` / `waitUserInput` 阻塞等待用户，跨重启由 gateResumeCore 恢复）。`plan_question` 同理放行挂起。
2. `mistake_limit` / `first_chunk_gate` 两类门当前不被桥拦截、无 UI 消费会挂 30 分钟：一期随门放行一并纳入 harness 快照渲染（`mistake_limit` 复用审批卡形态，`first_chunk_gate` 自动放行语义维持现状并在事件流提示）。
3. 审批放行不改变超时语义：门等待沿用 IDE 设置（ask `timeoutMs`、审批 idle timeout 由渲染层管理）。

**渲染层（harness 对话流）**

4. 新增 hook `useHarnessGates(threadIds: string[])`：对 orchestrator + 全部 worker threadId 复用现成 `chat:pendingInteractions` 快照（轮询/事件驱动刷新），产出 `{threadId, kind, request}[]`。
5. 时间线注入两类卡片（复用 IDE 组件原样渲染，不自造样式）：
   - `tool_approval` / `mistake_limit` → `ToolApprovalInlineCard`（内嵌行，与 AgentChatPanel 同款）；提交 → `shell.invoke('agent:toolApprovalRespond', …)`（现成路由，scope 语义一致）。
   - `user_input` → `AskFormDialog`（Modal 形态与 IDE 一致，`getContainer` 挂当前 harness 窗口容器）；提交 → `agent:userInputRespond`。
   - 卡片按 threadId 归属挂在对应工单卡（worker 会话展开区头部优先）；orchestrator 线程的挂到对话流底部。
6. 已读回执：门解决（提交/超时）后快照自然消失，无需本地状态。

**澄清卡下线（删除自研实现）**

7. 删 `HarnessClarifyCard.tsx`；`HarnessEventCards` 中 ticket-updated 的 `question` 交互分支改为**非交互提示行**（事件流历史展示，提问正文的真正交互载体是 ask 表单卡）。
8. 删后端 `answerTicketAction`（httpWrite）、契约 `'POST tickets/:id/answer'`（api.ts）、`NodeIPCServerUrl.SuperAgentTicketAnswer`、router 注册与对应测试；同步删 shared codes 中 `noQuestion` 码。
9. `engine.report` 事件载荷的 `question` 字段保留（waiting 状态与提问正文仍随事件落库，供事件流展示）。
10. worker 系统提示改写（workerTurnBridge L38）：**「需要用户决策或补充输入时，用 ask 工具发起简短表单（挂起等待用户答复，答复即回到本轮）」**；`human_action` 降级为非交互状态语义（等待外部因素时说明），不再指引用户交互。

**工单 stage 影响**

11. `person/answer` 阶段徽标继续由 `attention`（human_action 报告）驱动，不改 stage 派生；ask 门挂起期间工单可能显示 working，harness 以对话流内的表单卡为准（门是 thread 维度事实，不并入工单 stage）。

### 2.2 人设适用范围（全局选择）

**数据模型与迁移**

12. `personaSettings.ts` 注册表设置：`followOtherRuntimes: boolean` → `applyScopes: { ide: boolean; harness: boolean; runtimes: boolean }`，**默认 `{ide:true, harness:true, runtimes:false}`**（用户拍板：默认 IDE+Harness 都适用）。
13. 存量迁移（personaStore 打开时一次性）：`followOtherRuntimes===true` → 三项全 true；`false`/缺省 → 新默认。
14. `personaService` 的 get/set API 更名换形（`isFollowOtherRuntimesEnabled`/`setFollowOtherRuntimes` → `getPersonaApplyScopes`/`setPersonaApplyScopes`），设置路由与渲染层同步。

**注入点**

15. `promptAssembler.buildRuntimePersonaSection()`（其它运行时读取人设的路径）：开关判断改为 `applyScopes.runtimes`，语义不变。
16. superagent 接入（scope=`harness`）：
    - `assessmentRunner` orchestrator 系统提示：轮派发时若 `applyScopes.harness` → 拼接人设段（`resolveEffectivePersonaState(workspaceRoot='', threadKey)`：orchestrator 无工作区，全局生效人设 + 空根不命中工作区 targets）。
    - `workerTurnBridge` worker 系统提示：若 `applyScopes.harness` → 拼接人设段（`resolveEffectivePersonaState(workerRoot, threadKey)`，工作区 targets 可命中）。
    - 人设段构造复用 `buildPersonaPromptSection`（与 IDE 会话同源），不在 superagent 内复制逻辑；每轮重算，不做指纹缓存（轮次低频）。
17. 设置页人设全局 Tab 新增「适用范围」区块：三个勾选项（IDE 会话 / Harness 调度 / 其他运行时），文案标注默认勾选前两项。

**模型选择（无代码变更）**

18. harness 模型选择已复用 IDE `ModelPickerPopover`，本轮不改；数据源继续指向 superagent 执行组设置（defaultModel 继承 IDE 全局已实现）。

---

## 三、风险与边界

- **门挂起的窗口缺位**：harness 窗口关闭时 ask/审批门保持挂起（thread 维度持久化），重开窗口 hydrate 恢复——与 IDE 多窗口语义一致，可接受。
- **ask 表单媒体解析**：`resolveAskFormMedia` 依赖 `workspaceRoot`（worker 传工单目录），行为与 IDE 一致。
- **删除 answer 路由为破坏性变更**：无线上调用方（功能未发布），直接删除不留兼容层。
- **人设注入对 superagent 提示的扰动**：人设段追加在静态系统提示后，工具调用约定段落保持在前，避免模型行为漂移；实机回归决策/报告链路。
- **first_chunk_gate**：一期维持自动放行语义，仅保证不悬挂 30 分钟（放行路径确认）。

## 四、实施拆解

| 阶段 | 内容 | 验收 |
|------|------|------|
| P1 主进程门放行 | worker 事件桥不再拒绝 tool_approval/user_input；系统提示切换 ask 语义；TDD（桥拦截行为用例） | 实机：worker write 触发审批不再被自动拒绝，门持久化 |
| P2 harness 渲染复用 | useHarnessGates + ToolApprovalInlineCard/AskFormDialog 内嵌 + 提交通道；实机审批与 ask 表单全链路 | 审批/表单在 harness 对话流呈现、提交后 worker 续跑 |
| P3 澄清卡下线 | 删 HarnessClarifyCard/answer 路由/契约/测试；事件 question 转非交互行 | jest/typecheck/eslint 全绿；路由契约清单更新 |
| P4 人设适用范围 | 数据模型迁移 + 设置 UI + promptAssembler/superagent 注入 + TDD | 默认 IDE+Harness；superagent 轮系统提示含人设段；设置页可改 |

每阶段实机验证（CDP + 截图），不攒批交付。
