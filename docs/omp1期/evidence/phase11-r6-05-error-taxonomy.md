# 第十一轮 R6-05：统一错误分类（kind）、重试/退避/中止矩阵

> 性质：**只读探索，仅写本文件**。未运行 pnpm / jest / tsc / 构建，未改上游，未改下游业务代码。
> 上游：`D:\code\oh-my-pi`，锁定 `v19.4.0`；仓库 HEAD 为 `2c974c4c29`（`v19.4.1-636`），仅用于比对，不使用 19.4.1 结论。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`，源码基准 `git show HEAD:`（工作区有其它会话改动，本文一律按 `HEAD:` 取行号）。
> 必读：`phase11-r3-01-tests-agent-core.md`、`phase11-r3-04-tests-provider-infra.md`、`phase11-r4-03-net-new-tests.md`、`phase11-r5-08-agent-loop.md`；下游 `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts`。
> 约定：`文件:行号` 均指对应版本真实行；未确认项集中在 §8，不在正文臆测。

---

## 1. 结论摘要

- 上游 19.4.0 的错误治理是「**位标志（Flag）+ 细分原因（RateLimitReason）+ 特殊拒绝谓词（signed/overflow/payload）+ 跨层耗尽标记（RetriesExhausted）+ 认证门**」五件套；下游 `llmErrorClassifyCore` 只实现了其中「细分原因 + 传输重试决策」的一部分，且缺少 19.4.0 新增分支（`phase11-r5-08-agent-loop.md` §7.3 已列）。
- 本文提出下游可落地的**规范 kind 字符串联合（19 个）**，把「HTTP status / provider code / 消息特征」一次映射到「kind → 是否同模型重试 → 退避参数 → 计数归属 → 用户文案键 → 测试名」；核心原则是**分类只发生一次，四层重试共用同一份 kind，不各自正则**。
- 设计 28 行判定矩阵，覆盖 429 日/周配额、402、401/403、400 签名内容拒绝、413/overflow、5xx、网络/流中断、RetriesExhausted、abort/cancel、工具未解析等全部要求项。
- 四层（传输 L1 / oneshot L2 / turn 自动重试 L3 / 模型回退 L4）共识别 **9 个冲突点**；最高风险是「传输层 8 次 × turn 层 3 次」重复重放，必须用 `retries_exhausted` 标记切断同模型再重试、但保留 fallback 通道。
- 下游现状中**已经存在的关键缺口**（有源码证据）：
  - 签名内容拒绝全仓零命中；`providerRefusalCore` 会把夹带 `quota exceeded` 的签名拒绝判成余额不足（`providerRefusalCore.ts:168-205`）。
  - `fetchWithTransportRetry` 在最后一次可重试响应时直接 `return response`，`transport_retry_exhausted` 只在理论不可达出口抛出（`nativeLanguageModel.ts:245`、`:270`），因此跨层「已耗尽」信号是**假标记**。
  - `decideTransportRetry` 把所有 5xx 先归到传输分支，导致 503/529 容量类拿到 400×2^n 退避，而不是容量类 45–75s（`llmErrorClassifyCore.ts:397-405`）。
  - oneshot 层对任意 429 都重试（`oneshotRetryCore.ts:101-116`），会把日/周配额与计费墙也重试一次。
- 本文只给设计与接线建议，不落地代码；所有「现有行号」来自静态读取。

---

## 2. 上游/下游分类对照

### 2.1 上游 19.4.0 分类骨架

| 维度 | 上游位置 | 语义 |
|---|---|---|
| 位标志 | `packages/ai/src/error/flags.ts:22-65` | `Transient/Timeout/UsageLimit/ContextOverflow/PayloadRejected/ContentBlocked/AuthFailed/Abort/RetriesExhausted/...` 组成错误 id |
| 可重试位 | `flags.ts:92-98`、`flags.ts:554-561` | `RETRIABLE_KINDS`；`retriable()` 对 `ContentBlocked/PayloadRejected/RetriesExhausted` 直接 false，`MalformedFunctionCall` 直接 true |
| 传输瞬时词表 | `flags.ts:243-244` | 含 `429/500/502/503/504`、`EAI_AGAIN/ECONNREFUSED/UND_ERR_*/HTTP2*`、`other side closed` 等 |
| 认证门 | `flags.ts:245-246`、`auth-classify.ts:104-121` | 401/403/unauthorized 归 `AuthFailed`；客户端级关闭/免费层门直接禁止轮换 |
| 签名内容拒绝 | `flags.ts:273-301` | 仅 `anthropic-messages` + 400 + `compaction_content_mismatch`/`immutable latest thinking`；不重试/不轮换/不 fallback/不压缩 |
| 上下文/载荷 | `flags.ts:1288-1308` | `isContextOverflow`（含 usage 证据、429/402 veto）；`isPayloadRejection`（413 字节/媒体） |
| 细分原因 | `packages/ai/src/error/rate-limit.ts:8-15` | `QUOTA_EXHAUSTED`、`INSUFFICIENT_G1_CREDITS_BALANCE`、`RATE_LIMIT_EXCEEDED`、`CONCURRENT_LIMIT`、`MODEL_CAPACITY_EXHAUSTED`、`SERVER_ERROR`、`UNKNOWN` |
| 退避常量 | `rate-limit.ts:17-22` | 配额 30min / 限流 30s / 并发 5s / 容量 45s+0–30s 抖动 / 服务端 20s |
| 日/周配额 | `rate-limit.ts:65-70` | `tokens|requests per day`、`reached today's ... limit` → `QUOTA_EXHAUSTED` |
| 402 计费墙 | `rate-limit.ts:445-467`、`:498-515` | 402 默认 billing（含 `positive credit balance is required`），订阅类 402 排除 |
| 模型级限流 | `rate-limit.ts:636-645` | `limit for this model` 只封模型不封账号 |
| 跨层耗尽 | `turn-recovery.ts:2927-2933`、`:3361-3379` | `RetriesExhausted` 禁止同模型重放，fallback 仍可走；终态保留 provider 原文 |
| 会话级可重试 | `turn-recovery.ts:1752-1781`、`:2700-2725` | 签名拒绝/overflow 先否决；`RetriesExhausted` 返回 true 仅为了走 fallback |
| 传输可重试 | `packages/ai/src/error/retryable.ts:22-75` | 429/5xx 瞬时；账号级 usage limit 不在此层重试 |
| oneshot 层 | `packages/ai/src/oneshot-retry.ts:93-122` | 3 次、500ms 起、8s 封顶、30s 上限；溢出/载荷/内容禁止 |
| 中止 | `packages/ai/src/error/abort.ts:12-22` | `AbortError` 结构化携带 `Flag.Abort` |

### 2.2 下游现状（`git show HEAD:`）

| 能力 | 下游位置 | 现状 |
|---|---|---|
| 细分原因 | `llmErrorClassifyCore.ts:16-26` | 移植了 `RateLimitReason`，缺 `INSUFFICIENT_G1_CREDITS_BALANCE` |
| 限流解析 | `llmErrorClassifyCore.ts:118-199` | 有中文额度/并发/容量/账户/订阅/TPM，缺日/周配额与 `isModelScopedLimitText` |
| 退避 | `llmErrorClassifyCore.ts:201-217` | 30min/30s/5s/45–75s/20s，与上游一致 |
| 额度上限判定 | `llmErrorClassifyCore.ts:243-310` | 有 402/429 二值与 billing/window；402 模式缺 `positive credit balance required` |
| 传输决策 | `llmErrorClassifyCore.ts:354-422` | abort > zero-allowance > usage > auth > x-should-retry > transport/5xx > 429 细分；**无 signed、无 413/overflow、无 RetriesExhausted** |
| 传输重试 | `llmTransportCore.ts:109-145` | 用 `decideTransportRetry`；最后一次直接 `throw e`，不标记耗尽 |
| 原生模型重试 | `nativeLanguageModel.ts:199-277` | 429/408/5xx/401/403 重试；最后一次可重试响应 `return response`；假 `transport_retry_exhausted` 在 `:270` |
| 模型错误构造 | `nativeLanguageModel.ts:282-317` | `retryable = isRetryableHttpStatus(status)`，不含凭证墙/耗尽/签名信息 |
| 流错误分类 | `streamErrorHandler.ts:286-300`、`:633-655`、`:678-697` | 额度/认证/429/4xx/5xx；`flags` 交给 `streamErrorFlags` |
| 流错误标志 | `streamErrorFlags.ts:15-43`、`:105-166` | usageLimit/auth/rate/validation/accountPolicy/contentBlocked/tls/malformed/empty/stale；**无 signed/exhausted/overflow** |
| provider 拒绝分类 | `providerRefusalCore.ts:23-44`、`:168-210` | rate_limit/content_refusal/auth_failure/insufficient_balance/unknown；**无 signed/policy/overflow** |
| 同模型重试门 | `autoRetryGateCore.ts:29-62` | 中止/可见产出/额度/provider 分类否决；**无 retriesExhausted 入参** |
| 回退链 | `fallbackChainCore.ts:140-155`、`:173-175` | `retryable || usageLimit` 触发；**无 signed/abort 排除、无 exhausted 特判** |
| 溢出判定 | `runtimes/dsh/dshSessionMaintenance.ts:53-84` | 文本证据 + 负向排除（rate/quota/day），但**不按状态码 429/402 veto** |
| 工具未解析 | `ideToolCallLoopGuard.ts:11-41`、`:141-176` | 仅重复指纹；无 `kind/unresolved_tool_call` |

---

## 3. 规范 kind 枚举

### 3.1 字符串联合（禁止 any）

```ts
/** LLM 失败的规范处置类别（下游单一事实源） */
export type LlmErrorKind =
  | 'quota_billing'
  | 'quota_window'
  | 'rate_limit'
  | 'concurrency_limit'
  | 'capacity_exhausted'
  | 'server_error'
  | 'auth_failed'
  | 'policy_denied'
  | 'signed_content_rejected'
  | 'context_overflow'
  | 'payload_rejected'
  | 'transport_transient'
  | 'retries_exhausted'
  | 'aborted'
  | 'tool_unresolved'
  | 'malformed_function_call'
  | 'content_blocked'
  | 'empty_response'
  | 'unknown';

/** 同模型重试范围 */
export type LlmRetryScope = 'none' | 'same_model' | 'fallback_only';

/** 计数归属：none=不计数；turn=计入同模型轮次预算；usage=计入额度/账单；loop=计入工具循环守卫 */
export type LlmErrorCount = 'none' | 'turn' | 'usage' | 'loop';

/** 用户文案键（国际化键名，禁止直接回显 provider 原文作为主文案） */
export type LlmErrorCopyKey =
  | 'llm.error.quota_billing'
  | 'llm.error.quota_window.daily'
  | 'llm.error.quota_window.weekly'
  | 'llm.error.quota_window.monthly'
  | 'llm.error.rate_limit'
  | 'llm.error.concurrency_limit'
  | 'llm.error.capacity'
  | 'llm.error.server_error'
  | 'llm.error.auth'
  | 'llm.error.policy'
  | 'llm.error.signed_content'
  | 'llm.error.context_overflow'
  | 'llm.error.payload_rejected'
  | 'llm.error.transport'
  | 'llm.error.retries_exhausted'
  | 'llm.error.aborted'
  | 'llm.error.aborted_timeout'
  | 'llm.error.tool_unresolved'
  | 'llm.error.malformed_function_call'
  | 'llm.error.content_blocked'
  | 'llm.error.empty_response'
  | 'llm.error.unknown';
```

### 3.2 入参/出参接口（无 any）

```ts
/** 中止来源（仅 aborted kind 使用） */
export type LlmAbortReason = 'user' | 'cancel' | 'timeout' | 'shutdown' | 'budget';

/** 分类输入：优先结构化字段，文本只作证据 */
export interface LlmErrorInput {
  /** HTTP 状态码（缺失时依赖 code/文案） */
  readonly status?: number;
  /** provider 错误码（如 insufficient_quota、context_length_exceeded） */
  readonly code?: string;
  /** 原始错误文案（含 JSON body 时全文参与） */
  readonly message?: string;
  /** 请求 API（如 anthropic-messages / openai-responses），signed 判定必需 */
  readonly api?: string;
  /** provider id（用于模型级/账户级限流判定） */
  readonly provider?: string;
  /** 外层 signal 是否已中止 */
  readonly signalAborted?: boolean;
  /** 中止来源；未给时按 AbortError/TimeoutError 推断 */
  readonly abortReason?: LlmAbortReason;
  /** 传输层是否已花光自身重试预算（由 L1 显式置位） */
  readonly retriesExhausted?: boolean;
  /** 响应头（x-should-retry / retry-after / x-ratelimit-limit-*） */
  readonly headers?: Readonly<Record<string, string>>;
  /** 工具名（tool_unresolved 判定） */
  readonly toolName?: string;
  /** 工具是否已解析（false/undefined 表示未解析） */
  readonly toolResolved?: boolean;
  /** 已观测 usage（overflow 证据） */
  readonly usageContextTokens?: number;
  /** 模型上下文窗口（overflow 证据） */
  readonly contextWindow?: number;
}

/** 退避策略（纯数据，调用方按 attempt 计算实际等待） */
export interface LlmBackoffPolicy {
  /** 基数毫秒 */
  readonly baseMs: number;
  /** 每次失败的增长倍数 */
  readonly factor: number;
  /** 单次等待封顶毫秒 */
  readonly capMs: number;
  /** 抖动比例 0..1（在该比例内叠加随机） */
  readonly jitterRatio: number;
  /** provider Retry-After 的最大采纳值（超过则忽略并快速失败/提示） */
  readonly retryAfterMaxMs?: number;
  /** false = 只计算 reset 提示，不真正 sleep（额度墙快速失败） */
  readonly waitBeforeFail: boolean;
}

/** 分类结论（四层共享） */
export interface LlmErrorDecision {
  readonly kind: LlmErrorKind;
  readonly retryScope: LlmRetryScope;
  readonly allowSameModelRetry: boolean;
  readonly allowFallback: boolean;
  readonly allowCompaction: boolean;
  readonly allowCredentialRotation: boolean;
  readonly count: LlmErrorCount;
  readonly backoff: LlmBackoffPolicy | null;
  readonly copyKey: LlmErrorCopyKey;
  /** 额度上限类型（仅 quota_* 出现） */
  readonly usageLimitKind?: 'billing' | 'window';
  /** 429 细分原因（仅限流/容量出现） */
  readonly rateLimitReason?: import('./llmErrorClassifyCore').RateLimitReason;
  /** 观测用 HTTP 状态码 */
  readonly httpStatus?: number;
}
```

### 3.3 判定优先级（单一函数内固定顺序）

1. `signalAborted` / `AbortError` / `TimeoutError` / watchdog 原因 → `aborted`（用户取消优先一切）。
2. Anthropic 400 且 `compaction_content_mismatch` 或 `immutable latest thinking` → `signed_content_rejected`（**必须先于额度/overflow**，见 §5 C5）。
3. 429/402 额度墙（billing 优先）→ `quota_billing` / `quota_window`。
4. 401、401 文案、非法 Key → `auth_failed`；403 账户政策/客户端门/免费层门 → `policy_denied`。
5. 400/413 上下文溢出证据 → `context_overflow`；413 无 token 证据 → `payload_rejected`；429/402 一律不判 overflow（见 §5 C6）。
6. `retriesExhausted=true` → `retries_exhausted`（必须在 transport/5xx 之前，避免再次同模型重试）。
7. 429 细分：并发 → `concurrency_limit`；每分钟/TPM/RPM → `rate_limit`；容量/503/529 → `capacity_exhausted`。
8. 5xx 非容量 → `server_error`；网络/流中断/超时/408/409 → `transport_transient`。
9. malformed function call → `malformed_function_call`；内容安全 → `content_blocked`；空响应/finish error → `empty_response`。
10. 工具未解析 → `tool_unresolved`。
11. 其余 → `unknown`（有限同模型重试 1 次，保守兜底）。

> 说明：第 2 步与第 3/5 步的顺序是硬约束。上游测试 `packages/ai/test/error-aierr.test.ts:158-173` 明确覆盖“签名拒绝夹带 `quota exceeded` 仍为 signed”；R3-01 §7 风险 5 也标注了下游会被额度/压缩分支抢走。

### 3.4 纯函数签名

```ts
/** 一次分类出完整处置结论 */
export function classifyLlmError(input: LlmErrorInput): LlmErrorDecision;

/** 只取 kind（供只关心分类的调用方） */
export function classifyLlmErrorKind(input: LlmErrorInput): LlmErrorKind;

/** kind 是否允许同模型重试 */
export function isSameModelRetryable(kind: LlmErrorKind): boolean;

/** kind 是否允许进入模型回退链 */
export function isFallbackEligible(kind: LlmErrorKind): boolean;

/** kind 是否计入额度/账单统计 */
export function countsUsageLimit(kind: LlmErrorKind): boolean;

/** 按退避策略与已失败次数计算等待毫秒（random 注入便于测试） */
export function computeTaxonomyBackoffMs(
  backoff: LlmBackoffPolicy,
  attempt: number,
  random?: () => number,
): number;

/** Anthropic 签名内容拒绝（api 必须精确匹配） */
export function isSignedContentRejection(input: {
  readonly api?: string;
  readonly status?: number;
  readonly message?: string;
}): boolean;

/** 日/周配额文案 */
export function isDailyQuotaCapText(message: string): boolean;
export function isWeeklyQuotaCapText(message: string): boolean;

/** 模型级限流（limit for this model） */
export function isModelScopedLimitText(message: string): boolean;
```

---

## 4. 重试/退避/计数矩阵

> 列含义：`同模型`=L3 turn 层是否允许同模型重放；`fallback`=L4 是否允许换模型；`退避`=建议参数（实际受 L1 15s 上限收敛，`llmErrorClassifyCore.ts:329`）；`计数`=该错误计入哪本账；`测试名`=落地下游 Jest 的用例名。

| # | 条件（status / code / 文案） | kind | 同模型 | fallback | 退避 | 计数 | 文案键 | 测试名 |
|---|---|---|---|---|---|---|---|---|
| 1 | 429 + `tokens per day` / `reached today's ... limit` | `quota_window` | 否 | 是 | 30min 基线，不 sleep，仅 reset 提示 | usage | `llm.error.quota_window.daily` | `daily quota wording classifies as quota_window` |
| 2 | 429 + `weekly usage quota has been exhausted` | `quota_window` | 否 | 是 | 30min 基线，不 sleep | usage | `llm.error.quota_window.weekly` | `weekly usage quota classifies as quota_window` |
| 3 | 429 + `usage_limit_reached` / `quota will reset` / 月度账户上限 | `quota_window` | 否 | 是 | 30min 基线，不 sleep | usage | `llm.error.quota_window.monthly` | `account and monthly quota classify as quota_window` |
| 4 | 429 + `x-ratelimit-limit-*: 0`（零额度头） | `quota_window` | 否 | 是 | 0（套餐墙） | usage | `llm.error.quota_window.monthly` | `zero allowance 429 fast-fails without retry` |
| 5 | 402 + opaque / `Payment Required` / `insufficient balance` / `positive credit balance required` | `quota_billing` | 否 | 是 | 0（充值才解） | usage | `llm.error.quota_billing` | `opaque 402 classifies as quota_billing` |
| 6 | 402 + `subscription is required`（非计费） | `policy_denied` | 否 | 否 | 0 | none | `llm.error.policy` | `subscription-required 402 is policy_denied` |
| 7 | 429 + `per minute` / `rate limit` / TPM / RPM | `rate_limit` | 是 | 否 | 30s，受 15s 上限收敛 | turn | `llm.error.rate_limit` | `per-minute throttle retries with capped backoff` |
| 8 | 429/403 + `too many concurrent` / `limit for this model` 之外的并发上限 | `concurrency_limit` | 是 | 否 | 5s | turn | `llm.error.concurrency_limit` | `concurrency cap retries after 5s` |
| 9 | 503 / 529 / `overloaded` / `capacity` / `high demand` | `capacity_exhausted` | 是 | 是 | 45s + 0–30s 抖动 | turn | `llm.error.capacity` | `capacity wording backs off 45-75s` |
| 10 | 500/502/504 且无容量文案 | `server_error` | 是 | 是 | 20s | turn | `llm.error.server_error` | `plain 5xx retries with server backoff` |
| 11 | 401 / `invalid api key` / `authentication` | `auth_failed` | 否 | 否 | 0 | none | `llm.error.auth` | `401 fast-fails and blocks same-model retry` |
| 12 | 403 + `oauth_not_allowed_for_organization` / `requires an active Google AI ... subscription` / `free tier can only be used from within OpenCode` / `has turned off ... access for this sign-in` | `policy_denied` | 否 | 否 | 0 | none | `llm.error.policy` | `403 client gate does not rotate or retry` |
| 13 | anthropic + 400 + `compaction_content_mismatch`（即使夹带 `quota exceeded` / `prompt is too long`） | `signed_content_rejected` | 否 | 否 | 0 | none | `llm.error.signed_content` | `signed content rejection blocks retry, fallback and compaction` |
| 14 | anthropic + 400 + `latest assistant message cannot be modified`（thinking/redacted_thinking） | `signed_content_rejected` | 否 | 否 | 0 | none | `llm.error.signed_content` | `immutable latest thinking is signed_content_rejected` |
| 15 | 400/413 + `context_length_exceeded` / `maximum context length` / `prompt is too long` / usage > window | `context_overflow` | 否 | 否 | 0（交压缩） | none | `llm.error.context_overflow` | `token evidence classifies as context_overflow` |
| 16 | 413 + 无 token 证据（`content too large` / 图片数量或尺寸超限） | `payload_rejected` | 否 | 否 | 0 | none | `llm.error.payload_rejected` | `opaque 413 classifies as payload_rejected` |
| 17 | `ECONNRESET` / `ECONNREFUSED` / `EAI_AGAIN` / `UND_ERR_*` / `fetch failed` / `socket hang up` | `transport_transient` | 是 | 是 | 400ms×2^n，cap 8s，0–250ms 抖动 | turn | `llm.error.transport` | `transient network drop retries with exponential backoff` |
| 18 | 408 / 409 / 连接或响应头超时 | `transport_transient` | 是 | 是 | 同 #17，优先采纳 Retry-After | turn | `llm.error.transport` | `timeout status retries within transport budget` |
| 19 | 流中途截断 / `incomplete-stream` / `stream stall` / `unexpected EOF` | `transport_transient` | 是（无可见产出时） | 是 | 同 #17 | turn | `llm.error.transport` | `stream truncation is transient only before visible output` |
| 20 | 传输层已耗尽最后可重试尝试（L1 标记） | `retries_exhausted` | 否 | 是 | 0 | none | `llm.error.retries_exhausted` | `exhausted transport marker blocks same-model replay but permits fallback` |
| 21 | 用户取消（AbortError / signal.aborted，reason=user/cancel） | `aborted` | 否 | 否 | 0 | none | `llm.error.aborted` | `user abort is never retried` |
| 22 | deadline / idle / hard / first-chunk / tool watchdog 中止 | `aborted` | 否 | 否 | 0 | none | `llm.error.aborted_timeout` | `deadline abort is terminal and not counted` |
| 23 | 未解析工具（`Tool X not found` / `NoSuchToolError` / toolResolved=false） | `tool_unresolved` | 否 | 否 | 0 | loop | `llm.error.tool_unresolved` | `unresolved tool calls are counted by loop guard, not retried` |
| 24 | `malformed_function_call` / `unexpected tool call` | `malformed_function_call` | 是 | 是 | 500ms×2^n，cap 8s | turn | `llm.error.malformed_function_call` | `malformed function call is replayable` |
| 25 | `content_filter` / `moderation` / 安全策略拒绝 | `content_blocked` | 否 | 否 | 0 | none | `llm.error.content_blocked` | `content policy refusal is terminal` |
| 26 | `thought-only response without final output` / provider error finish_reason | `empty_response` | 是 | 是 | 500ms×2^n，cap 8s | turn | `llm.error.empty_response` | `empty completion retries within budget` |
| 27 | 429 + 中文日/月额度（`使用上限`、`限额将重置`、`余额不足`） | `quota_window` | 否 | 是 | 30min 基线，不 sleep | usage | `llm.error.quota_window.monthly` | `CN daily quota wording classifies as quota_window` |
| 28 | 其余无法归类（含 TLS 证书失败） | `unknown` | 是（最多 1 次） | 是 | 500ms，cap 8s | turn | `llm.error.unknown` | `unknown failure retries at most once` |

> 说明：`quota_*` 的「30min」只用于生成 reset 提示与观测，`waitBeforeFail=false`，调用方不得真的 sleep 30 分钟；这与上游 `rate-limit.ts:17` 常量 + `turn-recovery.ts:3371-3374` 快速失败语义一致。
> 计数口径：`turn` 表示计入 L3 的同模型 attempt；`usage` 表示计入额度健康/回退触发判断（不消耗同模型重试次数）；`loop` 表示交给工具循环守卫；`none` 表示任何账本都不增加，专门防止 L1 已计数的错误在 L3 再计一次。

---

## 5. 四轨冲突与优先级

> 本文把「四轨」落到四个真实重试层：**L1 传输层 / L2 oneshot 层 / L3 turn 自动重试层 / L4 模型回退层**。若 R6-01/04/08 对轨道编号另有定义，以合稿为准（见 §8 U1）。四层必须共用 §3 的 `classifyLlmError`，禁止各自维护正则。

### 5.1 全局处置顺序

1. **外层 abort 先短路**：任何层看到 `signal.aborted` 立即以 `aborted` 结束，不再分类/重试/回退。
2. **一次分类**：在错误首次进入 L1 出口时生成 `LlmErrorDecision`，通过 `AiRuntimeError` 或结构化字段向 L2/L3/L4 传递；下游不允许对同一错误再次正则分类。
3. **终态类穿透所有层**：`signed_content_rejected`、`context_overflow`、`payload_rejected`、`content_blocked`、`policy_denied`、`aborted` 在 L1/L2/L3/L4 均为不可重试、不可回退（overflow 可交给压缩，不是重试）。
4. **额度墙不 sleep**：`quota_billing`/`quota_window` 禁止同模型重试，允许 L4 fallback（受 `fallbackOn` 设置约束），不消耗 L3 预算。
5. **耗尽标记切断同模型**：`retries_exhausted` 在 L2/L3 一律不重试，但允许 L4 fallback；终态文案保留 provider 原文。
6. **瞬态类只在一层计数**：连接/响应头阶段的错误由 L1 计数；流已开始且无可见产出的错误由 L3 计数；同一错误不得两层都加 attempt。

### 5.2 冲突清单（9 项）

| # | 冲突 | 证据 | 处置 |
|---|---|---|---|
| C1 | **L1 传输重试 × L3 turn 重试叠加放大**：L1 最多 8 次（`llmTransportCore.ts:17-24`），L3 最多 3 次（`autoRetryGateCore.ts:20`），最坏 8×3×3(fallback) | `llmTransportCore.ts:109-145`；`autoRetryGateCore.ts:29-62`；`phase11-r5-08-agent-loop.md` §7.4 | L1 最后一次可重试失败必须标记 `retries_exhausted`；L3 见标记后 `allowSameModelRetry=false`，只允许 fallback |
| C2 | **L2 oneshot 对任意 429 重试**，会把日/周配额、402 计费墙重试一次 | `oneshotRetryCore.ts:101-116` | L2 改用 `classifyLlmError`：仅 `rate_limit/concurrency_limit/capacity_exhausted/server_error/transport_transient` 可重试；额度/signed/overflow 直接抛 |
| C3 | **L3 turn 与 L4 fallback 计数混用**：目前 `shouldTriggerFallback` 只看 `retryable||usageLimit`，不看是否耗尽同模型预算 | `fallbackChainCore.ts:140-155`；`ideChatService.ts:27850-27868` | fallback attempt 使用独立计数器；`retries_exhausted` 直接进入 fallback；`signed/abort/policy/content` 不得进入 fallback |
| C4 | **429 并发上限与额度墙混淆**：402 并发词是计费墙，非 402 并发词是瞬时节流 | 上游 `rate-limit.ts:501-503`、`:652-654`；下游 `llmErrorClassifyCore.ts:243-267` | 429（非 402）并发 → `concurrency_limit`（不计数、可 5s 重试）；402 并发 → `quota_billing`（不重试、可 fallback） |
| C5 | **签名拒绝被额度/overflow 抢走**：签名错误常夹带 `quota exceeded` / `prompt is too long` | 上游 `flags.ts:293-301`；测试 `error-aierr.test.ts:158-173`；下游 `providerRefusalCore.ts:179-193` | `signed_content_rejected` 固定排在额度与 overflow 之前；`providerRefusalCore` 必须先调 `isSignedContentRejection` |
| C6 | **413/overflow 仲裁与 429/402 veto**：413 默认 payload，只有 token 证据才是 overflow；429/402 不得判 overflow | 上游 `flags.ts:706-819`、`:1288-1298`；下游 `dshSessionMaintenance.ts:53-84` 只做文本 | 分类顺序：429/402 → 额度；400/413 有 token 证据 → overflow；413 无证据 → payload；429/402 永不 overflow |
| C7 | **RetriesExhausted 与 fallback/终态文案**：耗尽后 `retriable=false`，但 fallback 必须仍可走；无 fallback 时不得改写 provider 原文 | 上游 `flags.ts:554-561`、`turn-recovery.ts:2927-2933`、`:3361-3379` | `retries_exhausted.allowFallback=true`；终态 copy 使用 `llm.error.retries_exhausted` 但正文保留 `errorMessage` |
| C8 | **abort / timeout / transport 三者文案重叠**：用户取消是 `AbortError`，deadline 是 `TimeoutError`，连接超时是普通 `timeout` 文案 | 上游 `abort.ts:12-22`；下游 `llmTransportCore.ts:29-35`、`:240-262` | `AbortError` + watchdog 原因 → `aborted`；连接/响应头超时 → `transport_transient`；两者不得互相重试 |
| C9 | **工具未解析不是 provider 错误**：unknown tool 不应进入 HTTP 重试，而应进入循环守卫 | 上游 `agent-loop.ts:4157`（R3-01 §4.4）；下游 `ideToolCallLoopGuard.ts:11-41` 无 unresolved | `tool_unresolved` 只计数到 loop guard；L1/L2/L3/L4 均不重试、不回退 |

### 5.3 每层职责边界

| 层 | 入口 | 只负责 | 禁止 |
|---|---|---|---|
| L1 传输 | `llmTransportCore.ts:109`、`nativeLanguageModel.ts:199` | 建连/响应头阶段的可重试错误；置位 `retries_exhausted` | 不处理 signed/overflow/工具未解析；不在流开始后重放 |
| L2 oneshot | `oneshotRetryCore.ts:67-96` | 幂等一次性请求的最多 1 次重试 | 不重试额度/signed/overflow/content/policy |
| L3 turn | `autoRetryGateCore.ts:47` | 仅在无可见产出、同模型预算内重跑整轮 | 不重试 `retries_exhausted`、额度、signed、abort |
| L4 fallback | `fallbackChainCore.ts:140` | 换模型再跑；fallback 预算独立 | 不接 signed/abort/policy/content/overflow/payload；不重复计 usage |

---

## 6. 下游接线与签名

### 6.1 文件级接线点

| 文件:行号 | 现状 | 本次改动 |
|---|---|---|
| `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts:16` | `RateLimitReason` | 保持；补 `INSUFFICIENT_G1_CREDITS_BALANCE` 或映射到 `quota_billing` |
| `.../llmErrorClassifyCore.ts:118` | `parseRateLimitReason` | 增加日/周配额、`isModelScopedLimitText`、`positive credit balance`、`(daily|weekly) usage quota` |
| `.../llmErrorClassifyCore.ts:243` | `isUsageLimitOutcome` | 402 模式补 `positive credit balance`；保留 403 账户级 cap |
| `.../llmErrorClassifyCore.ts:300` | `classifyUsageLimitKind` | 作为 `quota_billing/quota_window` 的子判定复用 |
| `.../llmErrorClassifyCore.ts:354` | `decideTransportRetry` | 改为委托 `classifyLlmError`；返回值扩展 kind/retriesExhausted |
| `.../llmErrorClassifyCore.ts:335-352` | `TransportRetryDecision` | 增加 `kind`、`retriesExhausted` 两个只读字段 |
| `src/main/utils/aiRuntime/core/llmTransportCore.ts:60` | `isRetryableTransportError` | 与 `classification.kind === 'transport_transient'` 同口径，删除独立正则漂移 |
| `.../llmTransportCore.ts:109-145` | `withLlmTransportRetry` | 最后一次失败后 `markTransportRetriesExhausted(error)`，再抛出 |
| `src/main/utils/aiRuntime/core/nativeLanguageModel.ts:199-277` | `fetchWithTransportRetry` | `isLast && isRetryableBackoffStatus` 时标记 response；catch 的 `isLast` 分支标记 error；删除 `:270` 假 token 或改为真实可达 |
| `.../nativeLanguageModel.ts:282-317` | `buildModelHttpError` | 把 `isTransportRetriesExhausted(response)` 写入 detail token，并透传标记 |
| `.../nativeLanguageModel.ts:151-159` | `parseRetryAfterMs` | 复用 `retryAfterCore`，支持 HTTP-date/asctime/`retry-after-ms`（与 R3-04 T6 合并） |
| `src/main/utils/aiRuntime/core/types.ts:348-370` | `AiRuntimeError` | 新增可选只读 `retriesExhausted?: boolean` 与 `kind?: LlmErrorKind`（避免改构造签名） |
| `.../types.ts:354` | `retryable` | 保持兼容；新增字段不替代旧字段 |
| `src/main/utils/aiRuntime/core/streamErrorHandler.ts:286-300` | 额度分支 | 增加 signed 前置判定；429 细分交给 taxonomy |
| `.../streamErrorHandler.ts:633-655` | `buildClassifiedError` | 先 `classifyLlmError`，再按 kind 生成 `AiRuntimeError` |
| `.../streamErrorHandler.ts:678-697` | `describeStreamError` | 返回 `kind`、`retriesExhausted`、`copyKey` |
| `src/main/utils/aiRuntime/core/streamErrorFlags.ts:15-43` | `StreamErrorFlags` | 增加 `signedContentRejection`、`retriesExhausted`、`contextOverflow`、`payloadRejected` |
| `.../streamErrorFlags.ts:105-166` | `buildStreamErrorFlags` | 用 taxonomy 谓词填充新字段，保持旧字段不变 |
| `src/main/utils/aiRuntime/ide/session/providerRefusalCore.ts:23-44` | `ProviderFailureKind` | 增加 `signed_content_rejected`、`context_overflow`、`policy_denied`（或直接引用 `LlmErrorKind`） |
| `.../providerRefusalCore.ts:168-210` | `classifyProviderFailure` | signed 最前 → quota → policy → auth → rate → unknown |
| `.../providerRefusalCore.ts:212-220` | `shouldBlockSameModelRetry` | 对 signed/overflow/payload/policy/content 返回 true |
| `src/main/utils/aiRuntime/ide/chat/autoRetryGateCore.ts:29-44` | `AutoRetryGateInput` | 增加 `retriesExhausted?: boolean`、`kind?: LlmErrorKind` |
| `.../autoRetryGateCore.ts:47-62` | `shouldAutoRetryTurn` | `retriesExhausted` 或终态 kind 直接 false |
| `src/main/utils/aiRuntime/ide/chat/fallbackChainCore.ts:140-155` | `shouldTriggerFallback` | 入参增加 `kind?`、`retriesExhausted?`；终态 kind 直接 false |
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts:21213-21233` | 流事件自动重试 | 使用 `describeStreamError().kind`，不新增正则 |
| `.../ideChatService.ts:27598-27611` | catch 自动重试 | 同上；`usageLimit` 改为 `countsUsageLimit(kind)` |
| `.../ideChatService.ts:27850-27868` | fallback 判定 | 传入 kind/retriesExhausted；signed/abort/policy/content 不得回退 |
| `.../ideChatService.ts:3234`、`:3324` | `withLlmTransportRetry` 调用 | 透传 abortSignal 与 maxAttempts，不改语义 |
| `src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts:11-41` | 仅重复指纹 | 增加 `unresolved` 判定字段；`IdeToolCallLoopDetection.kind` |
| `.../ideToolCallLoopGuard.ts:141-176` | `recordTurn` | 接收 `unresolvedToolCallIds`，产出 `unresolved_tool_call` |
| `src/main/utils/aiRuntime/core/usageLimitKindCore.ts:6-10` | 仅 re-export | 增加 `classifyLlmError` / `classifyLlmErrorKind` re-export，保持单一入口 |

### 6.2 需要新增/修改的函数签名

```ts
// 新增：src/main/utils/aiRuntime/core/llmErrorTaxonomyCore.ts
export function classifyLlmError(input: LlmErrorInput): LlmErrorDecision;
export function classifyLlmErrorKind(input: LlmErrorInput): LlmErrorKind;
export function isSameModelRetryable(kind: LlmErrorKind): boolean;
export function isFallbackEligible(kind: LlmErrorKind): boolean;
export function countsUsageLimit(kind: LlmErrorKind): boolean;
export function computeTaxonomyBackoffMs(
  backoff: LlmBackoffPolicy,
  attempt: number,
  random?: () => number,
): number;
export function isSignedContentRejection(input: {
  readonly api?: string;
  readonly status?: number;
  readonly message?: string;
}): boolean;
export function isDailyQuotaCapText(message: string): boolean;
export function isWeeklyQuotaCapText(message: string): boolean;
export function isModelScopedLimitText(message: string): boolean;
```

```ts
// 修改：src/main/utils/aiRuntime/core/llmTransportCore.ts
const exhausted = new WeakSet<object>();

/** 标记对象已耗尽传输重试预算 */
export function markTransportRetriesExhausted<T extends object>(value: T): T {
  exhausted.add(value);
  return value;
}

/** 判断响应/错误是否携带“传输已耗尽”标记 */
export function isTransportRetriesExhausted(value: unknown): boolean {
  return typeof value === 'object' && value !== null && exhausted.has(value);
}
```

```ts
// 修改：src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts
export interface TransportRetryDecision {
  readonly retryable: boolean;
  readonly delayMs: number;
  readonly reason: RateLimitReason | 'transport' | 'auth' | 'abort';
  readonly kind: LlmErrorKind;
  readonly retriesExhausted: boolean;
}
```

```ts
// 修改：src/main/utils/aiRuntime/ide/chat/autoRetryGateCore.ts
export interface AutoRetryGateInput {
  readonly aborted: boolean;
  readonly hasVisibleOutput: boolean;
  readonly retryable: boolean;
  readonly usageLimit: boolean;
  readonly attempt: number;
  readonly maxAttempts?: number;
  readonly providerFailure?: ProviderFailureClassification;
  readonly kind?: LlmErrorKind;
  readonly retriesExhausted?: boolean;
}
```

```ts
// 修改：src/main/utils/aiRuntime/ide/chat/fallbackChainCore.ts
export function shouldTriggerFallback(input: {
  readonly fallbackOn: RetryFallbackOn;
  readonly retryable: boolean;
  readonly usageLimit: boolean;
  readonly kind?: LlmErrorKind;
  readonly retriesExhausted?: boolean;
}): boolean;
```

> 兼容性：以上均为**新增可选字段**，不改变现有构造顺序；`AiRuntimeError` 的 `retriesExhausted` 通过 `WeakSet` 标记 + 可选字段双写，序列化丢失时可由 `streamErrorFlags` 的 detail token 复原。

---

## 7. 测试用例映射

| kind | 测试文件（下游） | 用例名 | 来源/合并 |
|---|---|---|---|
| `quota_window`（日/周/月/中文/零额度） | `core/__tests__/llmErrorClassifyCore.test.ts`（现 59 块） | `daily quota wording classifies as quota_window`、`weekly usage quota classifies as quota_window`、`account and monthly quota classify as quota_window`、`zero allowance 429 fast-fails without retry`、`CN daily quota wording classifies as quota_window` | 上游 `rate-limit-utils.test.ts:160-228`；R5-08 §7.3 |
| `quota_billing` | `core/__tests__/usageLimitKindCore.test.ts`（现 5 例） | `opaque 402 classifies as quota_billing`、`positive credit balance 402 is billing`、`402 opaque body fast-fails` | 上游 `rate-limit-utils.test.ts:554-597` |
| `policy_denied` / `auth_failed` | `ide/session/__tests__/providerRefusalCore.test.ts`（现 29 块） | `403 client gate does not rotate or retry`、`401 fast-fails and blocks same-model retry`、`plan-required parks credential` | 上游 `auth-classify.ts:104-121`、`flags.ts:261-271`、`:1168-1192` |
| `signed_content_rejected` | 新增 `core/__tests__/signedContentRejection.test.ts`；扩展 `llmErrorClassifyCore.test.ts` | `signed content rejection blocks retry, fallback and compaction`、`immutable latest thinking is signed_content_rejected`、`signed rejection wins over quota wording`、`signed rejection wins over prompt-too-long` | 上游 `error-aierr.test.ts:158-173`；R3-01 §5.2 R3-16/R3-17 |
| `context_overflow` | `core/__tests__/llmErrorClassifyCore.test.ts`；`runtimes/dsh/__tests__/dshSessionMaintenance.test.ts` | `token evidence classifies as context_overflow`、`429 with overflow code is not overflow`、`402 with overflow code is not overflow` | 上游 `overflow-utils.test.ts:82-115`、`:263-276` |
| `payload_rejected` | `core/__tests__/llmErrorClassifyCore.test.ts` | `opaque 413 classifies as payload_rejected`、`413 with token evidence is overflow not payload` | 上游 `overflow-utils.test.ts:163-200` |
| `rate_limit` / `concurrency_limit` / `capacity_exhausted` / `server_error` | `core/__tests__/llmErrorClassifyCore.test.ts` | `per-minute throttle retries with capped backoff`、`concurrency cap retries after 5s`、`capacity wording backs off 45-75s`、`plain 5xx retries with server backoff` | 上游 `rate-limit-utils.test.ts:599-608` |
| `transport_transient` | `core/__tests__/llmErrorClassifyCore.test.ts`；`ide/__tests__/llmTransportCore.test.ts` | `transient network drop retries with exponential backoff`、`timeout status retries within transport budget`、`stream truncation is transient only before visible output`、`UND_ERR_SOCKET is transient` | 上游 `flags.ts:243-244`；R5-08 §7.3 |
| `retries_exhausted` | `core/__tests__/fetchWithTransportRetry.test.ts`（现 10 块）；`core/__tests__/streamErrorFlags.test.ts`（现 7 块）；`ide/chat/__tests__/autoRetryGateCore.test.ts`（现 18 块） | `exhausted transport marker blocks same-model replay but permits fallback`、`last retryable response carries exhausted token`、`exhausted terminal copy keeps provider message` | 上游 `turn-recovery.ts:2927-2933`、`:3361-3379`；R3-01 §5.2 R3-27 |
| `aborted` | `ide/chat/__tests__/autoRetryGateCore.test.ts`；`ide/chat/__tests__/fallbackChainCore.test.ts` | `user abort is never retried`、`deadline abort is terminal and not counted` | 上游 `abort.ts:12-22`；R5-08 §5.2 |
| `tool_unresolved` | `ide/chat/__tests__/ideToolCallLoopGuard.test.ts`（现 18 例）或新增 `ideToolCallLoopGuardUnresolved.test.ts` | `unresolved tool calls are counted by loop guard, not retried`、`resolved call breaks unresolved streak` | 上游 `tool-call-loop-guard.test.ts`（R3-01 §4.2） |
| `malformed_function_call` | `core/__tests__/streamErrorFlags.test.ts` | `malformed function call is replayable` | 上游 `flags.ts:247-248` |
| `content_blocked` | `ide/session/__tests__/providerRefusalCore.test.ts` | `content policy refusal is terminal` | 上游 `flags.ts:254`、`:717` |
| `empty_response` | `core/__tests__/emptyCompletionRetryCore.test.ts`（现 11 例） | `empty completion retries within budget` | 上游 `flags.ts:250`、`:715` |
| `unknown` | `core/__tests__/llmErrorClassifyCore.test.ts` | `unknown failure retries at most once` | 下游现状 + 保守兜底 |

> 测试框架：全部 Jest；禁止 `any`；表驱动用 `it.each`；时间用 `jest.useFakeTimers` / 注入 `random`，不使用 Bun API。落地前先跑目标目录基线（R4-03 §7 风险 1）。

---

## 8. 风险与待决

| # | 类型 | 内容 |
|---|---|---|
| U1 | 待决 | 「四轨 01/04/05/08」的编号定义本文不可见（仅拿到 R6-05 任务）。本文按 R5-08 §7.4 解释为 L1 传输 / L2 oneshot / L3 turn / L4 fallback。若 R6-01/04/08 另有分轨，以合稿为准，§5 的冲突结论仍按层次成立。 |
| U2 | 待决 | `quota_window` 是否要真正 sleep 到 reset。上游 `turn-recovery.ts:3361-3374` 是快速失败；本文按快速失败设计，`backoff` 只用于提示。若业务要求“等到重置再自动重试”，需另开开关。 |
| U3 | 待决 | `quota_billing` 是否允许 L4 fallback。上游 `fallbackOn=any` 默认允许；下游若把充值类视为用户动作，可改为 `allowFallback=false`。需产品确认。 |
| U4 | 待决 | `unknown` 的默认重试次数。下游 `AiRuntimeCore.ts:106-126` 对未知非运行时错误允许最多 3 次；本文收敛为 1 次，可能改变弱网体感，需实机验证。 |
| U5 | 风险 | 下游除四层外还有 `AiRuntimeCore.retryAsync`（`AiRuntimeCore.ts:734-769`，`attempts:3`）。若不同步改造，实际可能是「transport 3 × retryAsync 3 × turn 3」五层放大。建议明确它属于 L1 内部还是独立层（见 §6.1 未列 `AiRuntimeCore.retryAsync`，需补设计）。 |
| U6 | 风险 | 签名拒绝需要 `api` 字段，而 `ProviderFailureInput`（`providerRefusalCore.ts:31-44`）当前没有 `api`。接线时必须由调用方（`ideChatService` 知道 model.api）补传；否则 signed 永远无法命中。 |
| U7 | 风险 | `Retry-After` 解析下游 `nativeLanguageModel.ts:151-159` 只支持秒数且封顶 60s，与上游 `retryAfterCore` 的 HTTP-date/asctime/`retry-after-ms` 不一致；限流/容量类若依赖绝对重置时间会误判。 |
| U8 | 风险 | 工具未解析的真实事件形态未证：若 AI SDK 对未知工具先抛 `NoSuchToolError` 中断流，下游拿不到多轮 unresolved 连击（R3-01 §7 风险 7）。`tool_unresolved` 的接入点需先探针确认。 |
| U9 | 风险 | TLS 证书失败（`streamErrorFlags.ts:54`）是确定性失败，但本文暂归 `unknown`（最多 1 次重试）。建议后续单列 `transport_permanent` 或映射 `policy_denied`，避免无意义重试。 |

> 未执行验证：本文只读，未运行 jest/tsc/lint；所有“现有 N 块/例”来自 R4-03 与静态读取，落地前必须重新跑基线。

---

## 9. 结论

- 上游 19.4.0 的错误分类已从「粗粒度状态码」演进为「位标志 + 细分原因 + 特殊拒绝 + 跨层耗尽」；下游 `llmErrorClassifyCore` 只完成了其中约一半，缺的正是**签名拒绝、日/周配额、模型级限流、402 正向信用、413/overflow 仲裁、RetriesExhausted 标记**这六个高危点。
- 本文给出的 19 个规范 kind 与 28 行矩阵可以把四层重试统一到**一次分类、分层消费**：L1 只负责建连重试并置位耗尽，L2 只做幂等重试，L3 只在无可见产出时同模型重试，L4 只负责换模型；额度/签名/溢出/中止/工具未解析全部有明确落点。
- 最高优先级落地顺序（对齐 R4-03 §6）：① `llmErrorTaxonomyCore` 纯函数与表驱动测试；② `fetchWithTransportRetry` 真实耗尽标记；③ `autoRetryGateCore`/`fallbackChainCore` 接入 kind；④ `providerRefusalCore` 签名前置；⑤ `ideChatService` 去掉重复正则，统一走 `describeStreamError().kind`。
- 本文不产生任何代码变更，所有签名均为接口建议；落地时需按 AGENTS.md 先确认设计、再 TDD 编码，并在明暗两套主题下实机核对错误文案与回退提示的完整性。
