/**
 * advisorQuarantineCore — advisor 隔离舱纯核与限流处置判定（无 IO）。
 *
 * 按 basis（失败来源键）隔离：连续非限流类失败达阈值进入冷却隔离；真实长配额
 * 窗口（quota 类）立即隔离。冷却期满自动恢复；反复隔离逐次加倍冷却并加闩
 * （达加闩次数后改用长冷却）。限流类失败（429/usage-limit）的处置计划
 * （有界等待重试 vs 降级）也在此判定，供执行体消费。
 */

/** 连续失败隔离阈值 */
export const ADVISOR_QUARANTINE_FAILURE_THRESHOLD = 3;

/** 基础冷却时长（毫秒） */
export const ADVISOR_QUARANTINE_COOLDOWN_MS = 60_000;

/** 冷却加倍系数（每次重复隔离翻倍） */
export const ADVISOR_QUARANTINE_COOLDOWN_GROWTH = 2;

/** 加闩所需重复隔离次数 */
export const ADVISOR_QUARANTINE_LATCH_LIMIT = 3;

/** 加闩后的长冷却时长（毫秒） */
export const ADVISOR_QUARANTINE_LATCHED_COOLDOWN_MS = 30 * 60_000;

/** 失败类别：error=普通失败（计数隔离）；quota=长配额窗口（立即隔离） */
export type AdvisorFailureKind = 'error' | 'quota';

/** 隔离判定结果 */
export interface AdvisorQuarantineVerdict {
  /** 当前是否处于隔离 */
  quarantined: boolean;
  /** 隔离截止时间（epoch ms；未隔离为 0） */
  untilMs: number;
  /** 是否已加闩 */
  latched: boolean;
  /** 本次登记是否刚进入隔离（供调用方告警一次） */
  justQuarantined: boolean;
}

/** basis 隔离状态 */
interface QuarantineState {
  /** 连续失败计数（隔离时清零） */
  failures: number;
  /** 隔离截止时间 */
  untilMs: number;
  /** 累计隔离次数（恢复不清零，供加闩判定） */
  quarantineCount: number;
  /** 是否已加闩 */
  latched: boolean;
}

/** basis → 隔离状态表 */
const stateByBasis = new Map<string, QuarantineState>();

/** 计算第 count 次隔离的冷却时长（未加闩按次数加倍，达加闩次数用长冷却） */
function resolveCooldownMs(count: number): number {
  if (count >= ADVISOR_QUARANTINE_LATCH_LIMIT) {
    return ADVISOR_QUARANTINE_LATCHED_COOLDOWN_MS;
  }
  const doubled = ADVISOR_QUARANTINE_COOLDOWN_MS * ADVISOR_QUARANTINE_COOLDOWN_GROWTH ** (count - 1);
  return Math.min(doubled, ADVISOR_QUARANTINE_LATCHED_COOLDOWN_MS);
}

/** 进入隔离并返回判定（error 达阈值与 quota 立即隔离共用） */
function latchQuarantine(state: QuarantineState, nowMs: number, cooldownMs?: number): AdvisorQuarantineVerdict {
  state.quarantineCount += 1;
  state.latched = state.quarantineCount >= ADVISOR_QUARANTINE_LATCH_LIMIT;
  // 显式给定冷却（真实配额窗口）优先，否则按次数加倍
  const cooldown = cooldownMs ?? resolveCooldownMs(state.quarantineCount);
  state.untilMs = nowMs + cooldown;
  return { quarantined: true, untilMs: state.untilMs, latched: state.latched, justQuarantined: true };
}

/**
 * 登记一次失败：error 按阈值计数隔离；quota 立即隔离（冷却取给定配额窗口）。
 * @param basis 失败来源键（如线程级守卫基）
 * @param options 失败类别、当前时间与可选冷却时长
 */
export function recordAdvisorFailure(
  basis: string,
  options: { kind: AdvisorFailureKind; nowMs: number; cooldownMs?: number },
): AdvisorQuarantineVerdict {
  const state = stateByBasis.get(basis) ?? { failures: 0, untilMs: 0, quarantineCount: 0, latched: false };
  stateByBasis.set(basis, state);
  // quota 类（真实长配额窗口）：立即隔离
  if (options.kind === 'quota') {
    return latchQuarantine(state, options.nowMs, options.cooldownMs);
  }
  state.failures += 1;
  // 已在隔离中：维持现状（不加次数）
  if (options.nowMs < state.untilMs) {
    return { quarantined: true, untilMs: state.untilMs, latched: state.latched, justQuarantined: false };
  }
  // 未达阈值：不隔离
  if (state.failures < ADVISOR_QUARANTINE_FAILURE_THRESHOLD) {
    return { quarantined: false, untilMs: 0, latched: state.latched, justQuarantined: false };
  }
  // 达阈值：进入隔离并清零失败计数
  state.failures = 0;
  return latchQuarantine(state, options.nowMs, options.cooldownMs);
}

/**
 * 查询 basis 是否处于隔离（冷却期满自动恢复，保留隔离次数供加闩判定）。
 * @param basis 失败来源键
 * @param nowMs 当前时间（缺省取真实时钟，测试可注入）
 */
export function isAdvisorQuarantined(basis: string, nowMs: number = Date.now()): boolean {
  const state = stateByBasis.get(basis);
  if (!state) {
    return false;
  }
  // 冷却期满：自动恢复（清失败计数与截止时间，保留次数）
  if (state.untilMs > 0 && nowMs >= state.untilMs) {
    state.failures = 0;
    state.untilMs = 0;
    return false;
  }
  return state.untilMs > 0;
}

/**
 * 登记一次成功：清零连续失败计数；若不在隔离中则整段重置（模型已恢复健康）。
 * @param basis 失败来源键
 */
export function recordAdvisorSuccess(basis: string): void {
  const state = stateByBasis.get(basis);
  if (!state) {
    return;
  }
  state.failures = 0;
  // 非隔离态：整段重置（次数与加闩一并清零）
  if (state.untilMs === 0 || Date.now() >= state.untilMs) {
    stateByBasis.delete(basis);
  }
}

/** 清除 basis 隔离状态（线程删除联动/测试复位） */
export function clearAdvisorQuarantine(basis: string): void {
  stateByBasis.delete(basis);
}

/** 限流处置计划：等待重试，或降级（无权威时间/预算耗尽/真实长配额窗口） */
export type AdvisorRateLimitPlan =
  | { action: 'wait'; waitMs: number }
  | { action: 'degrade'; reason: 'no-hint' | 'exhausted' | 'long-window' };

/** 限流类错误消息特征 */
const RATE_LIMIT_MESSAGE_RE = /rate\s*-?\s*limit|usage\s*-?\s*limit|quota|too many requests|429/i;

/**
 * 从错误对象提取 Retry-After 毫秒：优先 retryAfterMs 字段，其次响应头秒数。
 * @param error 捕获的错误对象（未知形状，宽容解析）
 */
export function parseAdvisorRetryAfterMs(error: unknown): number | undefined {
  const shaped = error as { retryAfterMs?: unknown; responseHeaders?: unknown; headers?: unknown } | null;
  // 显式毫秒字段
  if (typeof shaped?.retryAfterMs === 'number' && Number.isFinite(shaped.retryAfterMs) && shaped.retryAfterMs >= 0) {
    return shaped.retryAfterMs;
  }
  // 响应头 retry-after（秒 → 毫秒）
  const headers = (shaped?.responseHeaders ?? shaped?.headers) as Record<string, unknown> | undefined;
  if (!headers) {
    return undefined;
  }
  const raw = Object.entries(headers).find(([key]) => key.toLowerCase() === 'retry-after')?.[1];
  const seconds = typeof raw === 'string' ? Number(raw) : undefined;
  return seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/** 判定是否限流类错误（429 状态码或限流特征消息） */
export function isAdvisorRateLimitError(error: unknown): boolean {
  const shaped = error as { statusCode?: unknown; status?: unknown; message?: unknown } | null;
  if (shaped?.statusCode === 429 || shaped?.status === 429) {
    return true;
  }
  return typeof shaped?.message === 'string' && RATE_LIMIT_MESSAGE_RE.test(shaped.message);
}

/**
 * 制定限流处置计划（有界等待）：超重试预算/超等待上限/无权威时间即降级。
 * @param args Retry-After 毫秒、当前尝试序号与有界参数
 */
export function planAdvisorRateLimitWait(args: {
  retryAfterMs?: number;
  attempt: number;
  maxRetries: number;
  maxDelayMs: number;
  baseDelayMs: number;
}): AdvisorRateLimitPlan {
  // 重试预算耗尽：降级（不进隔离舱）
  if (args.attempt >= args.maxRetries) {
    return { action: 'degrade', reason: 'exhausted' };
  }
  // 无权威时间：不盲等
  if (args.retryAfterMs === undefined) {
    return { action: 'degrade', reason: 'no-hint' };
  }
  // 等待 = max(Retry-After, 指数退避)，超出上限视为真实长配额窗口
  const waitMs = Math.max(args.retryAfterMs, args.baseDelayMs * 2 ** args.attempt);
  if (args.maxDelayMs > 0 && waitMs > args.maxDelayMs) {
    return { action: 'degrade', reason: 'long-window' };
  }
  return { action: 'wait', waitMs };
}
