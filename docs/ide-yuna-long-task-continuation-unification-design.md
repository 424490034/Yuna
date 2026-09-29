# IDE yuna 长任务跨轮续跑统一方案（/goal 与计划执行共用一套机制）

- 状态：方案设计（未实施，待评审）
- 前置：现状已上线（`maxToolRounds` 单轮步数上限、`/goal` 跨轮续跑调度器、计划执行单轮形态）
- 关联：无
- 说明：本文取代早期草案中"放开长任务步数上限"的思路。经核查，那一版把问题定位错了——详见 §2 方向修正。

> 本文所有行号基于方案分析时的代码状态，实施前需逐条复核。

---

## 1. 需求意图

用户在 AI 对话框中有两种方式表达「这件事请跑到完成」的显式意图：

1. **启动了 `/goal`**：目标驱动，语义即持续推进直到目标达成。
2. **发起了规划性任务迭代**（点击执行计划，弹出任务浮窗）：语义即按任务清单逐项推进直到清单收敛。

**统一要求**：两者走**同一套逻辑**；命中步数上限时**自动续下一轮**，而不是终止任务；直到任务完成才停。

### 1.1 验收标准

| 维度 | 要求 |
| --- | --- |
| 步数上限的角色 | **轮次边界**，不是任务终止条件 |
| 任务完成判定权 | 归模型（模型显式声明完成） |
| 可接受的停止原因 | 任务完成、用户主动停止、轮次失败、模型意外中断 |
| 不可接受的停止原因 | 命中步数上限 |
| 一致性 | 两种场景不产生两套并行机制 |

## 2. 方向修正：从"放开上限"到"上限即边界"

早期草案曾把方案定位为「长任务模式下把 `maxToolRounds` 设为不限制」。核查后该定位**错误**，原因有三：

1. **能力已存在**：设置项本就有「无限」档位（`maxToolRoundsSetting.ts:17`，0 → `Infinity`），不需要新增能力，只需要自动切换取数来源。
2. **`/goal` 本来就不会因步数上限停止**：`ideChatService.ts:9874` 无条件 `onSettled?.('completed', ...)`，不看 `finishReason`；`chatRpc.ts:1841-1842` 收到 `completed` 即调度续跑。**"步数上限 = 轮次边界"今天已经是既成事实。**
3. **真正缺失的是计划执行的续跑能力**：计划执行没有任何跨轮机制，命中上限即整轮终止。

因此本方案的实质是：**让计划执行复用 `/goal` 已有的续跑机制**，而不是给步数上限改值。这也意味着**步数上限配置本身不需要任何改动**——包括不需要新增 `longTaskMaxToolRounds` 设置项。

## 3. 现状事实核查

### 3.1 步数上限（本次不改，仅作为背景）

| 强制点 | 供给函数 | 默认值 |
| --- | --- | --- |
| `ideChatService.ts:9017` 主轮 | `resolveIdeAgentMaxSteps()` | 50 |
| `ideChatService.ts:5734` 子 agent 轮 | 同上 | 50 |
| `ideTeamOrchestrator.ts:976` 团队 expert | `resolveExpertMaxSteps()` | 25 |

解析语义（`agentSettingsResolveCore.ts:13-38`）：`0`/`"unlimited"`/`"off"` → `Infinity`；正数 → `Math.floor`；缺省 → 50。

AI SDK 的 `stepCountIs` 实现为 `({steps}) => steps.length === stepCount`（严格相等）。

### 3.2 `/goal` 跨轮续跑链路（可复用的成熟机制）

```
ideChatService.ts:9874      轮末无条件 onSettled('completed')
        ↓
chatRpc.ts:1841-1842        outcome==='completed' → scheduleGoalContinuationTurn
        ↓
chatRpc.ts:1627-1641        evaluateGoalContinuation 守卫
        ↓
chatRpc.ts:1644-1651        createContinuationScheduler（800ms + 定时器内二次复核 + 按线程去重）
        ↓
chatRpc.ts:1942-1946        dispatchTurn(winId, threadId, '', { goalContinuation: true })
        ↓
ideChatService.ts:8864-8870 buildGoalInjectionSection 注入 <goal-mode-context> / <goal-continuation>
```

关键模块构成：

| 模块 | 职责 | 复用性 |
| --- | --- | --- |
| `goals/goalContinuation.ts:25-38` | `shouldScheduleContinuation` 纯守卫 | 输入类型与 Goal 耦合 |
| `goals/goalContinuation.ts:71-107` | `createContinuationScheduler` 工厂 | **已工厂化，只吃 `evaluate`/`dispatch`，与 goal 无耦合** |
| `goals/goalModeHost.ts:19-31` | `threadMounts` 线程挂载表 + 每线程 `GoalModeRuntime` | 需扩展以承载 plan 型 |
| `goals/goalModeRuntime.ts` | 状态机（预算翻转、usage 记账、完成/暂停/丢弃） | **完全复用** |
| `goals/goalModeStore.ts` | SQLite `goals` 表持久化 + 重启重挂 | 需加列 |
| `goals/goalInjection.ts` | 提示注入段构建 | 需按 kind 分支 |
| `goals/goalModeCore.ts` | 类型定义 | 需加 kind 字段 |

`goals` 表结构：`id, workspace_id, title, prompt, status, budgets(JSON), usage(JSON), thread_id, last_error, created_at, updated_at, finished_at`。

### 3.3 计划执行（完全无状态、严格单轮）

| 环节 | 位置 | 现状 |
| --- | --- | --- |
| 触发 | `usePlanWizardActions.ts:325-378`（`onPlanBuild`）/ `:380-430`（`onExecutePlanFromEditor`） | 构造 `planExecute` → `onSend(..., { modeOverride: 'agent', planExecute })` |
| 载荷类型 | `ipcTypes.ts:343-348` | `{ fromAbsPath?, inlineMarkdown?, planTitle? }` |
| 消费 | `ideChatService.ts:7215-7233` | `buildIdeSystemPrompt` 优先读 `fromAbsPath`（重读最新），回落 inline 快照，重新按 `PLAN_EXECUTE_INJECT_MAX_CHARS = 200_000` 截断 |
| 跨轮 | — | **无**。`planExecute` 只存在于那一轮的 options |
| 结束标记 | — | **无**。`chatRpc.ts:2128-2152` 的 `onSettled` 只处理 goal 续跑 |

计划本身**没有生命周期状态**：`ParsedPlan`（`planParser.ts:34-39`）的 `status` 只存在于 `todos[]` 子项，计划文档层面无 `executing`/`completed`。`executedPlanKeys`（`chatRpc.ts:331-364`，存于 electron-store）只记录"哪些计划文件被执行过"，不记录执行状态。渲染层 `usePlanSystem.ts:77-89` 状态**纯内存**，重启即失。

### 3.4 两个必须避开的陷阱

**陷阱一：`mode === 'plan'` 不是执行阶段，且任务浮窗不可能出现**

`chatModeCore.ts:22-38` 的 `IDE_READONLY_MODE_STRIP_TOOLS` 第 25 行包含 `TodoWrite`，对 `plan`/`ask`/`debug` 剥离。而任务浮窗 `AgentBottomTodoPanel` 的数据源完全来自 `TodoWrite`（`AgentChatPanel.tsx:702,729`）。

| 阶段 | `mode` | `planExecute` | `TodoWrite` | 任务浮窗 |
| --- | --- | --- | --- | --- |
| 规划（撰写计划） | `'plan'` | 未设置 | 剥离 | 不出现 |
| 执行（点执行） | `'agent'` | **已设置** | 可用 | 出现 |

**结论**：判定信号是 `options.planExecute !== undefined`，绝不可用 `mode === 'plan'`（会永远判不中）。

**陷阱二：现有"步数收口"提示文案在长任务下是错的**

`ideChatService.ts:9784-9793`：

```typescript
if (summary.finishReason === 'tool-calls' && !controller.signal.aborted) {
  const stepNotice = `⚠ 已达到单次对话最大工具步数（${resolveIdeAgentMaxSteps()}），自动停止。请发送新消息继续。`;
```

在 `/goal` 下两处断言都与实际行为矛盾：「自动停止」——不停止，800ms 后自动续跑；「请发送新消息继续」——用户无需任何操作。

`maxToolRoundsSetting.ts` 文件头已确立项目原则「面板显示值必须等于真实生效值，避免显示撒谎」，同一原则在此处被破坏。**该缺陷独立成立，应优先修复。**

### 3.5 其他既有机制（排除项）

- `ideAsyncJobs.ts:16` 的 `IdeFollowUpKind` 实为 `'async_result' | 'steer'`，**不含** `followUp`/`nextTurn`；`sendHiddenMessage` 的 `deliverAs` 三个值中，goal 实际只用到 budget-limit steer，而它内部就是直接调 `requestGoalContinuation`（`goalBoot.ts:40-47`）。**该通道是传输别名，不是策略**，不构成更简单的替代路径。
- 定时任务链（`AgentJobsService` / `runAgentTask` / `FeatureAgent`，硬编码 `DEFAULT_MAX_STEPS = 5`）与本需求无关，全程不改。

## 4. 架构选型

### 4.1 三个候选

| 方案 | 做法 | 成本 |
| --- | --- | --- |
| **A：计划执行注册为 goal**（推荐） | 计划执行启动时创建 `kind:'plan'` 的 goal，续跑/完成/持久化/停止全部复用现成机制 | **~120 行 / 6 文件** |
| B：并行 PlanTaskState + 统一调度器 | 新建计划状态模块、新建持久化、新建完成信号、新建停止路径，再把两个调度器合一 | ~300 行 / 10+ 文件 |
| C：线程标记 + 复用调度器派发 | 不建状态，仅加线程级 bool 标记，复用 goal 调度器的 dispatch | ~60-80 行，但**仍需自造**完成信号、持久化、停止/恢复、冲突规则 |

### 4.2 选 A 的理由

**决定性依据**：方案 C 常被当作"更省的路径"，但它**并没有绕过任何难点**。一个能真正达成"直到完成"的最小实现，缺一不可地需要这五件事：

1. 完成信号
2. 持久化 + 重启恢复
3. 停止/暂停路径
4. 冲突规则（与既有长任务并存时怎么办）
5. 跨轮上下文重注入（计划全文在哪）

**这五项 goal 全部已具备且已上线。** C 只是把它们换个名字重造一遍，成本约为 B 的 60-80%，却拿不到 A 的成熟度——**净省约 20 行，不值得**。

其次，续跑调度链路**零改动**即可工作：`shouldScheduleContinuation` 判定的是"存在 enabled 且 status==='active' 的状态"，一个 `kind:'plan'` 的 goal 天然满足；而 `onSettled` 在 `ideChatService.ts:9874` 无条件触发续跑，所以"步数上限 = 轮次边界"**今天就已成立**，A 只需要补上"满足守卫的状态对象"。

### 4.3 选 A 的代价（反面论证，及为何可接受）

| 反对理由 | 处置 |
| --- | --- |
| 语义混淆：`/goal list` 出现用户没创建过的条目 | 加 `kind` 标签 + 列表徽标区分（~5 行） |
| `goal` 工具在计划执行中对模型可见，模型可能自行 `drop`/`pause` | **视为特性**：模型判断计划不可行时自行放弃，比无限空转好。靠提示词约束「仅在真正受阻时 drop」 |
| 今后每个 goal 特性都要考虑 plan 型（判别联合的长期税） | 真实但有界：一个字段 + 一个模板分支 |
| 若将来计划需要"按步骤 checkpoint / 从第 N 步恢复"，单目标 goal 模型拟合不佳 | 投机性需求（YAGNI）。kind 打标后将来要拆分也可平滑迁移 |

**结论**：A-full（含 kind 标签）是满足"直到完成"的最小正确实现，不存在更便宜的正确路径。

## 5. 完成判定（核心难题）

模型在轮次结束时，**主进程需要知道"任务是否已完成"**才能决定是否续跑。三个候选：

| 候选 | 结论 | 失效模式 |
| --- | --- | --- |
| **C1：`todoCore` 中全部 todo 为 `completed`** | **否决**（仅作 UI 进度展示） | ① 空列表即"全部完成"——首轮模型尚在探索时会被**空真**判定为完成而误停；反过来模型从不调 TodoWrite 则**永不停止** ② 纯内存，主进程重启即清空 ③ `TodoWrite` 是全量替换，偷懒模型一次调用就能造出"全完成"，**可审计性反而低于显式声明** ④ 计划中未被 todo 表达的步骤会被忽略 |
| **C2：模型显式调用 `goal({op:"complete"})`** | **采用** | 忘记调用 → 无限续跑（由提示词强制条款 + 中止/停止 + 可选预算缓解）；过早调用 → 提前停止（与任何显式声明同类，用户重跑即可）。**两类失效都是"沟通缺口"，可由提示词修复**；C1 的是"结构逻辑错误"，提示词修不了 |
| **C3：本轮无工具调用、自然收尾** | v1 否决 | 把"做完了"与"中途提问/阶段汇报"混同；且需 `finishReason` 透传（`ideChatService.ts:9874` 目前把一切压平成 `'completed'`）。可作为 v2 熔断输入（连续 N 轮无工具调用 → 自动暂停），不作主信号 |

**关键判据**：C2 的失效模式是**模型沟通问题**（可由提示词修正），C1 的是**判定逻辑问题**（提示词修不了）。这是选 C2 而非 C1 的实质理由。

## 6. 详细设计

### 6.1 `goals/goalModeCore.ts` — 类型扩展

```ts
/** 长任务种类：用户目标 / 计划执行 */
export type LongTaskKind = 'goal' | 'plan';

export interface Goal {
  id: string;
  /** 长任务种类（缺省 'goal'，兼容旧数据） */
  kind?: LongTaskKind;
  objective: string;              // plan 型 = planTitle，缺省「执行计划」
  status: GoalStatus;
  tokenBudget?: number;          // plan 型恒 undefined（直到完成语义）
  tokensUsed: number;
  timeUsedSeconds: number;
  /** plan 型：计划全文快照（200K 截断口径同 PLAN_EXECUTE_INJECT_MAX_CHARS） */
  planMarkdown?: string;
  /** plan 型：计划文件绝对路径（续跑轮优先重读最新，注入层既有语义） */
  planFromAbsPath?: string;
  createdAt: number;
  updatedAt: number;
}
```

### 6.2 `goals/goalModeRuntime.ts` — `createGoal` 入参扩展

```ts
async createGoal(input: {
  objective: string;
  tokenBudget?: number;
  kind?: LongTaskKind;
  planMarkdown?: string;
  planFromAbsPath?: string;
}): Promise<GoalModeState>
```

仅 goal 对象字面量变化（~4 行）。**既有冲突规则直接复用为计划冲突规则**（新建 goal 时若线程上存在非 complete/dropped 的 goal 则抛错，需复核其行号）。

### 6.3 新增 `goals/planGoalBridge.ts`（~70 行，唯一新模块）

```ts
export interface PlanGoalBootstrapInput {
  threadId: string;
  workspaceId: string;        // 复用 chatRpc 既有身份键解析（见 §6.5 提取）
  planTitle?: string;
  planMarkdown: string;       // 已截断快照
  fromAbsPath?: string;
}

export type PlanGoalBootstrapResult =
  | { ok: true; goalId: string }
  | { ok: false; error: 'goal-conflict'; message: string };

/** 计划执行启动引导：同步冲突判定 + 挂载 plan 型 goal（状态同步落位，持久化异步） */
export function bootstrapPlanGoal(input: PlanGoalBootstrapInput): PlanGoalBootstrapResult;
```

实现要点：peek 状态 → 复刻 `createGoal` 的冲突规则 → `ensureGoalRuntimeForThread` → 触发 `createGoal({ kind: 'plan', ... })`。

> **时序必须用测试钉住**：`createGoal` 的状态写入（`setState`）在调用内**同步**完成，首个真正的挂起点是 `await host.emit(...)`，而 `emitGoalUpdated` 目前是空实现。因此 `void createGoal(...)` 返回控制权后，`peekGoalModeStateForThread` 立即可见已启用的 plan goal，`buildIdeToolSet`（`ideChatService.ts:2503-2511`）随即注册 `goal` 工具、`buildGoalInjectionSection`（`:8864-8870`）随即为首轮渲染 active 块。同步前缀 + 微任务先于 IO 双重保证该顺序——**但必须写测试锁住**。

### 6.4 `goals/goalPrompts.ts` — 计划模板

`renderGoalPrompt` 按 `goal.kind === 'plan'` 分支到 `PLAN_ACTIVE_TEMPLATE` / `PLAN_CONTINUATION_TEMPLATE`。

**计划续跑模板是"完成纪律"的承重件**，必须写明：

- 继续执行计划直至全部步骤完成并逐项验证；计划全文每轮重新注入 system
- 用 `TodoWrite` 维护步骤清单；清单为空（如重启后）先从计划全文重建
- 全部步骤完成且验证通过后，**必须调用 `goal({op:"complete"})` 收口，禁止仅用文本收尾**
- 预算耗尽 ≠ 完成（继承既有约束句式）

### 6.5 `chatRpc.ts` — 两个接线点

**(a) 启动引导**（`startChatSend` 中 `/goal` 拦截之后、`dispatchTurn` 之前；`chat:editResend` 同理）：

```ts
// info 计划执行引导：planExecute 载荷在场时挂载 plan 型 goal（冲突即拒绝派发）
if (payload.planExecute) {
  const boot = bootstrapPlanGoal({
    threadId,
    workspaceId: resolveThreadGoalWorkspaceId(thread),
    planTitle: payload.planExecute.planTitle,
    planMarkdown: payload.planExecute.inlineMarkdown ?? '',
    fromAbsPath: payload.planExecute.fromAbsPath,
  });
  if (!boot.ok) return { ok: false, error: boot.error, message: boot.message };
}
```

需把当前内联在 goal 命令拦截中的 workspaceId 解析提取为共享 `resolveThreadGoalWorkspaceId(thread)`。

**(b) 续跑派发重挂载荷**（`chatRpc.ts:1942-1946`）：

```ts
dispatch: (threadId) => {
  const winId = readThreadWin(threadId);
  const state = peekGoalModeStateForThread(threadId);
  // info plan 型续跑：重挂计划执行载荷（计划全文每轮由 system 重新注入）
  const planExecute = state?.goal.kind === 'plan' ? {
    planExecute: {
      planTitle: state.goal.objective,
      inlineMarkdown: state.goal.planMarkdown,
      ...(state.goal.planFromAbsPath ? { fromAbsPath: state.goal.planFromAbsPath } : {}),
    },
  } : {};
  dispatchTurn(winId, threadId, '', { goalContinuation: true, ...planExecute });
}
```

`buildIdeSystemPrompt` 已优先读 `fromAbsPath` 并重新按 200K 截断——**注入层零新增代码**。续跑轮无 `mode` 载荷 → 回退 `agent` 模式，`TodoWrite` 与全量工具集可用。

> **这一步是 A 方案唯一真正的新机制**（~10 行）。计划全文存活在每轮 system 提示里，续跑轮必须重挂，否则模型看不见计划。

### 6.6 `goals/goalModeStore.ts` — 表结构

新增 `kind`（string，默认 `'goal'`）与 `plan_path`（string，可空）。plan 型行的映射：`prompt` ← `planMarkdown`，`title` ← objective。行映射按 kind 分支。一次性幂等迁移将既有行 `kind` 置为 `'goal'`（有 `migrateLegacyGoalRows` 先例）。

`listMountedActiveGoalStates` / `remountGoalForThread` **无需改动**（kind 无关）。

### 6.7 `goals/goalCommandsCore.ts` — `/goal list` 徽标

plan 型行加「［计划］」前缀（~5 行）。`/goal stop` / `show` / `resume` **完全不变**——这正是复用带来的收益。

### 6.8 完全不改动的部分

`shouldScheduleContinuation`、`createContinuationScheduler`、`evaluateGoalContinuation`、`scheduleGoalContinuationTurn`、`chatRpc.ts:2128-2141` 的 `onSettled` 接线、`runIdeChatTurn` 的 goal 记账钩子、中止→暂停路径（`ideChatService.ts:9711`）、`goalBoot` 重启重挂。

## 7. 风险与缓解

| # | 风险 | 缓解 |
| --- | --- | --- |
| 1 | **无限续跑**：plan 型 `tokenBudget: undefined` → `flippedToBudgetLimited` 永不触发（`goalModeRuntime.ts:269-275`） | 模板强制"必须 complete"条款；中止按钮 → `onTaskAborted('interrupted')` → paused（`ideChatService.ts:9711`）；`/goal stop`；`/goal show` 可见 `tokensUsed`。v2 可加熔断：连续 N 轮无工具调用 → 自动暂停并提示 |
| 2 | **重复续跑** | 无新增风险。调度器已按线程去重（`goalContinuation.ts:86-98` 取消后重设 + 定时器内二次复核）、`onSettled` 每轮一次、`isRunning` 守卫、队列排空与续跑的竞态由 `isThreadFullyIdle` 收口 |
| 3 | **重启中断** | goal 行经 `goalBoot` 重挂，但**不自动续跑**（继承既有设计：等下一条用户消息）。todo 为纯内存会清空 → 模板指示"清单为空先从计划全文重建"。需验证行映射能完整往返 `kind`/`planMarkdown`/`planFromAbsPath` |
| 4 | **上下文膨胀** | 200K 计划 + 每轮 50 步历史；既有 `compactState` 压缩处理溢出，且 system 注入每轮重建（这正是 §6.5(b) 必须重挂的原因）。注意 `'length'`（token 截断）同样映射为 `onSettled('completed')` → 会自动续跑，模型反复触顶会形成小轮循环，靠停止/中止兜底，与既有 goal 行为一致 |
| 5 | **用户中途发消息** | 运行中 `chat:send` → `chat-in-flight` → 渲染层入队 → 空闲后排空为正常轮（计划重注入）→ settle → 循环恢复。pending 输入守卫防重复派发。**这是特性**：用户可在计划中途干预 |
| 6 | **A 特有边界**：队列中的计划执行在 plan goal 已激活时到达 → 引导被拒 → 队列项失败 → 渲染层需优雅提示 | 纳入实现范围（错误提示文案） |
| 7 | **注入顺序**（`void createGoal` 后首轮能否看到 goal 工具与注入段） | §6.3 的同步前缀 + 微任务双保证，**必须写测试钉住** |

## 8. 需你确认的决策点

| # | 决策点 | 选项 | 建议 |
| --- | --- | --- | --- |
| 1 | **冲突策略**：线程上已有活跃长任务时启动计划执行 | 拒绝并提示 / 自动取代（旧任务置 dropped 后新建） | **拒绝并提示**（与既有 `createGoal` 规则一致，不静默丢弃用户手建目标） |
| 2 | **计划预算** | 默认无限制（直到完成）/ 可配默认上限 | **默认无限制**（符合"直到完成"语义） |
| 3 | **`/goal list` 展示** | 徽标区分 / 过滤隐藏 | **徽标区分** |
| 4 | **轮次失败语义**：某轮 `failed`/`aborted` 后 | 停自动续跑，等下一条用户消息（继承 goal）/ 退避自动重试 | **继承 goal 行为** |
| 5 | **重发含计划载荷的历史消息**（`chat:editResend`）且 plan goal 仍活跃 | 拒绝 / 自动 drop 后重启 | **v1 拒绝** |
| 6 | **团队 expert 轮**（`resolveExpertMaxSteps`，25 步上限） | v1 不纳入 / 一并纳入 | **v1 不纳入**（团队编排在对话框之外） |
| 7 | **提示文案修复**（§3.4 陷阱二） | 本方案内一并修 / 摘出先行修 | **摘出先行修**（约 5 行，独立成立） |

## 9. 改动清单

### 主进程（5 文件）

| 文件 | 改动 | 量 |
| --- | --- | --- |
| `src/main/utils/aiRuntime/ide/goals/planGoalBridge.ts` | **新增**，唯一新模块 | ~70 行 |
| `src/main/utils/aiRuntime/ide/goals/goalModeCore.ts` | `LongTaskKind` + `Goal` 加 4 字段 | ~12 行 |
| `src/main/utils/aiRuntime/ide/goals/goalModeRuntime.ts` | `createGoal` 入参扩展 | ~4 行 |
| `src/main/utils/aiRuntime/ide/goals/goalModeStore.ts` | 加 2 列 + 行映射分支 + 幂等迁移 | ~35 行 |
| `src/main/utils/aiRuntime/ide/goals/goalPrompts.ts` | 计划态模板 2 套 | ~30 行 |
| `src/main/utils/aiRuntime/ide/goals/goalCommandsCore.ts` | `/goal list` 徽标 | ~5 行 |
| `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts` | 引导接线 + 续跑重挂载荷 + 提取 workspaceId helper | ~30 行 |

### 渲染层（1 文件，按需）

`usePlanWizardActions.ts` — 冲突被拒时的错误提示呈现（决策点 1 / 风险 6）。

**合计约 190 行（含类型、迁移、模板与错误呈现），无新依赖，schema 仅在既有 `goals` 表加 2 列。**

### 明确不改动

- `maxToolRounds` 设置项、UI、持久化链路（**方向修正后不再需要**）
- `ideChatService.ts:9017` / `:5734` 步数上限强制点
- `ideTeamOrchestrator.ts` 团队 expert
- `shouldScheduleContinuation` / `createContinuationScheduler` / `onSettled` 接线 / goal 记账与中止路径
- 定时任务链（`AgentJobsService` / `runAgentTask` / `FeatureAgent`）
- `todoCore.ts`（todo 仍只作 UI 展示，不作控制信号）

## 10. 验收与测试

### 必测用例（Jest）

| 用例 | 断言 |
| --- | --- |
| `bootstrapPlanGoal` 冲突/成功/二次引导幂等 | 冲突返回 `goal-conflict`；成功返回 goalId；重复引导行为确定 |
| **时序钉住** | 引导后立即 `buildIdeToolSet` 含 `goal` 工具（锁住 `void createGoal` 顺序） |
| `goalModeStore` 行映射往返 | `kind`/`planMarkdown`/`planFromAbsPath` 完整往返；旧行迁移后 `kind='goal'` |
| `goalPrompts` 回归 | 计划模板按 kind 正确渲染；**goal 型模板逐字节不变** |
| 续跑派发载荷 | plan 线程派发携带 `planExecute`；goal 线程不携带 |
| **步数上限轮次边界**（核心需求） | `stopWhen: stepCountIs(2)` + 工具循环 mock → 轮次 settle `completed` → 调度器触发 → 第二轮派发 |
| 完成判定 | 模型调 `goal({op:"complete"})` → status 变 complete → 守卫不再续跑 |

### 静态检查

`pnpm run typecheck`、改动文件 `eslint`（不使用 eslint 注释关闭校验）、`pnpm run rules:check`。

### 手工验证

- 50 步上限下计划执行确实自动续跑，任务浮窗跨轮持续可见
- 中途中止 → 转为 paused，循环干净停止
- 无 todo 的首轮不会被误判为完成
- 队列中计划执行在 plan goal 活跃时被拒 → 渲染层优雅提示
- 团队 expert 与子 agent 行为与改动前完全一致

## 11. 备选方案记录（为何不做）

- **并行 `PlanTaskState` + 统一调度器**：需自造完成信号、持久化、停止/恢复、冲突规则，且要长期维护第二套长任务生命周期。goal 已把这五项全部做完并上线。
- **线程标记 + 复用调度器派发**：看似最省，实则未绕过任何难点，最终收敛为上一方案的缩水版，约多付 20 行却失去持久化与停止能力。
- **新建通用 `ILongTask` 抽象层**：只有两种长任务时属于投机性泛化。加了 `kind` 标签的 goal **就是** LongTask 抽象的最小实现——一个 runtime、一个 store、一个调度器、两套模板。等第三种长任务出现再抽层。
- **改用 `deliverAs:'followUp'|'nextTurn'` 隐藏消息通道**：该通道在 goal 内部本就只是 `requestGoalContinuation` 的别名（`goalBoot.ts:40-47`），是传输而非策略，缺少 800ms 去抖、定时器内守卫复核、按线程去重。调度器 = 策略，隐藏消息 = 传输。
- **把 `maxToolRounds` 在长任务下设为不限制**：见 §2，方向性误判。单轮无界会同时失去"每轮有界"带来的上下文压缩机会与错误隔离。
- **以"全部 todo 完成"作为完成信号**：见 §5，五类失效模式，其中"空真"与"可审计性低于显式声明"属结构性缺陷。
