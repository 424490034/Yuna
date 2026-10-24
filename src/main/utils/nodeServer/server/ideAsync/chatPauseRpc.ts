/**
 * 进程级暂停门 RPC 入口
 *
 * 能力：
 * - `pause`：开启暂停（幂等，已暂停时返回当前态；持有者不一致时拒绝）
 * - `resume`：解除暂停（持有者校验）并唤醒全部驻留者
 * - `pauseStatus`：查询暂停态、持有者、驻留数与超时告警
 *
 * 该文件独立加载，避免与 chatRpc 主文件互相引用。
 */
import { aiLogger } from '../../../logger';
import { agentPauseGate, type PauseHoldInfo } from '../../../aiRuntime/core/pause/agentPauseGate';

/** 暂停操作 */
export type PauseRpcAction = 'pause' | 'resume' | 'pauseStatus';

/** 调用上下文 */
export interface PauseRpcContext {
  /** 持有者标识（窗口/入口）；缺省为系统级 */
  holder?: string;
}

/** 暂停操作返回 */
export interface PauseRpcResult {
  /** 是否成功 */
  ok: boolean;
  /** 是否处于暂停态 */
  paused: boolean;
  /** 暂停持有者 */
  holder?: string;
  /** 本次暂停起始时刻（毫秒） */
  pausedAt?: number;
  /** 已暂停时长（毫秒） */
  pausedForMs?: number;
  /** 是否超过告警阈值 */
  overdue?: boolean;
  /** 本次暂停时长（resume 返回） */
  durationMs?: number;
  /** 当前驻留中的运行数 */
  activeHolds?: number;
  /** 驻留明细 */
  holds?: PauseHoldInfo[];
  /** 失败原因 */
  error?: string;
  /** 透传字段 */
  [key: string]: unknown;
}

/** 暂停超时告警阈值（30 分钟） */
export const PAUSE_OVERDUE_MS = 30 * 60 * 1000;

/** 超时告警定时器（每个暂停会话一个） */
let overdueTimer: NodeJS.Timeout | null = null;

/** 清理超时告警定时器 */
function clearOverdueTimer(): void {
  if (overdueTimer) {
    clearTimeout(overdueTimer);
    overdueTimer = null;
  }
}

/** 安排超时告警（不阻塞进程退出） */
function scheduleOverdueTimer(pausedAt: number): void {
  clearOverdueTimer();
  overdueTimer = setTimeout(() => {
    overdueTimer = null;
    aiLogger.warn(
      `[agent-pause] 暂停已超过 ${Math.round(PAUSE_OVERDUE_MS / 60000)} 分钟，驻留 ${agentPauseGate.activeHolds} 个任务；请确认是否需要恢复`,
    );
  }, Math.max(0, PAUSE_OVERDUE_MS - (Date.now() - pausedAt)));
  overdueTimer.unref?.();
}

/** 判定动作是否为暂停操作 */
export function isPauseRpcAction(action: string): action is PauseRpcAction {
  return action === 'pause' || action === 'resume' || action === 'pauseStatus';
}

/** 组装当前状态 */
function buildStatus(): PauseRpcResult {
  const pausedForMs = agentPauseGate.pausedForMs();
  return {
    ok: true,
    paused: agentPauseGate.paused,
    ...(agentPauseGate.holder ? { holder: agentPauseGate.holder } : {}),
    ...(agentPauseGate.pausedAt === undefined ? {} : { pausedAt: agentPauseGate.pausedAt }),
    ...(agentPauseGate.paused ? { pausedForMs, overdue: pausedForMs >= PAUSE_OVERDUE_MS } : {}),
    activeHolds: agentPauseGate.activeHolds,
    holds: agentPauseGate.listHolds(),
  };
}

/**
 * 执行暂停动作
 *
 * @param action 动作（pause / resume / pauseStatus）
 * @param context 调用上下文（持有者）
 * @returns 统一形状的返回
 */
export function handlePauseRpcAction(
  action: PauseRpcAction,
  context: PauseRpcContext = {},
): PauseRpcResult {
  if (action === 'pause') {
    const existingHolder = agentPauseGate.holder;
    if (agentPauseGate.paused) {
      if (context.holder && existingHolder && context.holder !== existingHolder) {
        return { ...buildStatus(), ok: false, error: 'held-by-other' };
      }
      return { ...buildStatus(), error: 'already-paused' };
    }
    agentPauseGate.pause(context.holder);
    const pausedAt = agentPauseGate.pausedAt ?? Date.now();
    scheduleOverdueTimer(pausedAt);
    return { ...buildStatus() };
  }
  if (action === 'resume') {
    const startedAt = agentPauseGate.pausedAt;
    const result = agentPauseGate.resumeByHolder(context.holder);
    if (result === 'not-paused') {
      return { ok: false, paused: false, activeHolds: agentPauseGate.activeHolds, error: 'not-paused' };
    }
    if (result === 'holder-mismatch') {
      return { ...buildStatus(), ok: false, error: 'holder-mismatch' };
    }
    clearOverdueTimer();
    return {
      ...buildStatus(),
      ...(startedAt === undefined ? {} : { durationMs: Math.max(0, Date.now() - startedAt) }),
    };
  }
  return buildStatus();
}

/** 持有者失效时释放暂停（窗口销毁） */
export function releasePauseForHolder(holder: string): boolean {
  const released = agentPauseGate.releaseIfHolder(holder);
  if (released) {
    clearOverdueTimer();
    aiLogger.warn(`[agent-pause] 持有者 ${holder} 已销毁，强制释放暂停`);
  }
  return released;
}
