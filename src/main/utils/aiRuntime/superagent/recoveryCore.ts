// info 失败与恢复：四层处理的核心判定（纯函数）
// info ① 瞬态重试上限 ② 受阻后停自动投递 ③ 重启恢复的「已读」精确语义 ④ Source 失败保留重读
// info 「已读」= 被某个 step 认领且已进入历史；被 cancel/error 打断而未入历史的不算

import type { Ticket, TicketInput } from './ticketCore';

/** 瞬态重试上限（launch 三次、worker 轮次三次） */
export const TRANSIENT_TRIES = 3;

/** worker 轮次失败后的退避阶梯（毫秒） */
export const TURN_RETRY_BACKOFF_MS = [15_000, 30_000, 60_000] as const;

/**
 * 判断工单是否已停止接收自动输入。
 * info 从存储的报告与输入推算得出，重启后自动保持，无需额外持久化
 * @param ticket 工单
 * @returns 是否受阻
 */
export function refusesAutomaticInput(ticket: Ticket): boolean {
  const latest = ticket.assignments.at(-1);
  const state = latest?.report?.state;
  if (state !== 'blocked' && state !== 'failed') {
    return false;
  }
  // info 人其后发过非上下文消息即视为已解除
  const reportAt = latest?.report?.at ?? '';
  return !ticket.inputs.some(
    (input) => input.kind === 'trigger' && input.human && !input.context && input.at > reportAt,
  );
}

/**
 * 判断某条输入是否为自动输入（机器人/CI 消息或主会注记）。
 * @param input 输入
 * @returns 是否自动
 */
export function isAutomaticInput(input: TicketInput | undefined): boolean {
  if (!input) {
    return false;
  }
  return input.kind === 'note' || (input.kind === 'trigger' && !input.human);
}

/**
 * 判断一条 Trigger 输入是否已被 worker 读入历史。
 * info 三种情形：明确记录 readAt、未记录视为未读、被 cancel 打断前认领但未入历史视为未读
 * @param input Trigger 输入
 * @returns 是否已读
 */
export function wasRead(input: Extract<TicketInput, { kind: 'trigger' }>): boolean {
  // info readAt === null 表示已投递但尚未进入历史
  if (input.readAt === null) {
    return false;
  }
  if (input.readAt === undefined) {
    return false;
  }
  return Boolean(input.readAt);
}

/**
 * 计算重启后应重新投递的输入 id。
 * info 只重投「投递过但未被读走」的输入；已读的不重投（否则模型看到重复）
 * @param ticket 工单
 * @returns 需重投的输入 id
 */
export function redeliverableInputs(ticket: Ticket): string[] {
  const result: string[] = [];
  for (const inputId of ticket.undelivered) {
    const input = ticket.inputs.find((item) => item.id === inputId);
    if (!input) {
      continue;
    }
    if (input.kind === 'trigger' && wasRead(input)) {
      // info 已读却仍在等待列表：数据不一致，不重投以免重复
      continue;
    }
    // info 受阻的工单不自动投递自动输入
    if (refusesAutomaticInput(ticket) && isAutomaticInput(input)) {
      continue;
    }
    result.push(inputId);
  }
  return result;
}

/**
 * 取 worker 轮次失败后的退避时长。
 * @param attempt 第几次重试（从 1 开始）
 * @returns 退避毫秒；超出上限返回 undefined（不再重试）
 */
export function turnRetryDelay(attempt: number): number | undefined {
  if (attempt < 1 || attempt > TRANSIENT_TRIES) {
    return undefined;
  }
  return TURN_RETRY_BACKOFF_MS[attempt - 1];
}

/** 重启恢复提示（对 worker 说的话） */
export const RESTART_RECOVERY_NOTE =
  'The host restarted during this ticket. Inspect the current worktree, git history and the source state before continuing. Do not repeat an already completed external operation. Finish the original assignment and report its status.';

/** 重启恢复的工单处置 */
export type RestartDisposition = 'restart' | 'keep' | 'skip';

/**
 * 判断重启后某工单的处置。
 * info 正在执行却被中断 → 带恢复提示重启；已报过终态且无新输入 → 保留 Session 不重启
 * @param input 工单与是否有未读输入
 * @returns 处置
 */
export function restartDisposition(input: {
  ticket: Ticket;
  hasUnread: boolean;
}): RestartDisposition {
  const { ticket, hasUnread } = input;
  if (ticket.ended) {
    return 'skip';
  }
  const latest = ticket.assignments.at(-1);
  if (!latest || latest.state === 'ended') {
    return 'skip';
  }
  const state = latest.report?.state;
  // info 已报终态且无新输入：保留会话，不重启（避免重复工作）
  if ((state === 'waiting' || state === 'ready' || state === 'blocked' || state === 'failed') && !hasUnread) {
    return 'keep';
  }
  return 'restart';
}

/**
 * 判断某工单是否需要重启恢复。
 * @param ticket 工单
 * @returns 是否需要带提示重启
 */
export function needsRestart(ticket: Ticket): boolean {
  return restartDisposition({ ticket, hasUnread: redeliverableInputs(ticket).length > 0 }) === 'restart';
}

/** Source 失败的处置 */
export interface SourceFailure {
  /** 是否保留在 Thread 上等下次轮询 */
  keepOnThread: boolean;
  /** 是否影响工单 */
  affectsTickets: boolean;
}

/**
 * 判断 Source 失败的处置：保留在 Thread 上，下次轮询重读，不影响已建工单。
 * @returns 处置
 */
export function sourceFailureDisposition(): SourceFailure {
  return { keepOnThread: true, affectsTickets: false };
}
