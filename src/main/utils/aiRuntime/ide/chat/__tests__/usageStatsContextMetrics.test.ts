/**
 * 逐轮上下文指标回读测试 — 用量事件落账后从存储重建聚合
 */
import {
  clearIdeUsageStore,
  overrideUsageSettingReaderForTest,
  readThreadTurnContextMetrics,
  recordUsageEvent,
} from '../usageStatsService';

/** 事件时间基准（保留窗口内，避免读取侧淘汰） */
const BASE = Date.now();

beforeEach(() => {
  overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
  clearIdeUsageStore();
});

afterAll(() => {
  overrideUsageSettingReaderForTest(null);
});

describe('readThreadTurnContextMetrics', () => {
  it('回读主会话轮次的缓存读写与上下文占用', () => {
    recordUsageEvent({
      at: BASE + 1,
      modelId: 'm',
      threadId: 't1',
      purpose: 'turn',
      input: 1_000,
      output: 100,
      cacheRead: 800,
      cacheWrite: 50,
      contextTokens: 900,
      contextWindow: 2_000,
      compactLevel: 'none',
    });
    recordUsageEvent({
      at: BASE + 2,
      modelId: 'm',
      threadId: 't1',
      purpose: 'turn',
      input: 1_000,
      output: 100,
      cacheRead: 600,
      cacheWrite: 0,
      contextTokens: 1_200,
      contextWindow: 2_000,
      compactLevel: 'summary',
      preCompactTokens: 1_900,
      postCompactTokens: 1_200,
    });
    const aggregate = readThreadTurnContextMetrics('t1');
    expect(aggregate).toMatchObject({
      turns: 2,
      cacheReadTokens: 1_400,
      cacheWriteTokens: 50,
      compactedTurns: 1,
      averageCompactionFreedTokens: 700,
    });
    expect(aggregate.averageContextUsageRatio).toBeCloseTo(0.525, 4);
    expect(aggregate.peakContextUsageRatio).toBe(0.6);
  });

  it('预热/失败轮/子代理轮与其它线程不计入主会话样本', () => {
    const base = { modelId: 'm', threadId: 't2', input: 1, output: 1, cacheRead: 1 };
    recordUsageEvent({ ...base, at: BASE + 1, purpose: 'turn', contextTokens: 10, contextWindow: 100 });
    recordUsageEvent({ ...base, at: BASE + 2, purpose: 'cache-warm', contextTokens: 10, contextWindow: 100 });
    recordUsageEvent({ ...base, at: BASE + 3, purpose: 'turn-error', contextTokens: 10, contextWindow: 100 });
    recordUsageEvent({ ...base, at: BASE + 4, purpose: 'subagent', contextTokens: 10, contextWindow: 100 });
    recordUsageEvent({ ...base, at: BASE + 5, threadId: 'other', contextTokens: 10, contextWindow: 100 });
    expect(readThreadTurnContextMetrics('t2').turns).toBe(1);
  });

  it('缺少上下文字段的旧事件不参与回读', () => {
    recordUsageEvent({ at: BASE + 1, modelId: 'm', threadId: 't3', purpose: 'turn', input: 10, output: 1 });
    expect(readThreadTurnContextMetrics('t3').turns).toBe(0);
  });

  it('回读与 wire 用量一致（缓存读写不做二次换算）', () => {
    recordUsageEvent({
      at: BASE + 1,
      modelId: 'm',
      threadId: 't4',
      purpose: 'turn',
      input: 2_000,
      output: 10,
      cacheRead: 1_500,
      cacheWrite: 200,
      contextTokens: 1_700,
      contextWindow: 4_000,
    });
    const aggregate = readThreadTurnContextMetrics('t4');
    expect(aggregate.cacheReadTokens).toBe(1_500);
    expect(aggregate.cacheWriteTokens).toBe(200);
  });
});

