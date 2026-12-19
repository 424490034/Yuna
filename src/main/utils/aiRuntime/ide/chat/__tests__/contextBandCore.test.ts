/**
 * contextBandCore 测试 — 压缩分档与阈值口径一致性。
 *
 * 覆盖：分档边界（85% / 95%）、未知窗口保守处理、阈值与共享模块同口径。
 */
import {
  COMPACT_BAND_BUDGET_RATIO,
  COMPACT_BAND_SUMMARY_RATIO,
  resolveCompactBand,
  resolveCompactReserve,
  resolveCompactThreshold,
} from '../contextBandCore';

describe('contextBandCore 压缩分档', () => {
  it('用量为 0 时不分档', () => {
    expect(resolveCompactBand(0, 1000)).toBe('none');
  });

  it('用量低于 85% 阈值时不分档', () => {
    expect(resolveCompactBand(849, 1000)).toBe('none');
  });

  it('用量达到 85% 阈值时进入 budget 档', () => {
    expect(resolveCompactBand(850, 1000)).toBe('budget');
  });

  it('用量处于 85%~95% 之间保持 budget 档', () => {
    expect(resolveCompactBand(949, 1000)).toBe('budget');
  });

  it('用量达到 95% 阈值时进入 summary 档', () => {
    expect(resolveCompactBand(950, 1000)).toBe('summary');
  });

  it('用量远超阈值时保持 summary 档', () => {
    expect(resolveCompactBand(5000, 1000)).toBe('summary');
  });

  it('阈值未知（非正数）时保守进入 summary 档', () => {
    expect(resolveCompactBand(100, 0)).toBe('summary');
    expect(resolveCompactBand(100, -1)).toBe('summary');
  });

  it('负用量按 0 处理不触发分档', () => {
    expect(resolveCompactBand(-10, 1000)).toBe('none');
  });
});

describe('contextBandCore 锚定值优先分档', () => {
  it('估算偏低而锚定抬升时按锚定值进入 summary 档', () => {
    expect(resolveCompactBand(100, 1000, 960)).toBe('summary');
  });

  it('估算偏高而锚定回落时按锚定值保持 none 档', () => {
    expect(resolveCompactBand(960, 1000, 700)).toBe('none');
  });

  it('锚定值落在 85% 边界进入 budget 档', () => {
    expect(resolveCompactBand(0, 1000, 850)).toBe('budget');
  });

  it('锚定值非正数视为无效回退既有估算路径', () => {
    expect(resolveCompactBand(960, 1000, 0)).toBe('summary');
    expect(resolveCompactBand(100, 1000, 0)).toBe('none');
  });

  it('锚定值非有限数视为无效回退既有估算路径', () => {
    expect(resolveCompactBand(100, 1000, Number.NaN)).toBe('none');
    expect(resolveCompactBand(960, 1000, Number.POSITIVE_INFINITY)).toBe('summary');
  });

  it('缺省锚定值走既有估算路径保持零漂移', () => {
    expect(resolveCompactBand(960, 1000)).toBe('summary');
    expect(resolveCompactBand(100, 1000)).toBe('none');
  });
});

describe('contextBandCore 阈值口径', () => {
  it('分档比例常量与设计一致', () => {
    expect(COMPACT_BAND_BUDGET_RATIO).toBe(0.85);
    expect(COMPACT_BAND_SUMMARY_RATIO).toBe(0.95);
  });

  it('压缩阈值与共享模块同源（200k 窗口 / 16k 输出 → 156074）', () => {
    // info 新口径：有效窗口 183616 − 预留 27542 = 156074（≈85% 窗口）
    expect(resolveCompactThreshold(200_000, 16_384)).toBe(156_074);
  });

  it('预留 token 按有效窗口 15% 与 16384 取大者', () => {
    expect(resolveCompactReserve(200_000)).toBe(30_000);
    expect(resolveCompactReserve(100_000)).toBe(16_384);
  });
});
