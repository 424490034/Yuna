/**
 * 中断轮恢复核心
 *
 * 口径：
 * - 进程重启后，若存在仍在窗口内、未完成的轮检查点，则恢复其 partial 产出；
 * - 恢复内容以 failed 状态落库，用户可继续对话；
 * - 过期检查点不恢复（避免旧残留混入）。
 */

/** 轮检查点 */
export interface InterruptedTurnCheckpoint {
  /** 线程 id */
  threadId: string;
  /** 最近更新时间 */
  updatedAt: number;
  /** 已产出的纯文本 */
  text: string;
  /** 结构化载荷（可选） */
  structured?: string;
}

/** 恢复配置 */
export interface RestoreInterruptedTurnOptions {
  /** 恢复窗口（毫秒，缺省 24 小时） */
  maxAgeMs?: number;
  /** 当前时间 */
  now?: number;
  /** 开关（缺省开启） */
  enabled?: boolean;
}

/** 默认恢复窗口 */
export const INTERRUPTED_TURN_RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * 判断检查点是否应恢复
 *
 * @param checkpoint 检查点（缺省返回 false）
 * @param options 配置
 * @returns 是否恢复
 */
export function shouldRestoreInterruptedTurn(
  checkpoint: InterruptedTurnCheckpoint | undefined,
  options: RestoreInterruptedTurnOptions = {},
): boolean {
  if (!checkpoint || options.enabled === false) {
    return false;
  }
  if (!checkpoint.text.trim() && !checkpoint.structured) {
    return false;
  }
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? INTERRUPTED_TURN_RESTORE_WINDOW_MS;
  return now - checkpoint.updatedAt <= maxAgeMs;
}

/**
 * 构造恢复消息（失败状态，保留 partial 产出）
 *
 * @param checkpoint 检查点
 * @returns 落库消息
 */
export function buildInterruptedTurnMessage(
  checkpoint: InterruptedTurnCheckpoint,
): { role: 'assistant'; content: string; status: 'failed' } {
  const body = checkpoint.text.trim() || '（中断轮未产出可读文本）';
  return {
    role: 'assistant',
    content: `${body}\n\n[本轮因应用退出中断，已恢复部分产出]`,
    status: 'failed',
  };
}
