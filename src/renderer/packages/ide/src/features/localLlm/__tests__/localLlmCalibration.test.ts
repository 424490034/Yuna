/**
 * 本地显存校准缓存读写测试。
 */
import {
  buildVramCalibrationKey,
  readVramCalibration,
  writeVramCalibration,
} from '../utils/localLlmCalibration';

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
});
