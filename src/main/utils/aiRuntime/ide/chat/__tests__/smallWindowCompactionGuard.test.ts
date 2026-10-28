/**
 * 小窗压缩冷却护栏测试 — 压缩刚完成冷却期内抑制、冷却期后恢复、非小窗/无记录不干预
 */
import {
  SMALL_COMPACT_WINDOW_MAX_TOKENS,
  SMALL_WINDOW_COMPACTION_COOLDOWN_MS,
  shouldSuppressSmallWindowCompaction,
} from '../compactionGuardCore';

/** 护栏判定基准入参：32k 小窗、压缩刚完成（now = lastCompactAt） */
const BASE = {
  windowTokens: 32_000,
  lastCompactAt: 1_000_000,
  now: 1_000_000,
};

describe('shouldSuppressSmallWindowCompaction', () => {
  it('小窗模型压缩刚完成 → 立即再评估判为抑制（不重复触发）', () => {
    expect(shouldSuppressSmallWindowCompaction(BASE)).toBe(true);
  });

  it('冷却期内任意时刻仍抑制', () => {
    const input = {
      ...BASE,
      now: BASE.lastCompactAt + SMALL_WINDOW_COMPACTION_COOLDOWN_MS - 1,
    };
    expect(shouldSuppressSmallWindowCompaction(input)).toBe(true);
  });

  it('冷却期过后恢复触发', () => {
    const input = {
      ...BASE,
      now: BASE.lastCompactAt + SMALL_WINDOW_COMPACTION_COOLDOWN_MS,
    };
    expect(shouldSuppressSmallWindowCompaction(input)).toBe(false);
  });

  it('窗口恰在护栏上限（含边界）启用护栏', () => {
    const input = { ...BASE, windowTokens: SMALL_COMPACT_WINDOW_MAX_TOKENS };
    expect(shouldSuppressSmallWindowCompaction(input)).toBe(true);
  });

  it('超出护栏窗口上限的大窗模型不启用', () => {
    const input = { ...BASE, windowTokens: SMALL_COMPACT_WINDOW_MAX_TOKENS + 1 };
    expect(shouldSuppressSmallWindowCompaction(input)).toBe(false);
  });

  it('窗口未知（非正数）不启用', () => {
    const input = { ...BASE, windowTokens: 0 };
    expect(shouldSuppressSmallWindowCompaction(input)).toBe(false);
  });

  it('无压缩记录（lastCompactAt 非正数）不启用', () => {
    const input = { ...BASE, lastCompactAt: 0 };
    expect(shouldSuppressSmallWindowCompaction(input)).toBe(false);
  });

  it('自定义冷却时长生效', () => {
    const expired = { ...BASE, cooldownMs: 5_000, now: BASE.lastCompactAt + 5_000 };
    const within = { ...BASE, cooldownMs: 5_000, now: BASE.lastCompactAt + 4_999 };
    expect(shouldSuppressSmallWindowCompaction(expired)).toBe(false);
    expect(shouldSuppressSmallWindowCompaction(within)).toBe(true);
  });
});
