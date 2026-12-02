# 03 策略与准入 gate

> 覆盖 solution.md：8.1 程序层（Fast Path）
> 原型依据：`proto:src/policy.ts`、`proto:src/admission.ts`、`proto:docs/002-authorization.md`

## 1. 采用什么设计

**gate 是纯确定性的准入判定，零模型调用。** 它回答两个问题：

1. 这条 Trigger 的**强度**是什么？（explicit / inferred / 不接纳）
2. 依据是什么？（basis：addressed / followup / admission / bot）

判定结果直接决定 assessment 是否需要跑、以及能否 accept。

```
Trigger + Thread + 该 Thread 上的工单列表
        │
        ▼
   ┌─────────┐
   │  gate   │  ← 纯代码，无 I/O，无模型
   └────┬────┘
        │ { strength, basis }
        ▼
   assessment（仅 inferred 或需完整研判时）
```

## 2. 采用什么方案

### 2.1 强度三级

| 强度 | 触发条件 |
|---|---|
| **explicit** | 白名单上的人直接寻址 Agent；或在该 Thread 已有工单时的跟进；或 admission 单元格设为 explicit |
| **inferred** | 不在白名单的人在有工单的 Thread 上跟进（除非其单元格设为 explicit）；admission 单元格设为 inferred；Source 机器人列表中的机器人寻址 Agent 或在该 Source 接收全部消息的范围内发言 |
| **not admitted** | 其它机器人的消息；admission 表设为 ignore 的一切；所有 inferred 场景在 `off` 模式下 |

出处：`proto:docs/002-authorization.md#Strength`。

### 2.2 Admission 表格：三行三列

行是**接收范围**，列是**发送者状态 + 是否寻址**：

| 单元格 | 可选值 | 默认 |
|---|---|---|
`listedUnaddressed`（在名单、未寻址） | inferred / ignore | **inferred** |
`unlistedAddressed`（不在名单、寻址） | explicit / inferred / ignore | **ignore** |
`unlistedUnaddressed`（不在名单、未寻址） | inferred / ignore | **ignore** |

```ts
export const ADMISSION_OPTIONS = {
  listedUnaddressed: ['inferred', 'ignore'],
  unlistedAddressed: ['explicit', 'inferred', 'ignore'],
  unlistedUnaddressed: ['inferred', 'ignore'],
} as const

export const ADMISSION_DEFAULTS = {
  listedUnaddressed: 'inferred',
  unlistedAddressed: 'ignore',
  unlistedUnaddressed: 'ignore',
}
```

出处：`proto:src/admission.ts#L9-L13`。

**关键约束**：`unlistedAddressed` 是唯一允许 `explicit` 的单元格。未寻址的消息**永远不能**是 explicit —— 这是硬规则，不是配置项。

### 2.3 哪些行可用哪些单元格

| 场景 | 可用单元格 |
|---|---|
| Source 只接收 @ 消息（如 Feishu 群设为「仅 @」） | 只有 `unlistedAddressed` 有意义 |
| Source 接收全部消息（如 Feishu 群设为「全部消息」） | 三个都可用 |
| CI 结果（无发送者） | 只有 `unlistedUnaddressed` |

出处：`proto:docs/002-authorization.md#Admission`。

**为什么**：如果 Source 根本收不到未寻址消息，给用户一个「未寻址消息如何处理」的开关就是误导。

### 2.4 机器人处理独立于表格

```ts
// 概念：机器人走 bot 列表，不走 admission 表格
```

- 识别方式：GitHub App、以 `[bot]` 结尾的 login、Feishu 机器人
- 在 Source 机器人列表中的机器人：**只能产生 inferred**，永不 explicit
- 不在列表中的机器人：直接不接纳
- 机器人**不能 stop 工单**

出处：`proto:docs/002-authorization.md#Bots and automated reviewers`。

## 3. 为什么这样设计

### 3.1 为什么 gate 必须是纯确定性代码

文章 3.1 节的论断：环境事件「高噪音、低触发率」，如果每条都调模型，延迟与成本都不可接受。

原型的实现印证了这一点 —— gate 里没有任何 I/O：

- `Scope.scope(trigger)` 查内存中的配置
- admission 表格是配置查表
- 机器人判定是正则/后缀匹配

**量化收益**（文章 7.2 节）：批处理下单个决定分摊推理时间从 6.4s 降到 1.6s；gate 前置让绝大多数噪音连模型都不进。

### 3.2 为什么 explicit 不能靠 inferred 升级

如果「不在名单的人寻址 Agent」的默认单元格是 explicit，那么任何人都能通过 @ 一次就获得完整授权 —— 这是权限泄漏。默认 `ignore` 意味着：**要让人能发起工作，必须显式把人加进白名单，或显式把该单元格改成 explicit**。

原型对这一点的表述（`docs/002`）：`Setting the unlisted-addressed cell to explicit lets anyone in that scope request work by mentioning the agent. This can be useful for a dedicated support chat.` —— 即这是**有意的显式放宽**，不是默认行为。

### 3.3 为什么机器人不能 explicit

机器人可能被伪造、被劫持、被配置成高频发言者。如果机器人能产生 explicit，一个失控的 CI 机器人就能无条件触发工单。限制为 inferred 意味着仍需过 assessment（且需 `auto` 模式），多一道关。

### 3.4 为什么 follow-up 绕过 admission 表

Thread 上已有工单时，后续讨论天然属于「继续既有工作」。如果每次跟进都要查表，群里的正常讨论会被反复打断。

但原型保留一个例外：**若某单元格显式设为 explicit，则连跟进也升为 explicit**。这允许「在专用支持群里，所有消息都算明确请求」这种场景。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 零模型成本 | 噪音在进入 assessment 前被消耗最少资源地丢掉 |
| 权限可审计 | 每次准入都产出 `{strength, basis}` 并记入 Mandate |
| 默认安全 | 未在白名单的人默认 ignore，需显式放宽 |
| 配置面小 | 三行三列，且很多行在特定场景下不可用（自然减少误解） |
| 规则可测 | 纯函数，可穷举所有输入组合做单测 |

## 5. 与 Policy 版本的关系

gate 依赖的**全部输入**构成 Policy 版本：

```ts
// 版本 = hash(规则集 + accept 模式 + 各 Source 的 Policy 分片（含机器人列表）)
```

- 每个 Mandate 记录它被批准时的版本
- 版本变化时：**运行中的 Eval 丢弃并重排队**；**受影响的活工单收到 policy-change 输入**
- 但**不立即吊销**活工单的 Mandate —— 只在恢复前重新校验

出处：`proto:docs/002-authorization.md#Policy version`；`proto:src/policy.ts` 的 `policyVersion`。

**为什么不能立即吊销**：正在做的工作被中途撤销会留下半成品。原型的选择是「记录并通知」，让 Executor 知道规则变了，自己决定如何收尾。

## 6. accept 模式三档

| 模式 | 效果 |
|---|---|
| `off` | 任何推断都不可成为候选 |
| `observe`（默认） | 推断候选会被研判，正判定记为 ignore 并标「would accept」，**不实际接单** |
| `auto` | 推断候选的正判定会实际接单 |

出处：`proto:docs/002-authorization.md#Accept mode and rules`。

**为什么默认 observe**：主动工作（无人明确要求）风险最高。先观察「如果我开了 auto，它会做什么」，确认无误后再切 auto。这是渐进式放权。

## 7. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| gate 纯函数 | 无（靠提示词内 `decision.route === 'team'` 判断） | **新增** `superagent/gateCore.ts` |
| admission 三行三列 | 无 | **新增**，配置面接入设置域 |
| 白名单 | 渠道有 onebotApprovalRoles 等零散机制 | **收敛**为 Source Policy 的 allowed 列表 |
| 机器人识别 | 无统一识别 | **新增**，按 Source 实现 |
| Policy 版本化 | 无 | **新增**，hash 口径对齐原型 |
| accept 模式 | 「自动升级 team」的隐式行为 | **改造**：显式三档，默认 observe |

**Yuna 需特别注意**：现有 `agent.auxiliaryModelPolicy` 是「辅助服务策略」（judge/auxiliary 的可否用），与这里的 Policy（准入规则）**不是同一概念**，不要混用命名。建议前者保持不动，后者命名为 `superagentPolicy`。

## 8. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| gate 实现 | 纯代码 | 模型判断 | 噪音成本不可接受 |
| 未寻址消息 | 永不 explicit | 可配置为 explicit | 否则 @ 一次即获全权 |
| 机器人 | 最多 inferred | 可 explicit | 失控机器人会无条件触发 |
| 版本变化 | 通知不吊销 | 立即撤销 | 半成品工作比过期授权更糟 |
| 默认模式 | observe | auto | 主动工作需先观察再放权 |
