import type { Aria2TaskSpeedSample } from '../../../../../../../../../../main/utils/aria2/types/monitor';
import {
  buildActivityChart,
  sliceActivitySamples,
} from '../activity';

/**
 * 创建速度采样
 * @param downloadSpeed 下载速度
 * @param uploadSpeed 上传速度
 * @param createTime 采样时间
 * @returns 采样点
 */
const createSample = (
  downloadSpeed: number,
  uploadSpeed: number,
  createTime = 0,
): Aria2TaskSpeedSample => ({
  createTime,
  downloadSpeed,
  uploadSpeed,
  completedLength: 0,
  totalLength: 0,
});

describe('Inspector activity chart utils', () => {
  it('按范围裁剪采样并保留末尾数据', () => {
    const samples = Array.from({ length: 100 }, (_, index) =>
      createSample(index, index),
    );

    expect(sliceActivitySamples(samples, 'recent')).toHaveLength(30);
    expect(sliceActivitySamples(samples, 'medium')).toHaveLength(60);
    expect(sliceActivitySamples(samples, 'all')).toBe(samples);
    expect(sliceActivitySamples(samples, 'recent')[0]?.downloadSpeed).toBe(70);
  });

  it('计算峰值、当前值与最新采样定位', () => {
    const chart = buildActivityChart([
      createSample(100, 10, 1000),
      createSample(500, 20, 2000),
      createSample(300, 40, 3000),
    ]);

    expect(chart).not.toBeNull();
    expect(chart?.peakDownloadSpeed).toBe(500);
    expect(chart?.peakUploadSpeed).toBe(40);
    expect(chart?.currentDownloadSpeed).toBe(300);
    expect(chart?.currentUploadSpeed).toBe(40);
    expect(chart?.latestPoint.x).toBe(1000);
    expect(chart?.peakPoint.x).toBe(500);
  });

  it('单采样定位到画布中心，空采样返回空模型', () => {
    const chart = buildActivityChart([createSample(10, 5)], 1000, 300);

    expect(chart?.latestPoint.x).toBe(500);
    expect(buildActivityChart([])).toBeNull();
  });
});
