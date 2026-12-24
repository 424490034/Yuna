/**
 * 下载速度 / 剩余时间与曲线几何纯计算工具。
 */

// 格式化下载剩余时间为简短中文文案
export function formatDownloadEta(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '估算中';
  }
  const total = Math.ceil(seconds);
  if (total < 60) {
    return `${total} 秒`;
  }
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${minutes} 分钟` : `${minutes} 分 ${rest} 秒`;
}

// 计算 SVG 折线 points 属性字符串（viewBox 尺寸由参数给出）
export function buildCurvePoints(values: number[], width: number, height: number, maxY?: number): string {
  if (values.length === 0) {
    return '';
  }
  const peak = maxY && maxY > 0 ? maxY : Math.max(1, ...values);
  if (values.length === 1) {
    const y = (height - Math.min(1, Math.max(0, values[0] / peak)) * height).toFixed(1);
    return `0,${y} ${width},${y}`;
  }
  return values
    .map((value, index) => {
      const x = ((index / (values.length - 1)) * width).toFixed(1);
      const ratio = peak > 0 ? Math.min(1, Math.max(0, value / peak)) : 0;
      const y = (height - ratio * height).toFixed(1);
      return `${x},${y}`;
    })
    .join(' ');
}

// 生成闭合面积多边形 points（底部闭合）
export function buildAreaPoints(values: number[], width: number, height: number, maxY?: number): string {
  const line = buildCurvePoints(values, width, height, maxY);
  if (!line) {
    return '';
  }
  return `${line} ${width},${height} 0,${height}`;
}
