/** 折线数据点（SVG 坐标） */
export type TrendPoint = {
  /** 横坐标（桶中心） */
  x: number;
  /** 纵坐标 */
  y: number;
  /** 原始数值 */
  value: number;
};

/** 绘图区参数 */
export type TrendPlot = {
  /** 绘图区左边界 */
  left: number;
  /** 绘图区上边界 */
  top: number;
  /** 绘图区宽度 */
  width: number;
  /** 绘图区高度 */
  height: number;
  /** Y 轴最大值 */
  max: number;
};

/** 构建柱顶总量折线点（横坐标取桶中心，数值夹取到 0..max） */
export const buildTrendPoints = (values: number[], plot: TrendPlot): TrendPoint[] => {
  if (values.length === 0 || plot.max <= 0) {
    return [];
  }
  const step = plot.width / values.length;
  return values.map((raw, index) => {
    const value = Math.max(0, Math.min(plot.max, raw));
    return {
      x: plot.left + step * (index + 0.5),
      y: plot.top + plot.height - (value / plot.max) * plot.height,
      value: raw,
    };
  });
};

/** 将折线点转为 SVG polyline points 字符串 */
export const toPolylinePoints = (points: TrendPoint[]): string =>
  points.map((point) => `${point.x},${point.y}`).join(' ');
