/**
 * reviewPolicyCore — 审查策略纯核心（无 IO）。
 *
 * 职责：策略归一、轮次可审判定、审查节奏与严重级门槛计算；
 * 结果供主进程轮末决定是否发起审查、是否等待、是否续跑。
 */

/** 审查节奏：逐轮 / 仅终局 */
export type ReviewMode = 'turn' | 'agent-end';

/** 主轮等待审查追平的策略 */
export type ReviewSyncBacklog = 'off' | 1 | 3 | 5 | 'strict';

/** 审查建议分级 */
export type ReviewSeverity = 'nit' | 'concern' | 'blocker';

/** 审查策略 */
export interface ReviewPolicy {
  /** 是否启用自动审查 */
  enabled: boolean;
  /** 审查节奏 */
  reviewMode: ReviewMode;
  /** 每 N 次可审更新审查一次 */
  reviewInterval: number;
  /** 主轮是否等待审查追平（仅 strict 同步等待；off/1/3/5 异步执行） */
  syncBacklog: ReviewSyncBacklog;
  /** concern 打断后的免疫轮数 */
  immuneTurns: number;
  /** 终局后触发续跑的最低严重级 */
  continueSeverity: ReviewSeverity;
  /** 单次审查非 blocker 建议上限 */
  maxNotesPerUpdate: number;
  /** 仅在本轮出现写类工具调用时审查 */
  writeOnly: boolean;
}

/** 默认策略（默认关闭，开启后逐轮审查、不等待、仅写入轮） */
export const DEFAULT_REVIEW_POLICY: ReviewPolicy = {
  enabled: false,
  reviewMode: 'turn',
  reviewInterval: 1,
  syncBacklog: 'off',
  immuneTurns: 3,
  continueSeverity: 'concern',
  maxNotesPerUpdate: 4,
  writeOnly: true,
};

/** 严重级排序权重（数值越大越严重） */
const SEVERITY_RANK: Record<ReviewSeverity, number> = { nit: 0, concern: 1, blocker: 2 };

/** 合法性守卫：审查节奏 */
export function normalizeReviewMode(raw: unknown): ReviewMode {
  return raw === 'agent-end' ? 'agent-end' : 'turn';
}

/** 合法性守卫：等待策略（仅接受白名单值） */
export function normalizeReviewSyncBacklog(raw: unknown): ReviewSyncBacklog {
  if (raw === 'off' || raw === 'strict' || raw === 1 || raw === 3 || raw === 5) {
    return raw;
  }
  return 'off';
}

/** 合法性守卫：严重级 */
export function normalizeReviewSeverity(raw: unknown): ReviewSeverity {
  if (raw === 'blocker' || raw === 'nit') {
    return raw;
  }
  return 'concern';
}

/** 正整数守卫（非法回落默认值） */
function normalizePositiveInt(raw: unknown, fallback: number): number {
  const value = typeof raw === 'number' ? raw : Number.NaN;
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** 非负整数守卫（非法回落默认值） */
function normalizeNonNegativeInt(raw: unknown, fallback: number): number {
  const value = typeof raw === 'number' ? raw : Number.NaN;
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** 归一审查策略：未知/缺失字段回落到默认值 */
export function normalizeReviewPolicy(raw: unknown): ReviewPolicy {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: rec.enabled === true,
    reviewMode: normalizeReviewMode(rec.reviewMode),
    reviewInterval: normalizePositiveInt(rec.reviewInterval, DEFAULT_REVIEW_POLICY.reviewInterval),
    syncBacklog: normalizeReviewSyncBacklog(rec.syncBacklog),
    immuneTurns: normalizeNonNegativeInt(rec.immuneTurns, DEFAULT_REVIEW_POLICY.immuneTurns),
    continueSeverity: normalizeReviewSeverity(rec.continueSeverity),
    maxNotesPerUpdate: normalizePositiveInt(rec.maxNotesPerUpdate, DEFAULT_REVIEW_POLICY.maxNotesPerUpdate),
    writeOnly: rec.writeOnly !== false,
  };
}

/** 轮次调度输入 */
export interface ReviewScheduleInput {
  /** 当前策略 */
  policy: ReviewPolicy;
  /** 之前累计的可审更新次数 */
  eligibleUpdates: number;
  /** 主轮是否将继续（agent-end 模式下跳过） */
  willContinue: boolean;
  /** 本轮是否出现写类工具调用 */
  hadWrites: boolean;
  /** 是否为审查触发自身的续跑轮 */
  isContinuation?: boolean;
}

/** 轮次调度结论 */
export interface ReviewScheduleResult {
  /** 本次边界是否计入可审更新 */
  eligible: boolean;
  /** 本次边界是否应发起审查 */
  scheduled: boolean;
  /** 累计可审更新次数（供下一边界使用） */
  eligibleUpdates: number;
}

/**
 * 判定轮次边界是否发起审查。
 * 规则：策略关闭直接不审；续跑轮不审；agent-end 在主轮继续时跳过；
 * writeOnly 时无写类调用不审；满足后按 interval 取模调度。
 */
export function shouldScheduleReview(input: ReviewScheduleInput): ReviewScheduleResult {
  const { policy, eligibleUpdates, willContinue, hadWrites, isContinuation = false } = input;
  if (!policy.enabled) {
    return { eligible: false, scheduled: false, eligibleUpdates };
  }
  const eligible =
    !isContinuation &&
    !(policy.reviewMode === 'agent-end' && willContinue) &&
    (!policy.writeOnly || hadWrites);
  const next = eligible ? eligibleUpdates + 1 : eligibleUpdates;
  const scheduled = eligible && next % policy.reviewInterval === 0;
  return { eligible, scheduled, eligibleUpdates: next };
}

/** 线程级审查状态：节奏计数、欠账标记、在途取消句柄与代次 */
export interface ReviewState {
  /** 累计可审更新次数（节奏取模数据源） */
  eligibleUpdates: number;
  /** 被取代的改动欠一次审查（忽略节奏，终态边界必审） */
  reviewOwed: boolean;
  /** 在途审查的取消句柄（无在途时缺省） */
  inFlight?: AbortController;
  /** 审查代次：每次取代自增，过期结果按代次丢弃 */
  epoch: number;
}

/** 创建初始审查状态（可带入既有节奏计数与欠账标记） */
export function createReviewState(seed?: Partial<Pick<ReviewState, 'eligibleUpdates' | 'reviewOwed'>>): ReviewState {
  return {
    eligibleUpdates: seed?.eligibleUpdates ?? 0,
    reviewOwed: seed?.reviewOwed ?? false,
    epoch: 0,
  };
}

/** 审查边界调度输入 */
export interface ReviewBoundaryInput {
  /** 当前策略 */
  policy: ReviewPolicy;
  /** 主轮是否将继续（agent-end 模式常规跳过） */
  willContinue: boolean;
  /** 本轮是否出现写类工具调用 */
  hadWrites: boolean;
  /** 是否为审查触发自身的续跑轮 */
  isContinuation?: boolean;
  /** 是否为续跑的终态边界（缺省取 isContinuation） */
  terminalBoundary?: boolean;
}

/** 审查边界调度结论 */
export interface ReviewBoundaryResult {
  /** 本次边界是否计入可审更新 */
  eligible: boolean;
  /** 本次边界是否应发起审查 */
  scheduled: boolean;
  /** 调度后的新状态 */
  state: ReviewState;
}

/**
 * 计算边界调度：常规边界按节奏取模；续跑的终态边界若存在欠账，
 * 无视节奏与写入门控必审一次，且作为被取消评审的替身不推进节奏。
 */
export function planReviewAtBoundary(state: ReviewState, input: ReviewBoundaryInput): ReviewBoundaryResult {
  const base = shouldScheduleReview({
    policy: input.policy,
    eligibleUpdates: state.eligibleUpdates,
    willContinue: input.willContinue,
    hadWrites: input.hadWrites,
    isContinuation: input.isContinuation,
  });
  const terminalBoundary = input.terminalBoundary ?? input.isContinuation === true;
  const owed = input.policy.enabled && terminalBoundary && state.reviewOwed;
  return {
    eligible: base.eligible,
    scheduled: owed || base.scheduled,
    state: {
      ...state,
      eligibleUpdates: base.eligibleUpdates,
      reviewOwed: owed ? false : state.reviewOwed,
    },
  };
}

/** 登记在途审查；已有未结束的旧审查时先中止并换代，旧结果不得再投递 */
export function beginReview(state: ReviewState, controller: AbortController): ReviewState {
  let next = state;
  if (state.inFlight && !state.inFlight.signal.aborted) {
    state.inFlight.abort();
    next = { ...next, epoch: next.epoch + 1 };
  }
  return { ...next, inFlight: controller, reviewOwed: false };
}

/** 取代结论 */
export interface ReviewSupersedeResult {
  /** 是否存在被取消的在途或欠账审查 */
  cancelled: boolean;
  /** 取代后的状态 */
  state: ReviewState;
}

/**
 * 取代尚未审判当前改动的评审：中止在途请求、清理欠账并换代，使旧结果失效；
 * 被取代的改动登记为欠账，待续跑终态边界必审一次。
 * `keepInFlight` 保留当前在途评审（其结论正在投递），不中止也不换代。
 */
export function supersedeReview(state: ReviewState, options?: { keepInFlight?: boolean }): ReviewSupersedeResult {
  const inFlight = state.inFlight;
  // info 保留当前评审：不中止、不换代，欠账由该评审覆盖
  if (options?.keepInFlight === true) {
    return { cancelled: state.reviewOwed, state: state.reviewOwed ? { ...state, reviewOwed: false } : state };
  }
  // info 无在途且无欠账时无可取代
  if (!inFlight && !state.reviewOwed) {
    return { cancelled: false, state };
  }
  if (inFlight) {
    inFlight.abort();
  }
  return {
    cancelled: true,
    state: {
      ...state,
      inFlight: undefined,
      reviewOwed: true,
      epoch: inFlight ? state.epoch + 1 : state.epoch,
    },
  };
}

/** 结算结论 */
export interface ReviewSettleResult {
  /** 结果是否仍然有效（代次未过期） */
  accepted: boolean;
  /** 结算后的状态 */
  state: ReviewState;
}

/** 结算一次在途审查：代次一致才接受并摘除在途句柄，过期结果原样丢弃 */
export function settleReview(state: ReviewState, epoch: number): ReviewSettleResult {
  if (state.epoch !== epoch) {
    return { accepted: false, state };
  }
  return { accepted: true, state: { ...state, inFlight: undefined } };
}

/** 投递前校验：代次一致且未取消才允许写入旁注与投递 */
export function isReviewResultCurrent(input: {
  state: ReviewState;
  epoch: number;
  signal?: AbortSignal;
}): boolean {
  return input.state.epoch === input.epoch && input.signal?.aborted !== true;
}

/** 登记欠账：被取代的改动需在续跑终态边界必审一次 */
export function markReviewOwed(state: ReviewState): ReviewState {
  return state.reviewOwed ? state : { ...state, reviewOwed: true };
}

/** 取建议集合中的最高严重级（空集合返回 null） */
export function maxReviewSeverity(notes: ReadonlyArray<{ severity: ReviewSeverity }>): ReviewSeverity | null {
  let max: ReviewSeverity | null = null;
  for (const note of notes) {
    if (max === null || SEVERITY_RANK[note.severity] > SEVERITY_RANK[max]) {
      max = note.severity;
    }
  }
  return max;
}

/** 终局续跑判定输入 */
export interface ReviewContinueInput {
  /** 本次审查产出的建议 */
  notes: ReadonlyArray<{ severity: ReviewSeverity }>;
  /** 终局续跑的最低严重级 */
  continueSeverity: ReviewSeverity;
  /** 当前剩余免疫轮数 */
  immuneTurnsRemaining: number;
}

/**
 * 终局后是否请求续跑：blocker 恒定续跑；其余需达到门槛且免疫轮数已耗尽。
 */
export function shouldContinueAfterReview(input: ReviewContinueInput): boolean {
  const max = maxReviewSeverity(input.notes);
  if (max === null) {
    return false;
  }
  if (max === 'blocker') {
    return true;
  }
  return SEVERITY_RANK[max] >= SEVERITY_RANK[input.continueSeverity] && input.immuneTurnsRemaining <= 0;
}

/** 递减免疫轮数（下限 0） */
export function decrementImmuneTurns(remaining: number): number {
  return remaining > 0 ? remaining - 1 : 0;
}

/** 写类工具名集合（原生工具与回退工具两套口径合并） */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'write',
  'write_file',
  'edit',
  'edit_file',
  'ast_edit',
  'delete_path',
  'move_path',
  'copy_path',
  'create_directory',
  'apply_patch',
  'openclawapplypatch',
]);

/** 判定本轮是否出现写类工具调用 */
export function hasWriteToolCalls(calls: ReadonlyArray<{ toolName: string }>): boolean {
  return calls.some((call) => WRITE_TOOL_NAMES.has((call.toolName ?? '').trim().toLowerCase()));
}

