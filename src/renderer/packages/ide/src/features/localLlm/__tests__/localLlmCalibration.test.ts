/**
 * 本地显存校准缓存读写测试。
 */
import {
  applyVramCalibration,
  buildVramCalibrationKey,
  readVramCalibration,
  writeVramCalibration,
} from '../utils/localLlmCalibration';
import type { LocalLlmEstimateResponse } from '../../../../../../../shared/localLlm/contracts';

describe('localLlmCalibration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('按模型与加载维度生成 key 并读写倍数', () => {
    const key = buildVramCalibrationKey('model-a', {
      gpuLayers: 16,
      kvCacheType: 'q8_0',
      batchSize: 512,
      cpuMoeMode: 'all',
    });
    writeVramCalibration(key, 123456);
    expect(readVramCalibration(key)).toBe(123456);
    expect(readVramCalibration('missing')).toBeNull();
    expect(
      buildVramCalibrationKey('model-a', {
        gpuLayers: 16,
        kvCacheType: 'q8_0',
        batchSize: 512,
      }),
    ).not.toBe(key);
  });

  it('用实测显存替换估算显存并重新计算 total/fits', () => {
    const estimate = {
      backend: 'cuda',
      totalBytes: 900,
      vramBytes: 600,
      ramBytes: 300,
      memoryBudgetBytes: 1000,
      fits: true,
    } as LocalLlmEstimateResponse;
    const calibrated = applyVramCalibration(estimate, 800);
    expect(calibrated).toMatchObject({
      vramBytes: 800,
      totalBytes: 1100,
      fits: false,
    });
    expect(applyVramCalibration(estimate, null)).toBe(estimate);
  });
});
