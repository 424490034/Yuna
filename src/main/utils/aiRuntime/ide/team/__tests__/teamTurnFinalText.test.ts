/**
 * resolveTeamTurnFinalText 测试 — 团队轮次 assistant 终态兜底
 *
 * 覆盖：正常文本 / 空文本回落 finalSummary / 回落 leaderMessage / 全空兜底文案。
 */
import {
  resolveTeamTurnFinalText,
  TEAM_TURN_EMPTY_FINAL_TEXT,
} from '../teamTurnFinalText';

describe('resolveTeamTurnFinalText', () => {
  it('正常文本优先', () => {
    expect(resolveTeamTurnFinalText('交付完成', { finalSummary: '旧汇总' })).toBe('交付完成');
  });

  it('空文本回落 finalSummary', () => {
    expect(resolveTeamTurnFinalText('  ', { finalSummary: '最终汇总' })).toBe('最终汇总');
  });

  it('finalSummary 为空时回落 leaderMessage', () => {
    expect(resolveTeamTurnFinalText('', { leaderMessage: '团队叙事' })).toBe('团队叙事');
  });

  it('全部为空时返回兜底文案', () => {
    expect(resolveTeamTurnFinalText('', null)).toBe(TEAM_TURN_EMPTY_FINAL_TEXT);
  });
});
