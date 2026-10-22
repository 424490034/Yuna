/**
 * 进程级暂停门 RPC 处理
 *
 * 三个动作（渲染层可调用）：
 * - `pause`：开启暂停（幂等；已暂停时返回当前态且不报错）
 * - `resume`：解除暂停并唤醒全部驻留者，返回本次暂停时长
 * - `pauseStatus`：查询暂停态与当前驻留数
 *
 * 独立文件承载，避免继续膨胀 chatRpc 大文件；chatRpc 仅做动作分发。
 */
import { agentPauseGate, type PauseHoldInfo } from '../../../aiRuntime/core/pause/agentPauseGate';

/** 暂停动作联合类型 */
export type PauseRpcAction = 'pause' | 'resume' | 'pauseStatus';

/** 暂停动作返回体 */
export interface PauseRpcResult {
  /** 是否处理成功 */
  ok: boolean;
  /** 是否处于暂停态 */
  paused: boolean;
  /** 本次暂停起始时刻（毫秒；未暂停时缺省） */
  pausedAt?: number;
  /** 本次暂停时长（毫秒；resume 动作返回） */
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

/** 判断动作是否属于暂停语义 */
export function isPauseRpcAction(action: string): action is PauseRpcAction {
  return action === 'pause' || action === 'resume' || action === 'pauseStatus';
}

/**
 * 处理暂停语义动作
 *
 * @param action 动作名（pause / resume / pauseStatus）
 * @returns 统一形状的返回体
 */
export function handlePauseRpcAction(action: PauseRpcAction): PauseRpcResult {
  if (action === 'pause') {
    const engaged = agentPauseGate.pause();
    return {
      ok: true,
      paused: true,
      pausedAt: agentPauseGate.pausedAt,
      activeHolds: agentPauseGate.activeHolds,
      ...(engaged ? {} : { error: 'already-paused' }),
    };
  }
  if (action === 'resume') {
    const durationMs = agentPauseGate.resume();
    if (durationMs === undefined) {
      return { ok: false, paused: false, activeHolds: agentPauseGate.activeHolds, error: 'not-paused' };
    }
    return { ok: true, paused: false, durationMs, activeHolds: agentPauseGate.activeHolds };
  }
  return {
    ok: true,
    paused: agentPauseGate.paused,
    ...(agentPauseGate.pausedAt === undefined ? {} : { pausedAt: agentPauseGate.pausedAt }),
    activeHolds: agentPauseGate.activeHolds,
    holds: agentPauseGate.listHolds(),
  };
}
