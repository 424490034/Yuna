/**
 * Research 状态核心：显式状态机、迁移校验、运行记录与停止/取消语义。
 * 全部为纯函数，不写磁盘、不执行命令。
 */

import type {
  BeginResearchRunInput,
  FinishResearchRunInput,
  ResearchRunRecord,
  ResearchState,
  ResearchStatus,
  ResearchStopReason,
  ResearchTransitionOptions,
  ResearchTransitionResult,
  ResearchTransitionTrigger,
} from './researchTypes';

export type {
  BeginResearchRunInput,
  FinishResearchRunInput,
  ResearchRunRecord,
  ResearchState,
  ResearchStatus,
  ResearchStopReason,
  ResearchTransitionFailure,
  ResearchTransitionOptions,
  ResearchTransitionResult,
  ResearchTransitionTrigger,
} from './researchTypes';

/** 合法迁移表（未列出的迁移一律拒绝） */
const TRANSITIONS: Record<ResearchStatus, readonly ResearchTransitionTrigger[]> = {
  idle: ['start'],
  running: ['pause', 'stop', 'cancel', 'complete'],
  paused: ['resume', 'stop', 'cancel', 'complete'],
  stopped: ['reset'],
  completed: ['reset'],
};

/**
 * 解析可注入的当前时间。
 * @param nowMs 可选时间
 * @returns 有效时间戳
 */
function resolveNow(nowMs: number | undefined): number {
  return nowMs !== undefined && Number.isFinite(nowMs) ? nowMs : Date.now();
}

/**
 * 创建初始空闲状态。
 * @param nowMs 创建时间（毫秒）
 * @returns 空闲状态
 */
export function createResearchState(nowMs = Date.now()): ResearchState {
  return {
    status: 'idle',
    iteration: 0,
    startedAt: null,
    updatedAt: nowMs,
    stopReason: null,
    runs: [],
  };
}

/**
 * 判断状态是否允许指定迁移。
 * @param status 当前状态
 * @param trigger 迁移触发器
 * @returns 是否允许
 */
export function canTransitionResearch(status: ResearchStatus, trigger: ResearchTransitionTrigger): boolean {
  return TRANSITIONS[status].includes(trigger);
}

/**
 * 判断状态是否为终态。
 * @param status 当前状态
 * @returns 是否为停止或完成态
 */
export function isResearchTerminal(status: ResearchStatus): boolean {
  return status === 'stopped' || status === 'completed';
}

/**
 * 取当前进行中的运行记录。
 * @param state 状态快照
 * @returns 进行中的记录（没有时为 null）
 */
export function getActiveResearchRun(state: ResearchState): ResearchRunRecord | null {
  return state.runs.find((run) => run.finishedAt === null) ?? null;
}

/**
 * 结束所有进行中的运行记录。
 * @param runs 原运行记录
 * @param nowMs 结束时间
 * @param reason 结束原因
 * @returns 更新后的运行记录
 */
function finalizeRuns(runs: readonly ResearchRunRecord[], nowMs: number, reason: ResearchStopReason): ResearchRunRecord[] {
  return runs.map((run) => {
    // info 仅补齐进行中的记录，已结束记录保持不变
    if (run.finishedAt !== null) {
      return run;
    }
    return { ...run, finishedAt: nowMs, exitCode: run.exitCode, stopReason: reason };
  });
}

/**
 * 执行一次状态迁移。
 * @param state 当前状态
 * @param trigger 迁移触发器
 * @param options 迁移选项
 * @returns 迁移结果
 */
export function applyResearchTransition(
  state: ResearchState,
  trigger: ResearchTransitionTrigger,
  options: ResearchTransitionOptions = {},
): ResearchTransitionResult {
  // info 非法迁移不改动原状态
  if (!canTransitionResearch(state.status, trigger)) {
    return { ok: false, state, error: 'invalid-transition' };
  }
  /** 当前时间 */
  const nowMs = resolveNow(options.nowMs);

  // info 重置回到全新空闲状态
  if (trigger === 'reset') {
    return { ok: true, state: createResearchState(nowMs), error: null };
  }
  // info 启动时保留已有运行记录
  if (trigger === 'start') {
    const next: ResearchState = {
      ...state,
      status: 'running',
      startedAt: state.startedAt ?? nowMs,
      updatedAt: nowMs,
      stopReason: null,
    };
    return { ok: true, state: next, error: null };
  }
  // info 暂停与恢复不改变运行记录
  if (trigger === 'pause' || trigger === 'resume') {
    const next: ResearchState = {
      ...state,
      status: trigger === 'pause' ? 'paused' : 'running',
      updatedAt: nowMs,
    };
    return { ok: true, state: next, error: null };
  }
  // info 停止与取消均进入终止态并补齐进行中的记录
  if (trigger === 'stop' || trigger === 'cancel') {
    /** 停止原因 */
    const reason = trigger === 'cancel' ? 'cancelled' : options.reason ?? 'cancelled';
    const next: ResearchState = {
      ...state,
      status: 'stopped',
      updatedAt: nowMs,
      stopReason: reason,
      runs: finalizeRuns(state.runs, nowMs, reason),
    };
    return { ok: true, state: next, error: null };
  }
  // info 完成进入完成态并补齐进行中的记录
  const next: ResearchState = {
    ...state,
    status: 'completed',
    updatedAt: nowMs,
    stopReason: 'completed',
    runs: finalizeRuns(state.runs, nowMs, 'completed'),
  };
  return { ok: true, state: next, error: null };
}

/**
 * 开始一条运行记录并累加迭代次数。
 * @param state 当前状态
 * @param input 运行记录输入
 * @returns 迁移结果
 */
export function beginResearchRun(state: ResearchState, input: BeginResearchRunInput): ResearchTransitionResult {
  // info 仅运行态可以开始新的运行记录
  if (state.status !== 'running') {
    return { ok: false, state, error: 'invalid-transition' };
  }
  // info 运行标识必须唯一
  if (state.runs.some((run) => run.runId === input.runId)) {
    return { ok: false, state, error: 'invalid-transition' };
  }
  /** 当前时间 */
  const nowMs = resolveNow(input.nowMs);
  /** 新运行记录 */
  const record: ResearchRunRecord = {
    runId: input.runId,
    command: input.command,
    startedAt: nowMs,
    finishedAt: null,
    exitCode: null,
    stopReason: null,
  };
  const next: ResearchState = {
    ...state,
    iteration: state.iteration + 1,
    updatedAt: nowMs,
    runs: [...state.runs, record],
  };
  return { ok: true, state: next, error: null };
}

/**
 * 结束指定运行记录。
 * @param state 当前状态
 * @param input 结束运行输入
 * @returns 迁移结果
 */
export function finishResearchRun(state: ResearchState, input: FinishResearchRunInput): ResearchTransitionResult {
  /** 目标记录下标 */
  const index = state.runs.findIndex((run) => run.runId === input.runId);
  if (index < 0) {
    return { ok: false, state, error: 'run-not-found' };
  }
  /** 目标记录 */
  const target = state.runs[index];
  // info 已结束记录不可重复结束
  if (!target || target.finishedAt !== null) {
    return { ok: false, state, error: 'invalid-transition' };
  }
  /** 当前时间 */
  const nowMs = resolveNow(input.nowMs);
  /** 更新后的记录 */
  const updated: ResearchRunRecord = {
    ...target,
    finishedAt: nowMs,
    exitCode: input.exitCode ?? null,
    stopReason: input.stopReason ?? null,
  };
  /** 替换后的运行记录 */
  const runs = state.runs.map((run, runIndex) => (runIndex === index ? updated : run));
  const next: ResearchState = { ...state, updatedAt: nowMs, runs };
  return { ok: true, state: next, error: null };
}
