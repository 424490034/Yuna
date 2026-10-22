/**
 * 校准层单测
 *
 * 覆盖：冷启动不高估、样本采集与系数更新、系数夹取、锚点增量估算。
 */
import {
  estimateAnchoredTokens,
  estimateCalibratedTokens,
  recordCalibrationSample,
  resetCalibrationBuckets,
  resolveCalibrationBucket,
  resolveCalibrationFactor,
} from '../calibrationCore';

/** 每个用例后清空校准桶，避免跨用例污染 */
beforeEach(() => {
  resetCalibrationBuckets();
});

describe('校准层 · 冷启动', () => {
  it('无样本时系数为 1.0（不做乐观假设）', () => {
    expect(resolveCalibrationFactor('model-x')).toBe(1);
    expect(resolveCalibrationBucket('model-x').samples).toBe(0);
  });

  it('冷启动估算不高于字符级上界口径', () => {
    const tokens = estimateCalibratedTokens(['a'.repeat(400)], 'model-x', 1);
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThanOrEqual(400 / 4 + 16 + 1);
  });
});

describe('校准层 · 样本采集', () => {
  it('采集样本后系数向实测方向修正', () => {
    recordCalibrationSample({ modelId: 'm1', estimatedTokens: 100, measuredTokens: 200 });
    const bucket = resolveCalibrationBucket('m1');
    expect(bucket.samples).toBe(1);
    // info 实测是估算的两倍 → 本地低估 → 每 token 对应更少字符 → 后续估算放大
    expect(bucket.charsPerToken).toBeLessThan(4);
    expect(resolveCalibrationFactor('m1')).toBeGreaterThan(1);
  });

  it('非法样本被忽略', () => {
    recordCalibrationSample({ modelId: 'm2', estimatedTokens: 0, measuredTokens: 100 });
    recordCalibrationSample({ modelId: 'm2', estimatedTokens: 100, measuredTokens: 0 });
    recordCalibrationSample({ modelId: '', estimatedTokens: 10, measuredTokens: 10 });
    expect(resolveCalibrationBucket('m2').samples).toBe(0);
  });

  it('系数被夹在允许区间内', () => {
    for (let index = 0; index < 5; index += 1) {
      recordCalibrationSample({ modelId: 'm3', estimatedTokens: 10, measuredTokens: 100000 });
    }
    const bucket = resolveCalibrationBucket('m3');
    expect(bucket.charsPerToken).toBeGreaterThanOrEqual(2);
    expect(bucket.charsPerToken).toBeLessThanOrEqual(8);
  });

  it('不同模型分桶互不影响', () => {
    recordCalibrationSample({ modelId: 'a', estimatedTokens: 100, measuredTokens: 200 });
    expect(resolveCalibrationBucket('b').samples).toBe(0);
  });
});

describe('校准层 · 锚点增量估算', () => {
  it('锚定段用实测值，尾段用本地估算', () => {
    const anchored = estimateAnchoredTokens(1000, ['x'.repeat(400)], 'm', 1);
    expect(anchored).toBeGreaterThan(1000);
    expect(anchored).toBeLessThan(1000 + 200);
  });

  it('锚点值非法时按 0 处理', () => {
    const anchored = estimateAnchoredTokens(Number.NaN, ['x'.repeat(400)], 'm', 0);
    expect(anchored).toBeGreaterThan(0);
  });
});
