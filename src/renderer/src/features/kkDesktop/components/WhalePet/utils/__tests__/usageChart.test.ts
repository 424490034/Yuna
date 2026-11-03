import { buildTrendPoints, toPolylinePoints } from '../usageChart';

describe('usageChart', () => {
  /** 绘图区（左 44、上 24、宽 500、高 268） */
  const plot = { left: 44, top: 24, width: 500, height: 268, max: 100 };

  it('空数据返回空点集', () => {
    expect(buildTrendPoints([], plot)).toEqual([]);
  });

  it('折线横坐标取桶中心并按比例换算 Y 坐标', () => {
    const points = buildTrendPoints([0, 50, 100], plot);
    [44 + 500 / 6, 44 + 250, 44 + 500 * (5 / 6)].forEach((x, index) => {
      expect(points[index].x).toBeCloseTo(x);
    });
    [24 + 268, 24 + 134, 24].forEach((y, index) => {
      expect(points[index].y).toBeCloseTo(y);
    });
  });

  it('超过 Y 轴上限的数值夹取到绘图区顶部', () => {
    const points = buildTrendPoints([200], plot);
    expect(points[0].y).toBe(plot.top);
    expect(points[0].value).toBe(200);
  });

  it('polyline 字符串按点顺序拼接', () => {
    expect(toPolylinePoints(buildTrendPoints([0, 100], plot))).toBe('169,292 419,24');
  });
});
