/**
 * midTurnCompactionCore 测试 — 轮内压缩选段（user 优先、assistant 回落，绝不切 tool）。
 */
import {
  MID_TURN_COMPACT_KEEP_RECENT,
  MID_TURN_COMPACT_MIN_CHARS,
  resolveMidTurnCompactionSummary,
  selectMidTurnCompactionRange,
} from '../midTurnCompactionCore';

describe('midTurnCompactionCore 轮内压缩选段', () => {
  it('以保留区前 user 边界切分，可跨工具消息整段摘要', () => {
    const messages = [
      { role: 'user' as const, textLength: 1200 },
      { role: 'assistant' as const, textLength: 800 },
      { role: 'tool' as const, textLength: 400 },
      ...Array.from({ length: 9 }, () => ({ role: 'user' as const, textLength: 100 })),
    ];
    const selection = selectMidTurnCompactionRange(messages);
    expect(selection).not.toBeNull();
    expect(selection?.startIndex).toBe(0);
    // info 切在保留区前最后一个 user（index 3）之前，工具消息随前缀一起摘要
    expect(selection?.endIndex).toBe(2);
    expect(selection?.boundary).toBe('user');
  });

  it('工具消息开头且无可用 user 切分点时返回 null', () => {
    const messages = [
      { role: 'tool' as const, textLength: 100 },
      { role: 'user' as const, textLength: 1200 },
    ];
    expect(selectMidTurnCompactionRange(messages)).toBeNull();
  });

  it('首个 user 之后前缀不足最小字符时不选段', () => {
    const messages = [
      { role: 'assistant' as const, textLength: 1500, hasToolCall: true },
      { role: 'user' as const, textLength: 1500 },
      ...Array.from({ length: 9 }, () => ({ role: 'user' as const, textLength: 100 })),
    ];
    expect(selectMidTurnCompactionRange(messages)).toBeNull();
  });

  it('工具密集历史：切分点之前的调用与结果整组进入摘要', () => {
    const messages = [
      { role: 'user' as const, textLength: 900 },
      { role: 'assistant' as const, textLength: 900, hasToolCall: true },
      { role: 'tool' as const, textLength: 900 },
      { role: 'assistant' as const, textLength: 900, hasToolCall: true },
      { role: 'tool' as const, textLength: 900 },
      { role: 'user' as const, textLength: 900 },
      ...Array.from({ length: 8 }, () => ({ role: 'assistant' as const, textLength: 100 })),
    ];
    const selection = selectMidTurnCompactionRange(messages, { keepRecent: 4 });
    expect(selection).not.toBeNull();
    expect(selection?.endIndex).toBe(4);
    expect(selection?.boundary).toBe('user');
  });

  it('并行工具批次：单次响应多条结果整体落在切点同一侧，绝不切在工具结果处', () => {
    const messages = [
      { role: 'user' as const, textLength: 900 },
      { role: 'assistant' as const, textLength: 900, hasToolCall: true },
      { role: 'tool' as const, textLength: 900 },
      { role: 'tool' as const, textLength: 900 },
      { role: 'user' as const, textLength: 900 },
      ...Array.from({ length: 8 }, () => ({ role: 'assistant' as const, textLength: 100 })),
    ];
    const selection = selectMidTurnCompactionRange(messages, { keepRecent: 4 });
    expect(selection).not.toBeNull();
    const end = selection!.endIndex;
    // info 首个保留消息绝不是工具结果：只允许 user / assistant 处切分
    const nextRole = messages[end + 1].role;
    expect(nextRole === 'user' || nextRole === 'assistant').toBe(true);
    // info 并行批次两条结果整体同侧：要么都进摘要，要么都留在保留区
    const batchIndexes = [2, 3];
    const allSummarized = batchIndexes.every((index) => index <= end);
    const allRetained = batchIndexes.every((index) => index > end);
    expect(allSummarized || allRetained).toBe(true);
  });

  it('没有可用 user 切点时回落 assistant 边界（工具结果仍整组保留）', () => {
    const messages = [
      { role: 'user' as const, textLength: 900 },
      { role: 'assistant' as const, textLength: 900, hasToolCall: true },
      { role: 'tool' as const, textLength: 900 },
      { role: 'assistant' as const, textLength: 900, hasToolCall: true },
      { role: 'tool' as const, textLength: 900 },
      { role: 'assistant' as const, textLength: 900, hasToolCall: true },
      { role: 'tool' as const, textLength: 900 },
      ...Array.from({ length: 4 }, () => ({ role: 'assistant' as const, textLength: 100 })),
    ];
    const selection = selectMidTurnCompactionRange(messages, { keepRecent: 3 });
    expect(selection).not.toBeNull();
    expect(selection?.boundary).toBe('assistant');
    expect(selection?.endIndex).toBe(6);
  });

  it('全为助手/工具消息（无 user 段起点）返回 null', () => {
    const messages = [
      { role: 'assistant' as const, textLength: 1500 },
      ...Array.from({ length: 9 }, () => ({ role: 'tool' as const, textLength: 500 })),
    ];
    expect(selectMidTurnCompactionRange(messages)).toBeNull();
  });

  it('最近保留区内的消息不参与摘要', () => {
    const messages = [
      { role: 'user' as const, textLength: 1200 },
      { role: 'user' as const, textLength: 1200 },
      { role: 'user' as const, textLength: 1200 },
    ];
    expect(selectMidTurnCompactionRange(messages, { keepRecent: 2 })).toBeNull();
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

describe('resolveMidTurnCompactionSummary 轮内摘要产物判定', () => {
  it('完整摘要产物直接通过', () => {
    expect(resolveMidTurnCompactionSummary('完整摘要')).toBe('完整摘要');
  });

  it('摘要缺失时判为无产物（禁止原始条目拼接冒充摘要）', () => {
    expect(resolveMidTurnCompactionSummary(undefined)).toBeNull();
  });

  it('空白摘要判为无产物', () => {
    expect(resolveMidTurnCompactionSummary('  \n ')).toBeNull();
  });
});
