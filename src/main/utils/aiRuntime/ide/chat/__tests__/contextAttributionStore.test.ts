/**
 * 上下文归因快照测试（W2.8 + A3.7 分解口径与 steer 初始计量）
 */
import { aiLogger } from '../../../../logger';
import {
  addThreadContextSteerTokens,
  buildThreadContextBreakdown,
  clearThreadContextSnapshot,
  markThreadContextSteerPending,
  readThreadContextSnapshot,
  recordThreadContextSnapshot,
} from '../contextAttributionStore';

afterEach(() => {
  clearThreadContextSnapshot('thread-1');
  jest.restoreAllMocks();
});

beforeEach(() => {
  // info 清空告警记录：electron-log mock 的 warn 为常驻 jest.fn，防跨用例累积干扰断言
  jest.mocked(aiLogger.warn).mockClear();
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

describe('分解以 usage 锚定总量为权威（A3.7）', () => {
  it('分解类目合计恒等于 usage 锚定 usedTokens', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 100, tools: 50, rules: 30, memory: 20, history: 280, steer: 0 },
      usedTokens: 640,
      contextWindow: 2000,
      bufferTokens: 100,
    });
    const breakdown = buildThreadContextBreakdown('thread-1');
    const categorySum = breakdown?.categories.reduce((sum, category) => sum + category.tokens, 0);
    expect(categorySum).toBe(640);
    expect(breakdown?.usedTokens).toBe(640);
  });

  it('分解类目占比保持本地估算相对比例', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 300, steer: 100 },
      usedTokens: 800,
      contextWindow: 2000,
      bufferTokens: 0,
    });
    const breakdown = buildThreadContextBreakdown('thread-1');
    const tokensByLabel = new Map(
      breakdown?.categories.map((category) => [category.label, category.tokens]),
    );
    expect(tokensByLabel.get('History')).toBe(600);
    expect(tokensByLabel.get('Steer')).toBe(200);
  });

  it('本地合计与 usedTokens 偏差超阈值时产出告警', () => {
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => {});
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 1000, steer: 0 },
      usedTokens: 100,
      contextWindow: 2000,
      bufferTokens: 0,
    });
    buildThreadContextBreakdown('thread-1');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('偏差超阈值');
  });

  it('偏差在阈值内不产出告警', () => {
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => {});
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 120,
      contextWindow: 2000,
      bufferTokens: 0,
    });
    buildThreadContextBreakdown('thread-1');
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('steer 初始计量收口（A3.7）', () => {
  it('入队即写入初始估算且不改 usedTokens', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 100,
      contextWindow: 1000,
      bufferTokens: 0,
    });
    markThreadContextSteerPending('thread-1', 30);
    const snapshot = readThreadContextSnapshot('thread-1');
    expect(snapshot?.parts.steer).toBe(30);
    expect(snapshot?.usedTokens).toBe(100);
  });

  it('注入吸收初始估算：不双算', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 100,
      contextWindow: 1000,
      bufferTokens: 0,
    });
    markThreadContextSteerPending('thread-1', 30);
    addThreadContextSteerTokens('thread-1', 30);
    const snapshot = readThreadContextSnapshot('thread-1');
    expect(snapshot?.parts.steer).toBe(30);
    expect(snapshot?.usedTokens).toBe(130);
  });

  it('注入实际估算大于初始估算时补差额', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 100,
      contextWindow: 1000,
      bufferTokens: 0,
    });
    markThreadContextSteerPending('thread-1', 20);
    addThreadContextSteerTokens('thread-1', 35);
    const snapshot = readThreadContextSnapshot('thread-1');
    expect(snapshot?.parts.steer).toBe(35);
    expect(snapshot?.usedTokens).toBe(135);
  });

  it('多条 steer 入队后逐条注入，初始估算按条吸收', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 100,
      contextWindow: 1000,
      bufferTokens: 0,
    });
    markThreadContextSteerPending('thread-1', 10);
    markThreadContextSteerPending('thread-1', 20);
    addThreadContextSteerTokens('thread-1', 10);
    addThreadContextSteerTokens('thread-1', 20);
    const snapshot = readThreadContextSnapshot('thread-1');
    expect(snapshot?.parts.steer).toBe(30);
    expect(snapshot?.usedTokens).toBe(130);
  });

  it('入队初始估算后分解合计仍恒等 usedTokens', () => {
    recordThreadContextSnapshot('thread-1', {
      parts: { system: 0, tools: 0, rules: 0, memory: 0, history: 100, steer: 0 },
      usedTokens: 100,
      contextWindow: 1000,
      bufferTokens: 0,
    });
    markThreadContextSteerPending('thread-1', 30);
    const breakdown = buildThreadContextBreakdown('thread-1');
    const categorySum = breakdown?.categories.reduce((sum, category) => sum + category.tokens, 0);
    expect(categorySum).toBe(100);
    expect(breakdown?.categories.find((category) => category.label === 'Steer')?.tokens).toBeGreaterThan(0);
  });
});
