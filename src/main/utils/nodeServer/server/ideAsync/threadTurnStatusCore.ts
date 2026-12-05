// info 会话末轮状态：从真实消息终态与启动期中断恢复标记推导列表徽标状态

// info 末轮状态值域（与渲染层 ThreadInfo.turnStatus 一致）
export type ThreadTurnStatus = 'interrupted' | 'error' | 'aborted';

// info 推导所需的会话消息最小形状
export interface TurnStatusMessage {
  // info 消息角色
  role: string;
  // info 部分落盘轮终态（failed/aborted；正常轮缺省）
  status?: string;
}

/**
 * 推导会话末轮状态徽标值。
 * 末条助手消息为 aborted → 已中止；为 failed 时按启动期中断恢复标记区分中断/错误；
 * 正常结束或尚无助手消息 → 无状态（不渲染徽标）。
 *
 * @param messages 会话消息（真实落库顺序）
 * @param interrupted 该线程是否命中启动期中断恢复
 * @returns 末轮状态；无状态返回 undefined
 */
export function deriveThreadTurnStatus(
  messages: readonly TurnStatusMessage[],
  interrupted: boolean,
): ThreadTurnStatus | undefined {
  const last = messages[messages.length - 1];
  // info 尾部为用户消息表示新一轮等待回复，不复用上一轮旧状态
  if (!last || last.role !== 'assistant') {
    return undefined;
  }
  if (last.status === 'aborted') {
    return 'aborted';
  }
  if (last.status === 'failed') {
    return interrupted ? 'interrupted' : 'error';
  }
  return undefined;
}
