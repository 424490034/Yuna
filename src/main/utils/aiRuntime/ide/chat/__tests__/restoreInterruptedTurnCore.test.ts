/**
 * 中断轮恢复测试（W5.4）
 */
import {
  buildInterruptedTurnMessage,
  shouldRestoreInterruptedTurn,
  INTERRUPTED_TURN_RESTORE_WINDOW_MS,
} from '../restoreInterruptedTurnCore';

describe('shouldRestoreInterruptedTurn', () => {
  const checkpoint = { threadId: 't1', updatedAt: 1000, text: '半截产出' };

  it('窗口内且非空时恢复', () => {
    expect(
      shouldRestoreInterruptedTurn(checkpoint, {
        now: 1000 + INTERRUPTED_TURN_RESTORE_WINDOW_MS - 1,
      }),
    ).toBe(true);
  });

  it('过期或空内容不恢复', () => {
    expect(
      shouldRestoreInterruptedTurn(checkpoint, {
        now: 1000 + INTERRUPTED_TURN_RESTORE_WINDOW_MS + 1,
      }),
    ).toBe(false);
    expect(
      shouldRestoreInterruptedTurn({ threadId: 't1', updatedAt: 1000, text: ' ' }, { now: 2000 }),
    ).toBe(false);
    expect(shouldRestoreInterruptedTurn(undefined, { now: 2000 })).toBe(false);
  });

  it('开关关闭不恢复', () => {
    expect(shouldRestoreInterruptedTurn(checkpoint, { now: 2000, enabled: false })).toBe(false);
  });

  it('恢复消息标记失败并保留 partial', () => {
    const message = buildInterruptedTurnMessage(checkpoint);
    expect(message.role).toBe('assistant');
    expect(message.status).toBe('failed');
    expect(message.content).toContain('半截产出');
    expect(message.content).toContain('中断');
  });
});
