/**
 * 无头渠道历史窗口裁剪（纯函数）。
 *
 * 渠道可按线程指定「最近 N 轮」历史窗口，仅影响本轮送入模型的历史，
 * 不改动线程快照落库内容。轮次以 user 消息为边界，0 轮表示只保留本轮。
 */

/** 历史条目最小形状（仅消费角色字段） */
export interface HistoryWindowItem {
  /** 角色（user 为轮次边界） */
  role: string;
}

/**
 * 按轮次裁剪历史（保留最近 rounds 轮）
 * @param history 完整历史（按时间升序）
 * @param rounds 轮数（undefined/非法值原样返回；0=只保留本轮，即最后一个 user 起）
 * @returns 裁剪后的历史
 */
export function trimHistoryByRounds<T extends HistoryWindowItem>(
  history: readonly T[],
  rounds: number | undefined,
): T[] {
  if (typeof rounds !== 'number' || !Number.isFinite(rounds)) {
    return [...history];
  }
  /** 归一化轮数（负数按 0 处理） */
  const windowRounds = Math.max(0, Math.trunc(rounds));
  /** 用户轮下标（轮边界） */
  const userIndices = history
    .map((item, index) => (item.role === 'user' ? index : -1))
    .filter((index) => index >= 0);
  if (userIndices.length === 0) {
    return [];
  }
  // info 0 轮只保留本轮：从最后一个 user 起，模型不看任何历史轮
  if (windowRounds === 0) {
    return history.slice(userIndices[userIndices.length - 1]);
  }
  if (windowRounds >= userIndices.length) {
    return [...history];
  }
  /** 窗口起点（倒数第 windowRounds 个用户轮） */
  const start = userIndices[userIndices.length - windowRounds];
  return history.slice(start);
}
