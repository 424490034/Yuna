// info calculateContextUsage 测试 — 上下文用量汇总计算

import { calculateContextUsage } from '../contextUsageSummaryService';
import type { YuanUIMessage } from '../../../../types/message';

/** 构建测试用消息 */
function makeMessage(overrides: Partial<YuanUIMessage> = {}): YuanUIMessage {
  return {
    id: 'msg-1',
    role: 'user',
    content: 'test',
    parts: [],
    metadata: {
      stats: {
        inputTokens: 100,
        outputTokens: 50,
      },
      promptTokens: 100,
      completionTokens: 50,
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('calculateContextUsage', () => {
  it('空消息列表返回零值', () => {
    const result = calculateContextUsage([]);
    expect(result).toEqual({
      messageCount: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalTokens: 0,
      totalCacheTokens: undefined,
      totalEstimatedCost: undefined,
      contextWindowPercent: 0,
    });
  });

  it('单条消息正确计算 token 用量', () => {
    const msg = makeMessage();
    const result = calculateContextUsage([msg]);
    expect(result.messageCount).toBe(1);
    expect(result.totalInputTokens).toBe(100);
    expect(result.totalOutputTokens).toBe(50);
    expect(result.totalTokens).toBe(150);
  });

  it('多条消息累加 token 用量', () => {
    const msgs = [
      makeMessage({ id: 'msg-1', metadata: { stats: { inputTokens: 100, outputTokens: 50 } } }),
      makeMessage({ id: 'msg-2', metadata: { stats: { inputTokens: 200, outputTokens: 80 } } }),
      makeMessage({ id: 'msg-3', metadata: { stats: { inputTokens: 50, outputTokens: 20 } } }),
    ];
    const result = calculateContextUsage(msgs);
    expect(result.messageCount).toBe(3);
    expect(result.totalInputTokens).toBe(350);
    expect(result.totalOutputTokens).toBe(150);
    expect(result.totalTokens).toBe(500);
  });

  it('正确计算上下文窗口百分比', () => {
    const msg = makeMessage({ metadata: { stats: { inputTokens: 64000, outputTokens: 0 } } });
    const result = calculateContextUsage([msg], 128000);
    expect(result.contextWindowPercent).toBe(50);
  });

  it('缓存命中 token 正确累加', () => {
    const msgs = [
      makeMessage({
        id: 'msg-1',
        metadata: { stats: { inputTokens: 100, outputTokens: 50, cacheTokens: 30 } },
      }),
      makeMessage({
        id: 'msg-2',
        metadata: { stats: { inputTokens: 200, outputTokens: 80, cacheTokens: 60 } },
      }),
    ];
    const result = calculateContextUsage(msgs);
    expect(result.totalCacheTokens).toBe(90);
  });

  it('无缓存数据时 totalCacheTokens 为 undefined', () => {
    const msg = makeMessage();
    const result = calculateContextUsage([msg]);
    expect(result.totalCacheTokens).toBeUndefined();
  });

  it('估算成本正确累加', () => {
    const msgs = [
      makeMessage({
        id: 'msg-1',
        metadata: { stats: { inputTokens: 100, outputTokens: 50, estimatedCost: 0.001 } },
      }),
      makeMessage({
        id: 'msg-2',
        metadata: { stats: { inputTokens: 200, outputTokens: 80, estimatedCost: 0.002 } },
      }),
    ];
    const result = calculateContextUsage(msgs);
    expect(result.totalEstimatedCost).toBeCloseTo(0.003);
  });

  it('无 stats 时回退到 metadata 顶层字段', () => {
    // info 构建一个没有 stats 字段但有顶层 promptTokens/completionTokens 的消息
    const msg = {
      ...makeMessage(),
      metadata: { promptTokens: 300, completionTokens: 120 },
    };
    // info 删除 stats 字段（使用类型断言绕过 TS 检查）
    const metadata = msg.metadata as Record<string, unknown>;
    delete metadata.stats;
    const result = calculateContextUsage([msg]);
    expect(result.totalInputTokens).toBe(300);
    expect(result.totalOutputTokens).toBe(120);
    expect(result.totalTokens).toBe(420);
  });
});