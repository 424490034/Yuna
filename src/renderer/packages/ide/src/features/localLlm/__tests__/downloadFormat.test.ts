/**
 * 下载剩余时间与曲线几何纯函数测试。
 */
import { buildAreaPoints, buildCurvePoints, formatDownloadEta } from '../utils/downloadFormat';

describe('downloadFormat', () => {
  it('格式化剩余秒数与异常输入', () => {
    expect(formatDownloadEta(0)).toBe('0 秒');
    expect(formatDownloadEta(45)).toBe('45 秒');
    expect(formatDownloadEta(125)).toBe('2 分 5 秒');
    expect(formatDownloadEta(120)).toBe('2 分钟');
    expect(formatDownloadEta(null)).toBe('估算中');
    expect(formatDownloadEta(-5)).toBe('估算中');
  });

  it('计算折线与面积坐标并限制在画布内', () => {
    expect(buildCurvePoints([], 100, 50)).toBe('');
    const line = buildCurvePoints([0, 50, 100], 100, 50, 100);
    expect(line).toBe('0.0,50.0 50.0,25.0 100.0,0.0');
    expect(buildCurvePoints([10], 100, 50, 20)).toBe('0,25.0 100,25.0');
    const area = buildAreaPoints([50], 100, 50, 100);
    expect(area.endsWith('100,50 0,50')).toBe(true);
  });
});
