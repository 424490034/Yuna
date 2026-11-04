/**
 * compactTriggerCore 测试 — 压缩触发判定（轮内 mid-turn / 空闲 idle）。
 */
import {
  DEFAULT_IDLE_COMPACT_MS,
  isMidTurnCompactionViable,
  resolveCompactTrigger,
} from '../compactTriggerCore';

describe('compactTriggerCore 压缩触发判定', () => {
  it('未达 85% 阈值时不触发', () => {
    expect(
      resolveCompactTrigger({
        usedTokens: 800,
        thresholdTokens: 1000,
        midTurnEnabled: true,
        now: 10_000,
        lastActiveAt: 0,
        idleMs: DEFAULT_IDLE_COMPACT_MS,
      }),
    ).toBe('none');
  });

  it('达 85% 阈值且开启 mid-turn 时触发 mid-turn', () => {
    expect(
      resolveCompactTrigger({
        usedTokens: 900,
        thresholdTokens: 1000,
        midTurnEnabled: true,
        now: 10_000,
        lastActiveAt: 9_000,
        idleMs: DEFAULT_IDLE_COMPACT_MS,
      }),
    ).toBe('mid-turn');
  });

  it('mid-turn 关闭且未达空闲时长时不触发', () => {
    expect(
      resolveCompactTrigger({
        usedTokens: 900,
        thresholdTokens: 1000,
        midTurnEnabled: false,
        now: 10_000,
        lastActiveAt: 9_000,
        idleMs: DEFAULT_IDLE_COMPACT_MS,
      }),
    ).toBe('none');
  });

  it('mid-turn 关闭且已达空闲时长时触发 idle', () => {
    expect(
      resolveCompactTrigger({
        usedTokens: 900,
        thresholdTokens: 1000,
        midTurnEnabled: false,
        now: 400_000,
        lastActiveAt: 0,
        idleMs: DEFAULT_IDLE_COMPACT_MS,
      }),
    ).toBe('idle');
  });

  it('mid-turn 开启时优先于 idle', () => {
    expect(
      resolveCompactTrigger({
        usedTokens: 900,
        thresholdTokens: 1000,
        midTurnEnabled: true,
        now: 10_000,
        lastActiveAt: 0,
        idleMs: DEFAULT_IDLE_COMPACT_MS,
      }),
    ).toBe('mid-turn');
  });

  it('阈值未知时按超限处理并触发 mid-turn', () => {
    expect(
      resolveCompactTrigger({
        usedTokens: 900,
        thresholdTokens: 0,
        midTurnEnabled: true,
        now: 10_000,
        lastActiveAt: 9_000,
        idleMs: DEFAULT_IDLE_COMPACT_MS,
      }),
    ).toBe('mid-turn');
  });

  it('空闲时长缺省时使用默认空闲阈值', () => {
    expect(DEFAULT_IDLE_COMPACT_MS).toBe(300_000);
  });
});

describe('isMidTurnCompactionViable 轮内压缩可行性', () => {
  it('阈值大于不可裁前缀加保留尾部时可行', () => {
    expect(isMidTurnCompactionViable(200_000, 120_000)).toBe(true);
  });

  it('不可裁前缀加保留尾部吃满阈值时不可行', () => {
    expect(isMidTurnCompactionViable(120_000, 110_000)).toBe(false);
  });

  it('阈值非法时不可行', () => {
    expect(isMidTurnCompactionViable(Number.NaN, 0)).toBe(false);
    expect(isMidTurnCompactionViable(0, 0)).toBe(false);
  });
});
