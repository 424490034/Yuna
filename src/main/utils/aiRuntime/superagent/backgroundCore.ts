// info 后台工作与槽位保持：轮次结束时若有后台作业在跑，工单保持 working 不报 waiting
// info 三档转后台阈值：Main Session 与 Executor 5 秒，子代理 60 秒
// info 30 分钟上限只杀 shell 作业（子代理允许继续，中断会浪费推理成本）

/** Main Session 与 Executor 的转后台阈值（毫秒） */
export const ROLE_BACKGROUND_THRESHOLD_MS = 5_000;

/** 子代理的转后台阈值（毫秒） */
export const SUBAGENT_BACKGROUND_THRESHOLD_MS = 60_000;

/** 轮次结束后后台工作的最长时间（毫秒） */
export const BACKGROUND_LIMIT_MS = 30 * 60_000;

/** 等被杀作业结束的时长（毫秒） */
export const KILL_WAIT_MS = 10_000;

/** worker 角色 */
export type BackgroundRole = 'main' | 'executor' | 'subagent';

/**
 * 取某角色的转后台阈值。
 * @param role 角色
 * @returns 阈值（毫秒）
 */
export function backgroundThreshold(role: BackgroundRole): number {
  return role === 'subagent' ? SUBAGENT_BACKGROUND_THRESHOLD_MS : ROLE_BACKGROUND_THRESHOLD_MS;
}

/**
 * 判断一次工具调用是否应转后台。
 * @param input 已运行时长与角色
 * @returns 是否转后台
 */
export function shouldBackground(input: { elapsedMs: number; role: BackgroundRole }): boolean {
  return input.elapsedMs >= backgroundThreshold(input.role);
}

/** 后台工作的种类 */
export type BackgroundWorkKind = 'shell' | 'subagent';

/** 一条后台工作 */
export interface BackgroundWork {
  /** 种类 */
  kind: BackgroundWorkKind;
  /** 标识（作业 id / 子代理 id） */
  id: string;
}

/** 判断是否仍有后台工作在跑（决定保持 working 还是报 waiting） */
export function hasRunningWork(work: readonly BackgroundWork[]): boolean {
  return work.length > 0;
}

/** 30 分钟上限的处置结果 */
export interface LimitOutcome {
  /** 应被杀的 shell 作业 id */
  killShell: string[];
  /** 仍在运行的子代理 id（允许继续） */
  liveSubagents: string[];
  /** 摘要（报 waiting 时带上） */
  summary: string;
  /** 是否达到上限 */
  reached: boolean;
}

/**
 * 判断轮次结束后是否已超过后台时长上限，并给出处置。
 * @param input 后台工作与已过时长
 * @returns 处置结果
 */
export function backgroundLimitOutcome(input: {
  work: readonly BackgroundWork[];
  elapsedMs: number;
}): LimitOutcome {
  const { work, elapsedMs } = input;
  if (elapsedMs < BACKGROUND_LIMIT_MS || work.length === 0) {
    return { killShell: [], liveSubagents: [], summary: '', reached: false };
  }
  const killShell = work.filter((item) => item.kind === 'shell').map((item) => item.id);
  const liveSubagents = work.filter((item) => item.kind === 'subagent').map((item) => item.id);
  const minutes = BACKGROUND_LIMIT_MS / 60_000;
  const parts: string[] = [`Background work ran ${minutes} minutes after the worker's turn ended.`];
  if (killShell.length) {
    parts.push(`Shell jobs were killed: ${killShell.join(', ')}.`);
  }
  if (liveSubagents.length) {
    parts.push(`Subagents still run: ${liveSubagents.join(', ')}.`);
  }
  return { killShell, liveSubagents, summary: parts.join(' '), reached: true };
}

/** 交接状态（ready / 提问 / blocked / failed） */
export type HandoffState = 'ready' | 'attention' | 'blocked' | 'failed';

/**
 * 判断是否已交接给人。
 * @param input 当前状态
 * @returns 是否交接
 */
export function isHandedOff(input: {
  hasAttention: boolean;
  reportState?: string;
}): boolean {
  if (input.hasAttention) {
    return true;
  }
  return (
    input.reportState === 'ready' ||
    input.reportState === 'blocked' ||
    input.reportState === 'failed'
  );
}

/**
 * 交接给人时的后台工作处置：立即释放槽位，子代理停止，shell 作业可继续。
 * @param work 后台工作
 * @returns 应停止的子代理与可继续的 shell 作业
 */
export function handoffDisposition(work: readonly BackgroundWork[]): {
  stopSubagents: string[];
  keepShell: string[];
} {
  return {
    stopSubagents: work.filter((item) => item.kind === 'subagent').map((item) => item.id),
    keepShell: work.filter((item) => item.kind === 'shell').map((item) => item.id),
  };
}

/**
 * 判断轮次结束后应收敛为哪种状态。
 * info 有后台工作时保持 working（不报 waiting）；否则报 waiting
 * @param input 后台工作与交接状态
 * @returns 应报的报告状态
 */
export function turnEndState(input: {
  work: readonly BackgroundWork[];
  handedOff: boolean;
}): 'waiting' | 'working' {
  // info 已交接给人：槽位已释放，不再保持 working
  if (input.handedOff) {
    return 'waiting';
  }
  return hasRunningWork(input.work) ? 'working' : 'waiting';
}
