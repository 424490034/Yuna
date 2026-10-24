/**
 * 上下文归因快照测试（W2.8）
 */
import {
  addThreadContextSteerTokens,
  buildThreadContextBreakdown,
  clearThreadContextSnapshot,
  readThreadContextSnapshot,
  recordThreadContextSnapshot,
} from '../contextAttributionStore';

afterEach(() => {
  clearThreadContextSnapshot('thread-1');
});

describe('上下文归因快照', () => {
  it('六类来源与窗口/缓冲/剩余', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 100, tools: 50, rules: 30, memory: 20, history: 300, steer: 10 },
      usedTokens: 510,
      contextWindow: 1000,
      bufferTokens: 100,
    });
    const breakdown = buildThreadContextBreakdown('thread-1');
    expect(breakdown).toMatchObject({
      contextWindow: 1000,
      usedTokens: 510,
      autoCompactBufferTokens: 100,
      freeTokens: 390,
    });
    expect(breakdown?.categories.map((category) => category.label)).toEqual([
      'System',
      'Tools',
      'Rules',
      'Memory',
      'History',
      'Steer',
    ]);
  });

  it('steer 增量同步累加 usedTokens', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 100,
      contextWindow: 1000,
      bufferTokens: 0,
    });
    addThreadContextSteerTokens('thread-1', 25);
    const snapshot = readThreadContextSnapshot('thread-1');
    expect(snapshot?.parts.steer).toBe(25);
    expect(snapshot?.usedTokens).toBe(125);
  });

  it('无快照返回 null', () => {
    expect(buildThreadContextBreakdown('missing')).toBeNull();
  });
});
