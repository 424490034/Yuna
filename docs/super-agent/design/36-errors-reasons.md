# 36 错误码与理由码体系

> 覆盖：拒绝请求的结构化错误、决策的结构化理由
> 原型依据：`proto:src/core/errors.ts`（全文 61 行）、`proto:src/core/reasons.ts`（全文 38 行）

## 1. 采用什么设计

**两套互补的编码体系：`UserError` 表示「请求被拒」（可行动），`Reason` 表示「为什么这样决定」（可审计）。**

```
UserError（拒绝）
  ├─ 分类：missing（404）/ refused（400）
  ├─ 46 个码，每码带英文模板
  └─ 用途：告诉调用方「为什么不能做」「如何改」

Reason（理由）
  ├─ 21 个码 + 自由文本 said
  ├─ 用途：记录决策依据、过滤原因、结束原因
  └─ 可带 triggerId（批次内定位）
```

## 2. 采用什么方案

### 2.1 UserError：分类 + 模板 + 插值

```ts
export const USER_ERRORS = {
  unknownTicket: ['missing', 'Unknown ticket'],
  ticketEnded: ['refused', 'Ticket has ended'],
  notRetryable: ['refused', 'Only an open ticket can be retried, and only when ...'],
  modelUnavailable: ['refused', 'The {block} model is not available: {error}'],
  ...
} as const satisfies Record<string, readonly ['missing' | 'refused', string]>

export class UserError extends Error {
  readonly missing: boolean
  constructor(readonly code: UserErrorCode, readonly values: Record<string, string> = {}) {
    const [kind, text] = USER_ERRORS[code]
    super(text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match))
    this.missing = kind === 'missing'
  }
}
```

出处：`proto:src/core/errors.ts#L2-L61`。

**三个设计要点**：

| 要点 | 作用 |
|---|---|
| 二分分类 `missing` / `refused` | 直接映射 HTTP 404 / 400，调用方无需判断 |
| 模板内嵌 | 错误文案与码同源，不会漂移 |
| 运行时插值 | `{block}` 等占位由 values 填充 |

### 2.2 46 个错误码的分组（关键：每组对应一类错误场景）

| 组 | 码 | 典型场景 |
|---|---|---|
| **找不到**（missing，7 个） | `unknownTicket` / `unknownProblem` / `unknownTrigger` / `unknownAssignment` / `unknownBlock` / `unknownPromptRevision` / `unknownPromptPart` | 记录已删除或 id 错误 |
| **工单状态**（6 个） | `ticketEnded` / `ticketStopped` / `mandateRevoked` / `notRetryable` / `assignmentEnded` / `evalFinished` | 状态不允许该操作 |
| **权限与准入**（4 个） | `notAdmissible` / `notExplicit` / `workerDecides` / `notReached` | 不该由你处理 |
| **订阅限制**（3 个） | `sourceThread` / `followedThread` / `notFollowing` | 不能退订自有/强制订阅 |
| **交回限制**（2 个） | `handedBack` / `handedBackHere` | 只能交回一次 |
| **提问/答复**（7 个） | `questionWithResult` / `askerWithoutQuestion` / `notAsker` / `notAnswerable` / `notAttention` / `notQuestion` / `noAnswer` | 结构化提问的严格校验 |
| **确认**（3 个） | `ackEnded` / `ackNoChannel` / `ackNotPerson` | 确认必须针对原始人类消息 |
| **就绪态**（1 个） | `notReady` | 未验证就绪不能交付 |
| **配置权限**（2 个） | `panelOnlyEnvironment` / `panelOnlyAccounts` | 只有面板能改高危配置 |
| **提示词**（3 个） | `promptTooLong` / `promptPlaceholders` / `promptPartEmpty` | 提示词校验 |
| **Source**（3 个） | `sourceNotInstalled` / `noLabels` / `nothingToSync` | Source 不可用 |
| **其它**（3 个） | `setupComplete` / `modelUnavailable` / `noChannel` | — |

**为什么值得逐条列出**：每一条都对应一个真实出现过的错误场景。这份清单实际上是**领域规则的负面表达**——「不能做什么」比「能做什么」更容易穷举和验证。

### 2.3 三条最重要的「拒绝语义」

#### ① `notExplicit`：路由借口不足

```
'An accept through orchestrator_route is for explicit requests from allowed senders;
assess proactive candidates with orchestrator_eval and orchestrator_eval_decide'
```

**含义**：不能用 `orchestrator_route` 直接 accept 推断类候选，必须走 assessment。

**为什么**：route 是「快速路由明确请求」；推断类需要完整研判。混用会绕过 assessment。

#### ② `workerDecides`：Main Session 不得抢跟进

```
'This message reached ticket {tickets} on its thread: its worker decides whether it belongs there
and hands back what does not, which then arrives as a candidate.
Only a stop goes through orchestrator_route, with kind stop'
```

**含义**：落到某工单 Thread 上的人消息由该工单的 Executor 决定，Main Session 只能 stop。

**为什么**：防止 Main Session 与 Executor 争夺同一消息的所有权。

#### ③ `notReady`：不能把进展伪装成就绪

```
'Ticket is not ready for delivery. Keep progress internal and wait for a verified ready report;
do not relabel progress as an answer or send it through another channel.'
```

**含义**：progress 不是 ready，不能改标签冒充。

**为什么**：这直接防止「为了让用户看到动静，把半成品当结果发出去」。

### 2.4 Reason：21 个理由码

```ts
export const REASONS = {
  said: '{text}',                                    // 自由文本（人或模型写的）
  timeout: 'Assessment timed out',
  policyChanged: 'Policy changed during assessment',
  noAdmissible: 'No admissible trigger',
  startedTicket: 'Already started ticket {ticket}',
  acceptedBefore: 'Trigger {trigger} was accepted before',
  routed: 'Routed to ticket {ticket}',
  explicitRouted: 'Explicit request from an allowed sender routed by the orchestrator',
  humanStop: 'Human asked to stop',
  legacyImport: 'Imported from the pre-domain-model task record',
  forwarded: 'Forwarded to the worker of the Ticket already on this Thread',
  senderNotMember: 'The sender is not on the Source\'s list',
  retried: 'Retried by a person',
  hostRestarted: 'dsh-superagent restarted',
  stopUnknown: 'Stop target is unknown or already ended',
  stopNotExplicit: 'A stop needs an explicit request from a sender on the list',
  directionUnsettled: 'Implementation intent or target direction is not established, or a product/design decision is still required',
  noRuleMatched: 'No enabled admission rule matched',
  ignoredFromCard: 'Ignored from its card, without a rule assessment',
  observed: 'Observe mode: would accept ({text})',
} as const
```

出处：`proto:src/core/reasons.ts#L5-L26`。

### 2.5 理由的三类用途

| 用途 | 典型码 |
|---|---|
| **决策理由**（为什么 accept/ignore/stop） | `directionUnsettled` / `noRuleMatched` / `observed` / `startedTicket` |
| **过滤原因**（Source 为什么丢这条） | `senderNotMember` / `noAdmissible` |
| **结束/恢复原因**（工单为什么结束/重启） | `humanStop` / `hostRestarted` / `retried` |

### 2.6 理由可带 triggerId（批次内定位）

```ts
export interface Reason {
  code: ReasonCode | (string & {});   // ← 注意：允许任意字符串
  values?: Record<string, string>;
  triggerId?: string;
}
```

出处：`proto:src/core/reasons.ts#L28-L29`。

**两个设计要点**：

1. **`code` 允许任意字符串**：Policy gate 与 Source scope 可以发自己的字面码（如 `not_a_member`），不限于 `REASONS` 里的 21 个。
2. **`triggerId` 可选**：一个批次可能含多个 Trigger，理由需要指向具体那一条。

### 2.7 理由的渲染

```ts
export function reasonText(reasons): string {
  return [reasons ?? []].flat().map(reason => {
    const template = REASONS[reason.code] ?? reason.code    // 未知码直接用原码
    const text = template.replace(/\{(\w+)\}/g, (m, name) => reason.values?.[name] ?? m)
    return reason.triggerId ? `${reason.triggerId}: ${text}` : text
  }).join('; ')
}
```

出处：`proto:src/core/reasons.ts#L32-L38`。

**特性**：

| 特性 | 说明 |
|---|---|
| 支持单条或数组 | `[reasons ?? []].flat()` |
| 未知码回退原样 | 不抛错，显示原始码 |
| 插值容错 | 缺 value 时保留 `{name}` |
| 批内定位 | 带 triggerId 前缀 |
| 多条用 `; ` 连接 | 可读 |

## 3. 为什么这样设计

### 3.1 为什么错误要分类而非统一

`missing`（404）与 `refused`（400）的**调用方行为完全不同**：

- `missing`：记录不存在，界面应返回列表
- `refused`：操作被拒，界面应显示原因并让人改

如果统一成 500 或一个通用错误，界面无法分辨该「返回」还是该「提示」。

### 3.2 为什么错误文案内嵌而非外置 i18n

原型把英文模板放在 `USER_ERRORS` 里，面板用 `t('userError.<code>', values)` 本地化。

**分工**：

- 英文模板：给 Agent 看（工具返回给模型）
- 面板本地化：给人看

**为什么内嵌英文**：模型需要稳定的英文错误语义，不能依赖面板语言设置。

### 3.3 为什么列这么多「不能做什么」

领域规则用正向表述容易漏（「可以 stop」没说清「谁能 stop 什么状态」）。负面清单更严密：

- 每条都是「曾经出错的具体情况」
- 可以直接作为测试用例
- 新增功能时容易发现「缺哪条限制」

### 3.4 为什么 Reason 允许自定义码

不同 Source 有各自的原因（如 GitHub 的「不是通知」、Feishu 的「不在监听群」）。如果强制用固定 21 个码，要么不断膨胀，要么丢失信息。

允许自定义后：核心码保持稳定，Source 可扩展自己的码。

### 3.5 为什么 `observed` 要带原文

```ts
observed: 'Observe mode: would accept ({text})'
```

`{text}` 是 assessment 的理由原文。这样观察模式下，人能看到「如果开了 auto，它凭什么会接」。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 调用方可决策 | 二分分类直接映射 HTTP 状态 |
| 无误导 | 每条错误说清「为什么不能」 |
| 可本地化 | 码 → 面板翻译 |
| 模型友好 | 稳定英文语义 |
| 可审计 | 每条决策都有理由码 |
| 可扩展 | Reason 允许自定义码 |
| 测试友好 | 46 条负面规则即 46 个测试用例 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `UserError` + 46 码 | 有 `api-error-codes.md` 文档 | **新增** superagent 专属码表，与现有并存 |
| 二分分类 | 有 axios 错误拦截 | **新增** `missing`/`refused` 语义 |
| Reason 21 码 | 无 | **新增** |
| `reasonText` 渲染 | 无 | **新增** |
| 面板本地化 | 有 i18n | **复用**，加 `userError.<code>` 键 |

**Yuna 已有参考**：项目已有 `docs/api-error-codes.md` 与 `docs/api-versioning.md`，说明已有错误码治理习惯。新的 superagent 码表应遵循同一格式，避免两套风格。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 错误分类 | 二分（missing/refused） | 细粒度多类 | 只需区分调用方行为 |
| 错误文案 | 内嵌英文模板 | 外置 i18n | 模型需稳定语义 |
| 规则表达 | 负面清单 | 正面清单 | 更严密、易测 |
| Reason 码 | 固定 + 允许自定义 | 完全固定 | Source 各有原因 |
| 未知码处理 | 回退原样 | 抛错 | 容错优先 |
