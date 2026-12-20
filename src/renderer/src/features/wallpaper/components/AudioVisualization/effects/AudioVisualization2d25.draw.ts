import { mixRgb, resolveThemeColor } from '../utils/themeColor';
import { createNeonDust, type NeonDust } from './AudioVisualization2d24.draw';

// info 点阵频谱环点数量
export const RING_DOT_TOTAL = 120;
// info 强调胶囊点所在圆周比例（12/3/4:30/6/7:30/9 点方向）
const EMPHASIS_RATIOS = [0, 0.25, 0.375, 0.5, 0.625, 0.75];
// info 圆周角常量
const TAU = Math.PI * 2;

// info 创建星环套件漂浮尘埃（复用霓虹套件尘埃结构）
export const createHaloDust = (width: number, height: number, count: number) =>
  createNeonDust(width, height, count);

// info 判断当前点是否为强调胶囊点
const isEmphasisIndex = (index: number, total: number) =>
  EMPHASIS_RATIOS.some((ratio) => Math.round(ratio * total) === index);

// info 绘制星环套件主画布：多色渐变点阵频谱环与漂浮尘埃
export const drawHaloRingScene = (params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  dt: number;
  time: number;
  bass: number;
  mid: number;
  ringRadius: number;
  ringRotation: number;
  dotsSmooth: number[];
  dust: NeonDust[];
  voiceHigh: Uint8Array;
  themeColor?: string;
  themeGradientColor?: string;
}) => {
  const {
    ctx,
    width,
    height,
    dpr,
    dt,
    time,
    bass,
    ringRadius,
    ringRotation,
    dotsSmooth,
    dust,
    voiceHigh,
    themeColor,
    themeGradientColor,
  } = params;

  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const len = voiceHigh.length;

  // info 漂浮尘埃粒子
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const topTheme = resolveThemeColor(themeColor, time, 0, themeGradientColor);
  const bottomTheme = resolveThemeColor(
    themeColor,
    time,
    180,
    themeGradientColor,
  );
  for (let i = 0; i < dust.length; i++) {
    const p = dust[i];
    p.x += Math.sin(time * p.drift + p.phase) * 4 * dpr * dt;
    p.y -= (3 + p.drift * 6) * dpr * dt;
    const margin = 18 * dpr;
    if (p.y < -margin) {
      p.y = height + margin;
      p.x = Math.random() * width;
    }
    if (p.x < -margin) p.x = width + margin;
    if (p.x > width + margin) p.x = -margin;
    const twinkle = 0.5 + 0.5 * Math.sin(time * p.twinkle + p.phase);
    const alpha = (0.2 + 0.8 * twinkle) * (0.6 + bass * 0.4);
    ctx.fillStyle = `rgba(${i % 2 === 0 ? topTheme.rgb : bottomTheme.rgb}, ${alpha * 0.75})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.5, p.r * dpr), 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // info 更新频谱点平滑值
  if (dotsSmooth.length !== RING_DOT_TOTAL) {
    dotsSmooth.length = RING_DOT_TOTAL;
    for (let i = 0; i < RING_DOT_TOTAL; i++) dotsSmooth[i] = 0.04;
  }
  const half = RING_DOT_TOTAL / 2;
  for (let i = 0; i < RING_DOT_TOTAL; i++) {
    const mirror = i < half ? i : RING_DOT_TOTAL - 1 - i;
    const freqIndex = Math.floor((mirror / half) * len * 0.5);
    const raw = len > 0 ? (voiceHigh[freqIndex] ?? 0) : 0;
    const target = Math.pow(raw / 255, 1.2);
    dotsSmooth[i] += (target - dotsSmooth[i]) * Math.min(1, dt * 14);
  }

  const baseDot = Math.max(2.2 * dpr, ringRadius * 0.011);

  // info 逐点绘制频谱环：顶部主色，底部渐变第二色，两侧柔和过渡
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < RING_DOT_TOTAL; i++) {
    const value = dotsSmooth[i];
    const progress = i / RING_DOT_TOTAL;
    const angle = -Math.PI / 2 + ringRotation + progress * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x = cx + cos * ringRadius;
    const y = cy + sin * ringRadius;
    // info 顶部为 0，底部为 1，两侧各为 0.5
    const mixFactor = (1 - Math.cos(progress * TAU)) / 2;
    const rgb = mixRgb(topTheme.rgb, bottomTheme.rgb, mixFactor);

    if (isEmphasisIndex(i, RING_DOT_TOTAL)) {
      // info 强调点：沿切线方向拉长的胶囊
      const tangent = angle + Math.PI / 2;
      const capsuleLength = baseDot * (3.2 + value * 2.2 + bass * 0.8);
      const halfLen = capsuleLength / 2;
      const dx = Math.cos(tangent) * halfLen;
      const dy = Math.sin(tangent) * halfLen;
      ctx.beginPath();
      ctx.moveTo(x - dx, y - dy);
      ctx.lineTo(x + dx, y + dy);
      ctx.lineWidth = baseDot * 1.65;
      ctx.strokeStyle = `rgba(${rgb}, 0.95)`;
      ctx.shadowColor = `rgba(${rgb}, 0.75)`;
      ctx.shadowBlur = 12 * dpr;
      ctx.stroke();
    } else {
      // info 普通点：圆点随音频振幅伸缩
      const radius = baseDot * (0.72 + value * 0.78 + bass * 0.18);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(baseDot * 0.55, radius), 0, TAU);
      ctx.fillStyle = `rgba(${rgb}, ${0.78 + value * 0.22})`;
      ctx.shadowColor = `rgba(${rgb}, 0.6)`;
      ctx.shadowBlur = 8 * dpr;
      ctx.fill();
    }
  }
  ctx.restore();
};
