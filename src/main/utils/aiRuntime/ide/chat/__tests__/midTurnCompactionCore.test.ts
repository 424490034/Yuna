/**
 * midTurnCompactionCore 测试 — 轮内压缩选段（只摘要可安全转写的纯文本段）。
 */
import {
  MID_TURN_COMPACT_KEEP_RECENT,
  MID_TURN_COMPACT_MIN_CHARS,
  selectMidTurnCompactionRange,
} from '../midTurnCompactionCore';

describe('midTurnCompactionCore 轮内压缩选段', () => {
  it('选取最旧的连续纯文本段（遇工具消息截断）', () => {
    const messages = [
      { role: 'user' as const, textLength: 1200 },
      { role: 'assistant' as const, textLength: 800 },
      { role: 'tool' as const, textLength: 400 },
      ...Array.from({ length: 9 }, () => ({ role: 'user' as const, textLength: 100 })),
    ];
    const selection = selectMidTurnCompactionRange(messages);
    expect(selection).not.toBeNull();
    expect(selection?.startIndex).toBe(0);
    expect(selection?.endIndex).toBe(1);
  });

  it('遇到工具消息即截断选段', () => {
    const messages = [
      { role: 'tool' as const, textLength: 100 },
      { role: 'user' as const, textLength: 1200 },
    ];
    const selection = selectMidTurnCompactionRange(messages);
    expect(selection).toBeNull();
  });

  it('最旧消息含工具调用时不选段（不可跨越工具配对边界）', () => {
    const messages = [
      { role: 'assistant' as const, textLength: 1500, hasToolCall: true },
      { role: 'user' as const, textLength: 1500 },
      ...Array.from({ length: 9 }, () => ({ role: 'user' as const, textLength: 100 })),
    ];
    expect(selectMidTurnCompactionRange(messages)).toBeNull();
  });

  it('最近保留区内的消息不参与摘要', () => {
    const messages = [
      { role: 'user' as const, textLength: 1200 },
      { role: 'user' as const, textLength: 1200 },
      { role: 'user' as const, textLength: 1200 },
    ];
    const selection = selectMidTurnCompactionRange(messages, { keepRecent: 2 });
    expect(selection).toBeNull();
  });

  it('收益不足（字符数过小）不压缩', () => {
    const messages = [{ role: 'user' as const, textLength: 10 }];
    expect(selectMidTurnCompactionRange(messages)).toBeNull();
  });

  it('常量与设计一致（保留 8 条 / 最少 2000 字符）', () => {
    expect(MID_TURN_COMPACT_KEEP_RECENT).toBe(8);
    expect(MID_TURN_COMPACT_MIN_CHARS).toBe(2_000);
  });

  it('空消息列表不压缩', () => {
    expect(selectMidTurnCompactionRange([])).toBeNull();
  });
});
