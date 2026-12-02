# 04 研判 assessment

> 覆盖 solution.md：8.1 语义层（Slow Path）
> 原型依据：`proto:src/policy.ts#L40-L61`、`proto:src/app/assessment.ts`、`proto:docs/002-authorization.md`

## 1. 采用什么设计

**assessment 是 gate 之后的模型判定**，由 Main Session 执行。它以「候选卡片」形式被 steer 进 Main Session 的当前轮次，模型读上下文后产出结构化判定。

```
gate 产出 inferred 候选
        │
        ▼
┌──────────────────────────────────────────┐
│ assessment effect（kind: 'assessment'）   │
│ MasterAssessor.request → 排队            │
└──────────────┬───────────────────────────┘
               │ steer 进 Main Session 轮次
               ▼
┌──────────────────────────────────────────┐
│ Main Session 调用 orchestrator_eval       │
│  → 拿到 Thread 上下文 + 规则清单           │
│  → 逐条规则判定 matched / not matched     │
│  → 调用 orchestrator_eval_decide          │
└──────────────┬───────────────────────────┘
               │ Assessment 结构
               ▼
┌──────────────────────────────────────────┐
│ assessmentOutcome() 校验并转 Engine 结果   │
│  → accept / ignore / unavailable          │
└──────────────────────────────────────────┘
```

出处：`proto:docs/007-architecture.md#MasterAssessor`、`proto:src/policy.ts#L40`。

## 2. 采用什么方案

### 2.1 Assessment 的数据结构

```ts
interface Assessment {
  /** 顶层决定 */
  decision: 'accept' | 'ignore' | 'unavailable';
  /** 逐规则判定：必须覆盖每一条 enabled 规则恰好一次 */
  rule_assessments: Array<{ rule_id: string; matched: boolean; reason: string }>;
  /** 方向判定：是否真的要求实现、目标是否明确、是否需要设计决策 */
  direction: unknown;
  /** 工单标题 */
  title: string;
  /** 工作范围 */
  scope: string;
  /** 判定理由 */
  reason: string;
  /** 意图证据（accept 必填） */
  intent_evidence?: string | null;
  /** 确认语（发给用户的回执） */
  acknowledgement?: string | null;
  /** 工作目录名 */
  worktree_name?: string;
}
```

出处：`proto:src/policy.ts#L30-L33`。

### 2.2 校验的四道硬门

```ts
export function assessmentOutcome(assessment, settings, strength): AssessmentOutcome {
  // 门 1：必须覆盖每条 enabled 规则恰好一次
  if (judged.length !== enabled.length || ids.size !== judged.length || enabled.some(r => !ids.has(r.id)))
    throw new Error('Exactly one assessment for every enabled rule is required')

  // 门 2：direction 必须明确（要求实现 + 目标已定 + 无需设计决策）
  if (!directionAllowed(assessment.direction)) return { kind: 'ignore', reason: { code: 'directionUnsettled' } }

  // 门 3：至少要命中一条规则
  if (!matches.length) return { kind: 'ignore', reason: { code: 'noRuleMatched' } }

  // 门 4：accept 必须给出意图证据
  if (!assessment.intent_evidence) throw new Error('Acceptance requires intent_evidence')

  // 门 5：inferred + 非 auto 模式 → 降级为 observe
  if (strength === 'inferred' && settings.eval.mode !== 'auto')
    return { kind: 'ignore', audit: { ..., would_accept: true, proposal }, reason: { code: 'observed' } }

  return { kind: 'accept', ... }
}
```

出处：`proto:src/policy.ts#L40-L61`。

### 2.3 direction 的三元判定

```ts
export function directionAllowed(value: unknown): value is AdmissionDirection {
  const result = AdmissionDirectionSchema.safeParse(value)
  return result.success
    && result.data.implementation_requested          // 确实要求实现
    && result.data.target_basis !== 'undetermined'   // 目标已确定（specified 或 existing-standard）
    && !result.data.requires_design_decision         // 无待定的设计决策
}
```

出处：`proto:src/policy.ts#L26-L29`、`#L18-L24`。

**三个条件对应三类拒绝**：

| 条件不满足 | 含义 | 典型场景 |
|---|---|---|
| 未要求实现 | 只是讨论/提问 | 「这个按钮为什么这样设计？」 |
| 目标未定 | 不知道改哪里/改成什么 | 「这个页面感觉怪怪的」 |
| 需要设计决策 | 涉及风格/交互选择 | 「重新设计一下这个列表」 |

只有三条全部满足，才认为这是一个**可执行的明确任务**。

## 3. 为什么这样设计

### 3.1 为什么要求「逐条规则判定」

如果只输出一个总体 accept/ignore，模型可能因为某条规则被强烈触发而忽略其它不匹配的规则。要求逐条判定：

- 强制模型对每条规则都表态
- 审计时能看到「哪条命中、哪条没命中」
- 规则增删后，判定行为可预测

代码层面这是硬校验（`throw`），不是提示词建议。

### 3.2 为什么 accept 必须给 intent_evidence

`intent_evidence` 是「从原文摘出的、表明用户确实要求做这件事」的原文片段。

**为什么不能省**：模型容易把「描述现象」误判为「要求修复」。要求引用原文，等于强制它区分「用户在说事实」和「用户在提要求」。

### 3.3 为什么 inferred 在非 auto 模式下要降级而不是拒绝

原型把结果记为 `ignore` + `would_accept: true` + `proposal`（含 title/scope/worktree_name）。

**为什么**：这是「观察模式」的核心价值 —— 系统记录「如果我开了 auto，我会做这件具体的事」。人可以在面板上看到这些记录，确认行为符合预期后再切 auto。

如果直接丢弃，人就永远无法验证系统判断得对不对。

### 3.4 为什么上限只有 4 个并发

```ts
// assessment effect: limit 4, none while paused
```

出处：`proto:docs/007-architecture.md` 的 Effects 表。

**为什么**：assessment 全部 steer 进**同一个** Main Session 的 turn。并发过高只会让候选互相挤压上下文。4 是一个经验值，与 Main Session 单会话吞吐匹配。

### 3.5 超时与重试

| 环节 | 值 | 说明 |
|---|---|---|
| deadline 起算点 | 候选**送达** Main Session 时 | 等待投递的时间不计 |
| 未送达的候选 | **永不过期** | 因为还没开始「判定」 |
| 超时后 | 重排队，连续两次 | 第 3 次记 `unavailable` |
| 判定失败 | 直接记 `unavailable` | 可由后续 Trigger 重启新 Eval |
| Policy 变化 | 记 `unavailable` + 立即按新版本重排队 | 旧版本的判定无意义 |

出处：`proto:docs/002-authorization.md#When Eval does not finish`。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 判定可审计 | 逐规则 + 理由 + 证据，全部入库 |
| 意图不误判 | 四道硬门强制区分「描述」与「要求」 |
| 放权可渐进 | observe 模式留痕，人验证后再 auto |
| 失败可恢复 | 超时重排、失败降级、Policy 变化重判 |
| 成本可控 | 并发上限 4，且只有过 gate 的候选才进来 |

## 5. 候选的忽略捷径

原型允许一个例外：如果候选卡片**明显不涉及任何 enabled 规则**（如纯闲聊），Main Session 可**直接忽略**而不做完整 assessment。

- Decision 记录 `ignoredFromCard` 以区分「卡片直判」与「规则研判」
- 捷径**只适用于 ignore**，绝不适用于 accept

出处：`proto:docs/002-authorization.md#Routing candidates`。

**为什么留这个捷径**：完整 assessment 要求逐条规则判定，对纯闲聊是浪费。但正向（接单）必须走完整流程。

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| assessment 结构 | 无 | **新增** 类型与校验器 |
| 逐规则判定 | 无 | **新增**，规则集接设置域 |
| direction 三元门 | 无 | **新增** |
| would_accept 留痕 | 无 | **新增**，面板 Eval 页展示 |
| assessment effect | 无 | **新增**，接入 Effects 队列 |
| steer 进 Main Session | 有 `dispatchTurn` + 队列机制 | **复用** `pendingQueues` 与 turn 派发 |

**Yuna 实现要点**：原型通过 DSH 的 inbox 机制把候选 steer 进 turn（`proto:docs/007-architecture.md#Notices`）。Yuna 对应的是 `chatRpc` 的「后续轮派发」出口（`chatRpc.ts#5155` 附近的 `dispatchTurn`），可复用来承载候选投递。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 规则判定方式 | 逐条必须表态 | 单一总体判定 | 防止一条强规则掩盖其它不匹配 |
| 意图证据 | accept 必填 | 可选 | 强制区分「描述」与「要求」 |
| 观察模式结果 | 记 would_accept | 直接丢弃 | 人需要验证系统会做什么 |
| 闲聊捷径 | 仅 ignore 可用 | 也用于 accept | 接单必须走完整流程 |
| 超时未送达 | 永不过期 | 按时计超时 | 还没开始判定 |
