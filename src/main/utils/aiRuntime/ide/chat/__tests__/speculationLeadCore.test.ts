/**
 * speculationLeadCore 测试 — lead 派生（比例 + floor + cap）与投机就绪判定
 */
import { resolveModelCompactionThreshold } from '../modelCompactionThresholdCore';
import {
  SPECULATION_LEAD_FRACTION,
  SPECULATION_LEAD_MAX_TOKENS,
  SPECULATION_LEAD_MIN_TOKENS,
  isSpeculationArmed,
  resolveSpeculationLeadTokens,
} from '../speculationLeadCore';

/** 按窗口解析压缩触发阈值（与触发链同源口径） */
function thresholdOf(windowTokens: number): number {
  return resolveModelCompactionThreshold(windowTokens, 16_384).thresholdTokens;
}

describe('resolveSpeculationLeadTokens', () => {
  it('32k 窗口阈值 → floor 生效（比例派生值低于下限时取下限）', () => {
    const threshold = thresholdOf(32_000);
    expect(threshold).toBeLessThan(SPECULATION_LEAD_MIN_TOKENS / SPECULATION_LEAD_FRACTION);
    expect(resolveSpeculationLeadTokens(threshold)).toBe(SPECULATION_LEAD_MIN_TOKENS);
  });

  it('1M 窗口阈值 → cap 生效（比例派生值高于上限时取上限）', () => {
    const threshold = thresholdOf(1_000_000);
    expect(threshold).toBeGreaterThan(SPECULATION_LEAD_MAX_TOKENS / SPECULATION_LEAD_FRACTION);
    expect(resolveSpeculationLeadTokens(threshold)).toBe(SPECULATION_LEAD_MAX_TOKENS);
  });

  it('常规窗口阈值 → 按比例派生（阈值 × 0.125 向下取整）', () => {
    const threshold = thresholdOf(200_000);
    expect(resolveSpeculationLeadTokens(threshold)).toBe(
      Math.floor(threshold * SPECULATION_LEAD_FRACTION),
    );
  });

  it('派生值始终落在 [floor, cap] 区间', () => {
    const thresholds = [
      thresholdOf(32_000),
      thresholdOf(64_000),
      thresholdOf(128_000),
      thresholdOf(200_000),
      thresholdOf(512_000),
      thresholdOf(1_000_000),
    ];
    for (const threshold of thresholds) {
      const lead = resolveSpeculationLeadTokens(threshold);
      expect(lead).toBeGreaterThanOrEqual(SPECULATION_LEAD_MIN_TOKENS);
      expect(lead).toBeLessThanOrEqual(SPECULATION_LEAD_MAX_TOKENS);
    }
  });
});

describe('isSpeculationArmed', () => {
  it('常规窗口（200k 档）就绪点与旧固定 0.8 比例近似（落阈值 80%~90% 带）', () => {
    const threshold = thresholdOf(200_000);
    const armedPoint = threshold - resolveSpeculationLeadTokens(threshold);
    const ratio = armedPoint / threshold;
    expect(ratio).toBeGreaterThanOrEqual(0.8);
    expect(ratio).toBeLessThan(0.9);
    expect(isSpeculationArmed(armedPoint, threshold)).toBe(true);
    expect(isSpeculationArmed(armedPoint - 1, threshold)).toBe(false);
  });

  it('32k 窗口：floor 生效，用量进入投机带即就绪', () => {
    const threshold = thresholdOf(32_000);
    const armedPoint = threshold - SPECULATION_LEAD_MIN_TOKENS;
    expect(isSpeculationArmed(armedPoint, threshold)).toBe(true);
    expect(isSpeculationArmed(armedPoint - 1, threshold)).toBe(false);
  });

  it('阈值非正或用量非正 → 不就绪', () => {
    expect(isSpeculationArmed(100, 0)).toBe(false);
    expect(isSpeculationArmed(0, 1_000)).toBe(false);
  });
});
