/**
 * Session 状态类型定义和投影函数
 * 提供会话运行状态类型及投影逻辑，用于侧栏状态颜色标记
 */

/** 会话运行状态：busy（运行中）/ idle（空闲）/ unknown（未知） */
export type SessionRunState = 'busy' | 'idle' | 'unknown';

/**
 * 投影会话运行状态
 * 根据后端返回的 status 和 hasActiveRun 字段计算出 UI 展示状态
 * @param status - 后端返回的会话状态字符串
 * @param hasActiveRun - 是否有活跃的 run 在执行
 * @returns 投影后的 SessionRunState
 */
export function projectSessionRunState(
  status: string | undefined,
  hasActiveRun: boolean,
): SessionRunState {
  if (hasActiveRun) return 'busy';
  if (status === 'active' || status === 'archived') return 'idle';
  return 'unknown';
}