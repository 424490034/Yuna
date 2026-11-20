/**
 * ephemeralTurnBudget 测试 — 旁路轮预算参数面（maxTokens / minimizeEffort / maxContextBytes）
 */
import {
  assertEphemeralContextWithinBudget,
  resolveEphemeralEffortThinkingLevel,
  resolveEphemeralMaxOutputTokens,
  resolveEphemeralTurnBudget,
} from '../ephemeralTurnBudget';

describe('resolveEphemeralTurnBudget', () => {
  it('未设置相关键时返回空预算（零行为变更）', () => {
    expect(resolveEphemeralTurnBudget({})).toEqual({});
    expect(resolveEphemeralTurnBudget({ maxToolRounds: 50 })).toEqual({});
  });

  it('解析合法的三个预算键', () => {
    expect(
      resolveEphemeralTurnBudget({
        asideTurnMaxTokens: 2048,
        asideTurnMaxContextBytes: 1024 * 1024,
        asideTurnMinimizeEffort: true,
      }),
    ).toEqual({ maxTokens: 2048, maxContextBytes: 1024 * 1024, minimizeEffort: true });
  });

  it('非法值一律忽略（负数/非整数/非数值/非布尔）', () => {
    expect(
      resolveEphemeralTurnBudget({
        asideTurnMaxTokens: -1,
        asideTurnMaxContextBytes: 1.5,
        asideTurnMinimizeEffort: 'yes',
      }),
    ).toEqual({});
    expect(
      resolveEphemeralTurnBudget({
        asideTurnMaxTokens: '2048',
        asideTurnMaxContextBytes: 0,
        asideTurnMinimizeEffort: 1,
      }),
    ).toEqual({});
  });
});

describe('assertEphemeralContextWithinBudget', () => {
  it('未超限放行', () => {
    const verdict = assertEphemeralContextWithinBudget({
      systemText: 'system',
      messages: [{ role: 'user', content: 'hello' }],
      maxContextBytes: 1024,
    });
    expect(verdict.ok).toBe(true);
  });

  it('超限拒绝并给出字节事实（推理前拦截）', () => {
    const verdict = assertEphemeralContextWithinBudget({
      systemText: 'x'.repeat(64),
      messages: [{ role: 'user', content: 'y'.repeat(64) }],
      maxContextBytes: 16,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.actualBytes).toBeGreaterThan(16);
      expect(verdict.reason).toContain('maxContextBytes');
    }
  });

  it('按 UTF-8 字节计量（多字节字符不低估）', () => {
    // 自校准：先取 5 个中文（15 UTF-8 字节）的实际计量值，再取等值上限与超限上限
    const measured = assertEphemeralContextWithinBudget({
      systemText: '',
      messages: [{ role: 'user', content: '中'.repeat(5) }],
      maxContextBytes: Number.MAX_SAFE_INTEGER,
    });
    expect(measured.ok).toBe(true);
    if (!measured.ok) {
      return;
    }
    const atBoundary = assertEphemeralContextWithinBudget({
      systemText: '',
      messages: [{ role: 'user', content: '中'.repeat(5) }],
      maxContextBytes: measured.actualBytes,
    });
    expect(atBoundary.ok).toBe(true);
    const overBoundary = assertEphemeralContextWithinBudget({
      systemText: '',
      messages: [{ role: 'user', content: `${'中'.repeat(5)}!` }],
      maxContextBytes: measured.actualBytes,
    });
    expect(overBoundary.ok).toBe(false);
  });
});

describe('resolveEphemeralMaxOutputTokens', () => {
  it('无预算上限时透传原值', () => {
    expect(resolveEphemeralMaxOutputTokens({ configured: 4096 })).toBe(4096);
    expect(resolveEphemeralMaxOutputTokens({})).toBeUndefined();
  });

  it('预算上限存在时取两者较小值', () => {
    expect(resolveEphemeralMaxOutputTokens({ configured: 4096, budgetMaxTokens: 2048 })).toBe(2048);
    expect(resolveEphemeralMaxOutputTokens({ configured: 1024, budgetMaxTokens: 2048 })).toBe(1024);
  });

  it('仅预算上限时直接采用', () => {
    expect(resolveEphemeralMaxOutputTokens({ budgetMaxTokens: 2048 })).toBe(2048);
  });
});

describe('resolveEphemeralEffortThinkingLevel', () => {
  it('minimizeEffort 开启时降档为 low（每消息控制不破坏前缀缓存）', () => {
    expect(resolveEphemeralEffortThinkingLevel({ minimizeEffort: true })).toBe('low');
  });

  it('未开启或缺省时不降档', () => {
    expect(resolveEphemeralEffortThinkingLevel({})).toBeUndefined();
    expect(resolveEphemeralEffortThinkingLevel({ minimizeEffort: false })).toBeUndefined();
  });
});
