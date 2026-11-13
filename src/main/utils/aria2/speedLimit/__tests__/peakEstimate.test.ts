import { buildPeakEstimatePatch, computePeakFromSamples } from '../peakEstimate';

describe('peakEstimate', () => {
  it('从采样计算下载与上传峰值', () => {
    expect(
      computePeakFromSamples([
        { downloadSpeed: 100, uploadSpeed: 10 },
        { downloadSpeed: 300, uploadSpeed: 5 },
      ]),
    ).toEqual({ download: 300, upload: 10, sampleCount: 2 });
  });

  it('无样本时峰值为 0，调用方可据此拒绝估算', () => {
    expect(computePeakFromSamples([])).toEqual({
      download: 0,
      upload: 0,
      sampleCount: 0,
    });
  });

  it('构建自适应补丁并限制带宽百分比', () => {
    expect(
      buildPeakEstimatePatch(
        { download: 1000, upload: 100, sampleCount: 1 },
        150,
      ),
    ).toEqual({
      auto: {
        adaptive: {
          linkDown: 1000,
          linkUp: 100,
          headroomPercent: 100,
        },
      },
    });
  });
});
