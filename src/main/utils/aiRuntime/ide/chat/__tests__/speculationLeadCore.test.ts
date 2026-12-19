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
  resolveSpeculationMethod,
  shouldArmSpeculation,
} from '../speculationLeadCore';

/** 按窗口解析压缩触发阈值（与触发链同口径口径） */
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

describe('三档窗口派生', () => {
  it('32k 窗口：floor 生效', () => {
    const threshold = thresholdOf(32_000);
    expect(resolveSpeculationLeadTokens(threshold)).toBe(SPECULATION_LEAD_MIN_TOKENS);
    // info 投机带起点 = 阈值 − floor（约阈值 50%~60%）
    const armedPoint = threshold - SPECULATION_LEAD_MIN_TOKENS;
    expect(isSpeculationArmed(armedPoint, threshold)).toBe(true);
    expect(isSpeculationArmed(armedPoint - 1, threshold)).toBe(false);
  });

  it('200k 常规窗口：按比例派生，就绪点近似旧固定 0.8 行为', () => {
    const threshold = thresholdOf(200_000);
    const lead = Math.floor(threshold * SPECULATION_LEAD_FRACTION);
    expect(resolveSpeculationLeadTokens(threshold)).toBe(lead);
    const ratio = (threshold - lead) / threshold;
    expect(ratio).toBeGreaterThanOrEqual(0.8);
    expect(ratio).toBeLessThan(0.9);
  });

  it('1M 窗口：cap 生效', () => {
    const threshold = thresholdOf(1_000_000);
    expect(resolveSpeculationLeadTokens(threshold)).toBe(SPECULATION_LEAD_MAX_TOKENS);
    const armedPoint = threshold - SPECULATION_LEAD_MAX_TOKENS;
    expect(isSpeculationArmed(armedPoint, threshold)).toBe(true);
    expect(isSpeculationArmed(armedPoint - 1, threshold)).toBe(false);
  });
});

describe('resolveSpeculationMethod', () => {
  it('首个可用方法为本地方法时不投机（不产生额外真实请求）', () => {
    expect(resolveSpeculationMethod(['snapcompact', 'handoff', 'soft'])).toBeUndefined();
    expect(resolveSpeculationMethod(['shake', 'soft'])).toBeUndefined();
  });

  it('首个可用方法需要 LLM 摘要时返回该方法', () => {
    expect(resolveSpeculationMethod(['remote', 'snapcompact'])).toBe('remote');
    expect(resolveSpeculationMethod(['handoff', 'soft'])).toBe('handoff');
    expect(resolveSpeculationMethod(['soft'])).toBe('soft');
  });

  it('原生压缩不可用时跳过 remote，继续看后续方法', () => {
    expect(
      resolveSpeculationMethod(['remote', 'snapcompact', 'soft'], { remoteAvailable: false }),
    ).toBeUndefined();
    expect(resolveSpeculationMethod(['remote', 'soft'], { remoteAvailable: false })).toBe('soft');
  });

  it('空方法顺序不投机', () => {
    expect(resolveSpeculationMethod([])).toBeUndefined();
  });
});

describe('shouldArmSpeculation', () => {
  it('本地方法优先时即便进入投机带也不触发', () => {
    const threshold = thresholdOf(200_000);
    expect(
      shouldArmSpeculation({
        usedTokens: threshold,
        thresholdTokens: threshold,
        methods: ['snapcompact', 'soft'],
      }),
    ).toBe(false);
  });

  it('LLM 方法优先且进入投机带时触发', () => {
    const threshold = thresholdOf(200_000);
    expect(
      shouldArmSpeculation({
        usedTokens: threshold - 1,
        thresholdTokens: threshold,
        methods: ['soft'],
      }),
    ).toBe(true);
  });

  it('未进入投机带时不触发', () => {
    const threshold = thresholdOf(200_000);
    expect(
      shouldArmSpeculation({
        usedTokens: threshold - resolveSpeculationLeadTokens(threshold) - 1,
        thresholdTokens: threshold,
        methods: ['soft'],
      }),
    ).toBe(false);
  });

  it('原生不可用且后续为本地方法时不触发', () => {
    const threshold = thresholdOf(200_000);
    expect(
      shouldArmSpeculation({
        usedTokens: threshold,
        thresholdTokens: threshold,
        methods: ['remote', 'snapcompact'],
        remoteAvailable: false,
      }),
    ).toBe(false);
  });
});

describe('不投机超窗预判（speculation 前置 context overrun）', () => {
  it('本请求已超窗时不触发投机', () => {
    const threshold = 200_000;
    expect(
      shouldArmSpeculation({
        usedTokens: threshold,
        thresholdTokens: threshold,
        methods: ['soft'],
        contextWindowTokens: threshold,
        outputTokens: 8_000,
      }),
    ).toBe(false);
  });

  it('窗口内仍按投机带正常触发', () => {
    const threshold = 200_000;
    expect(
      shouldArmSpeculation({
        usedTokens: threshold,
        thresholdTokens: threshold,
        methods: ['soft'],
        contextWindowTokens: 400_000,
        outputTokens: 8_000,
      }),
    ).toBe(true);
  });
});
