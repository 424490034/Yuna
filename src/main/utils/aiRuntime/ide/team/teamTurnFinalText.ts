/**
 * @file 团队轮次 assistant 终态文本兜底
 * info 团队编排正常路径会把 lead 汇总作为 onFinish 文本；中止/空产出路径可能为空，
 * info 此时回落持久化记录里的 finalSummary/leaderMessage，避免历史里整轮只剩用户消息。
 */

/** 空产出兜底文案 */
export const TEAM_TURN_EMPTY_FINAL_TEXT = '（专家团本轮未产生可展示的输出。）';

/** 团队轮次快照兜底数据源（只取文本字段） */
export type TeamTurnFinalSnapshot = {
  finalSummary?: unknown;
  leaderMessage?: unknown;
} | null;

/**
 * 解析团队轮次最终落库文本
 * @param finalText 编排器回调传入的文本
 * @param snapshot 持久化团队轮次快照（可空）
 * @returns 非空终态文本（永不为空）
 */
export function resolveTeamTurnFinalText(
  finalText: string,
  snapshot: TeamTurnFinalSnapshot,
): string {
  const direct = typeof finalText === 'string' ? finalText.trim() : '';
  if (direct) {
    return direct;
  }
  const finalSummary = typeof snapshot?.finalSummary === 'string' ? snapshot.finalSummary.trim() : '';
  if (finalSummary) {
    return finalSummary;
  }
  const leaderMessage = typeof snapshot?.leaderMessage === 'string' ? snapshot.leaderMessage.trim() : '';
  if (leaderMessage) {
    return leaderMessage;
  }
  return TEAM_TURN_EMPTY_FINAL_TEXT;
}
