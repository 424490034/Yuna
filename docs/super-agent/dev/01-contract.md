# 阶段 0：契约冻结（并行开发的前提）

> 本阶段不写业务实现，只产出**前后端共同依赖的契约**。
> 设计依据：[design/27-flow-ui-to-backend.md](../design/27-flow-ui-to-backend.md)、[design/36-errors-reasons.md](../design/36-errors-reasons.md)

## 1. 本阶段目标

**一句话**：产出三份可编译的类型定义，让前后端能各自独立开工。

| 产出 | 文件 | 消费方 |
|---|---|---|
| API 路由契约 | `src/shared/ide/superagent/api.ts` | 后端实现路由、前端调用 |
| 视图 DTO | `src/shared/ide/superagent/dto.ts` | 后端产出、前端渲染 |
| 错误码与理由码 | `src/shared/ide/superagent/codes.ts` | 后端抛错、前端本地化 |

**为什么放 `src/shared`**：项目已有 `src/shared/ide/` 作为主进程与渲染层共享类型的约定（如 `auxiliaryModelPolicy.ts`）。放这里天然被两侧引用，且不会被打包进任一侧的业务代码。

## 2. WP 清单

### WP-0.1 定义 API 路由契约

| 项 | 内容 |
|---|---|
| 责任 | 契约（前后端共同评审） |
| 依赖 | 无 |
| 产出 | `src/shared/ide/superagent/api.ts` |
| 验收 | ① 覆盖下表全部路由<br>② 每个路由有 request/response 类型<br>③ typecheck 通过 |

**路由清单（共 22 个）**：

```ts
export interface SuperAgentApi {
  // ===== 读取 =====
  'GET state':      { response: StateDto }
  'GET overview':   { response: OverviewDto }
  'GET sources':    { response: SourceDto[] }
  'GET threads':    { query?: PagedQuery & { filter?: ThreadFilter }; response: ThreadListDto }
  'GET threads/:key': { query?: { limit?: number; before?: string }; response: ThreadDetailDto }
  'GET decisions':  { query?: PagedQuery & { kind?: DecisionKind; window?: '24h' }; response: DecisionListDto }
  'GET tickets':    { query?: PagedQuery & { stage?: TicketStageName }; response: TicketListDto }
  'GET tickets/:id': { response: TicketDetailDto }
  'GET settings':   { response: SettingsDto }
  'GET models':     { response: ModelCatalogDto }
  'GET prompts':    { query?: { revision?: number }; response: PromptsDto }

  // ===== 工单动作 =====
  'POST tickets/:id/retry':  { response: { retried: true } }
  'POST tickets/:id/stop':   { body: { reason?: string }; response: { stopped: true } }
  'POST executor/pause':     { body: { paused: boolean }; response: { paused: boolean } }

  // ===== Trigger / Thread 动作 =====
  'POST triggers/:id/requeue':      { response: { queued: boolean } }
  'POST threads/:key/unsubscribe':  { response: { removed: boolean } }
  'POST decisions/:id/dismiss':     { response: { dismissed: true } }

  // ===== 设置 =====
  'PUT settings/:block': { body: { value: unknown; revision: number }; response: { revision: number } }
  'PUT prompts':         { body: { config: PromptConfigDto; baseRevision: number }; response: { revision: number } }

  // ===== 运维 =====
  'POST setup/check':      { response: { restarting: true } }
  'POST policy-sync/:id':  { response: { policy: unknown } }
  'POST sources/:id/labels': { response: { added: string[] } }
}
```

**参考**：`proto:src/app/api.ts#L20-L46`（原型 20 个路由，此处按 Yuna 需求补齐为 22 个）。

### WP-0.2 定义视图 DTO

| 项 | 内容 |
|---|---|
| 责任 | 契约 |
| 依赖 | WP-0.1（路由引用 DTO） |
| 产出 | `src/shared/ide/superagent/dto.ts` |
| 验收 | ① 覆盖六页全部展示字段<br>② 阶段/报告/决策枚举完整<br>③ 无 `any` |

**核心 DTO（按页归属）**：

```ts
// ===== 共用 =====
export type TicketStageName = 'person' | 'working' | 'idle' | 'ended'
export type PersonAction = 'delivery' | 'answer' | 'review' | 'blocked' | 'failed'
export type ReportState = 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped'
export type DecisionKind = 'accept' | 'ignore' | 'stop' | 'unavailable'

export interface TicketRowDto {
  id: string
  title: string
  stage: TicketStageName
  action?: PersonAction | 'queued'
  threads: Array<{ key: string; label: string }>
  undelivered: number
  updatedAt: string
  sessionId?: string
  actions: { retry?: true; stop?: true }      // 可执行动作（由后端算）
  reply?: { url: string; source: string }     // 仅 person 阶段有
  note?: { text: string; error?: true }
}

// ===== Overview 页 =====
export type ProblemKind =
  | 'setup' | 'no-source' | 'no-allowed' | 'source-error' | 'executor-paused'
  | 'runtime-error' | 'eval-overdue' | 'eval-unavailable' | 'outgoing'

export interface OverviewDto {
  problems: Array<{ kind: ProblemKind; /* 各 kind 专属字段 */ }>
  person: TicketRowDto[]
  executor: { running: number; maxWorkers: number; queued: number; idle: number }
  flow: { received: number; filtered: number; triggers: number
          judged: number; accepted: number; evaluating: number; dropped: number }
  policyVersion: string
}

// ===== Execution 页 =====
export interface TicketDetailDto extends TicketRowDto {
  origin: { triggerId: string; preview: string; actor: string }
  decision: { kind: DecisionKind; reason: string }
  mandate: { scope: string; strength: 'explicit' | 'inferred'
             basisFacts: BasisFactDto[]; policyVersion: string }
  inputs: Array<InputDto>
  subscriptions: Array<{ key: string; label: string; context: boolean }>
  assignments: Array<{ id: string; state: string; report?: { state: ReportState; at: string; text?: string } }>
}

// ===== Trigger 页 =====
export interface ThreadRowDto {
  key: string
  label: string
  tickets: Array<{ id: string; title: string; state: 'open' | 'ended' }>
  pollError?: string
  lastAt: string
}

export interface ThreadDetailDto extends ThreadRowDto {
  triggers: Array<{
    id: string; actor: string; human: boolean; preview: string; at: string
    disposition: { fanout: string[]; filtered?: { code: string }; context?: string[] }
    handback?: { reason: string }
  }>
  decisions: Array<{ id: string; kind: DecisionKind; reason: string; at: string }>
}

// ===== Eval 页 =====
export interface DecisionRowDto {
  id: string
  kind: DecisionKind
  reason: string
  rules: Array<{ id: string; name: string; matched: boolean }>
  threadKey: string
  at: string
  dismissible?: true            // 仅 unavailable
  audit?: { direction?: unknown; evidence?: string }
}

// ===== Source 页 =====
export interface SourceDto {
  id: string
  kind: string
  title: string
  enabled: boolean
  health: { state: 'ready' | 'error' | 'starting'; detail?: string }
  facts: Array<{ label: string; value: string }>
  fields: Array<{ key: string; type: string; value: unknown }>   // 驱动表单
}

// ===== Settings 页 =====
export interface SettingsDto {
  revision: number
  groups: Array<{ group: SettingsGroup; fields: SettingsFieldDto[]; history: Array<{ revision: number; at: string; changes: string[] }> }>
}
```

**参考**：`proto:src/app/views/*.ts`（各视图的 ReturnType）。

### WP-0.3 定义错误码与理由码

| 项 | 内容 |
|---|---|
| 责任 | 契约 |
| 依赖 | 无 |
| 产出 | `src/shared/ide/superagent/codes.ts` |
| 验收 | ① 46 个拒绝码全量<br>② 21 个理由码全量<br>③ 分类（missing/refused）正确 |

```ts
export const SA_USER_ERRORS = {
  unknownTicket: ['missing', 'Unknown ticket'],
  ticketEnded: ['refused', 'Ticket has ended'],
  notRetryable: ['refused', 'Only an open ticket can be retried ...'],
  // ... 共 46 条（照录 design/36 的分组）
} as const satisfies Record<string, readonly ['missing' | 'refused', string]>

export type SaUserErrorCode = keyof typeof SA_USER_ERRORS

export const SA_REASONS = {
  timeout: 'Assessment timed out',
  policyChanged: 'Policy changed during assessment',
  directionUnsettled: '...',
  noRuleMatched: '...',
  observed: 'Observe mode: would accept ({text})',
  // ... 共 21 条
} as const
```

**依据**：`proto:src/core/errors.ts`（46 条）、`proto:src/core/reasons.ts`（21 条）全文照录，逐条见 [design/36](../design/36-errors-reasons.md)。

### WP-0.4 定义共用枚举与常量

| 项 | 内容 |
|---|---|
| 责任 | 契约 |
| 依赖 | 无 |
| 产出 | `src/shared/ide/superagent/constants.ts` |
| 验收 | ① 与后端口径一致<br>② 前端可直接用于筛选/渲染 |

```ts
export const TICKET_FILTERS = ['open', 'person', 'working', 'idle', 'ended'] as const
export const THREAD_FILTERS = ['subscribed', 'evaluating', 'recent', 'all'] as const
export const DECISION_KINDS = ['accept', 'ignore', 'stop', 'unavailable'] as const
export const SETTINGS_GROUPS = ['source', 'eval', 'execution', 'prompts', 'deployment'] as const

/** 阶段 → 面板标签（与 design/05 阶段表一致） */
export const STAGE_LABELS = {
  'person/delivery': 'Input undelivered',
  'person/answer': 'Awaiting answer',
  'person/review': 'Awaiting review',
  'person/blocked': 'Blocked',
  'person/failed': 'Failed',
  'working/queued': 'Queued',
  'working': 'Working',
  'idle': 'Waiting for a Trigger',
  'ended': 'Ended',
} as const
```

### WP-0.5 契约评审与冻结

| 项 | 内容 |
|---|---|
| 责任 | 前后端共同 |
| 依赖 | WP-0.1 ~ 0.4 |
| 产出 | 评审记录（本文档追加「变更日志」段） |
| 验收 | ① 前端确认「够渲染六页」<br>② 后端确认「能产出全部字段」<br>③ 双方签字冻结 |

**评审检查表**：

- [ ] 六页每个区块的数据，都能在 DTO 中找到来源字段
- [ ] 每个前端动作按钮，都能找到对应路由
- [ ] 每个后端的拒绝场景，都有对应错误码
- [ ] 没有「到时再说」的字段

## 3. 冻结后的并行开工信号

契约冻结（M0 达成）后，三条泳道可同时开始：

```
泳道 A：只读契约，不产出
泳道 B：阶段 1 开工（Trigger 抽象）
泳道 C：外壳开工（窗口/Dock/路由/主题）
```

## 4. 契约变更流程（冻结后唯一入口）

冻结不是永不改，而是**变更必须走流程**：

| 步骤 | 动作 |
|---|---|
| 1 | 提出方写「变更说明」：新增/修改哪个字段、为何必要、影响哪些已有代码 |
| 2 | 另一侧确认「能否配合」 |
| 3 | 修改 `src/shared/ide/superagent/*.ts` |
| 4 | 两侧同步：typecheck 会**立即**报出所有受影响位置 |
| 5 | 在本文档「变更日志」追加记录 |

**为什么 typecheck 能兜底**：契约是单一类型定义，改动后所有引用点编译报错，不会遗漏。

## 5. 阶段 0 完成标准（DoD）

- [ ] 四个契约文件产出完毕
- [ ] `pnpm run typecheck` 零错误
- [ ] 前后端双方评审签字
- [ ] 本文档追加「契约变更日志」空表头

**变更日志模板**：

| 日期 | 变更 | 提出方 | 影响范围 |
|---|---|---|---|
| — | （冻结时为空） | — | — |
