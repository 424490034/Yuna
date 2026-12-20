import { mixRgb, type ResolvedThemeColor } from '../utils/themeColor';

// info 环形频谱点数量
export const RING_DOT_COUNT = 80;
// info 圆周角常量
const TAU = Math.PI * 2;

// info 绘制环形频谱：发光圆点短条与左上高光弧
export const drawRingSpectrum = (params: {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  dpr: number;
  dt: number;
  rotationRad: number;
  innerRadius: number;
  bassEnergy: number;
  dots: number[];
  voiceHigh: Uint8Array;
  theme: ResolvedThemeColor;
  themeAlt: ResolvedThemeColor;
}) => {
  const {
    ctx,
    cx,
    cy,
    dpr,
    dt,
    rotationRad,
    innerRadius,
    bassEnergy,
    dots,
    voiceHigh,
    theme,
    themeAlt,
  } = params;

  const len = voiceHigh.length;
  if (dots.length !== RING_DOT_COUNT) {
    dots.length = RING_DOT_COUNT;
    for (let i = 0; i < RING_DOT_COUNT; i++) dots[i] = 0;
  }

  // info 更新环形频谱平滑值
  const half = RING_DOT_COUNT / 2;
  for (let i = 0; i < RING_DOT_COUNT; i++) {
    const mirror = i < half ? i : RING_DOT_COUNT - 1 - i;
    const freqIndex = Math.floor((mirror / half) * len * 0.55);
    const raw = voiceHigh[freqIndex] ?? 0;
    const target = Math.pow(raw / 255, 1.25);
    dots[i] += (target - dots[i]) * Math.min(1, dt * 14);
  }

  const maxLen = (11 + bassEnergy * 10) * dpr;

  // info 外层柔光点阵
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(${theme.rgb}, 0.16)`;
  ctx.lineWidth = 8 * dpr;
  ctx.beginPath();
  for (let i = 0; i < RING_DOT_COUNT; i++) {
    const value = dots[i];
    const angle = -Math.PI / 2 + rotationRad + (i / RING_DOT_COUNT) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const dotSize = (4.2 + value * 2.4) * dpr;
    const length = dotSize + value * maxLen;
    ctx.moveTo(cx + cos * innerRadius, cy + sin * innerRadius);
    ctx.lineTo(
      cx + cos * (innerRadius + length),
      cy + sin * (innerRadius + length),
    );
  }
  ctx.stroke();

  // info 核心圆点短条，安静时为圆点，节拍时拉长为短圆条
  ctx.shadowColor = `rgba(${theme.rgb}, 0.8)`;
  for (let i = 0; i < RING_DOT_COUNT; i++) {
    const value = dots[i];
    const angle = -Math.PI / 2 + rotationRad + (i / RING_DOT_COUNT) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const dotSize = (4.2 + value * 2.4) * dpr;
    const length = dotSize + value * maxLen;
    ctx.beginPath();
    ctx.moveTo(cx + cos * innerRadius, cy + sin * innerRadius);
    ctx.lineTo(
      cx + cos * (innerRadius + length),
      cy + sin * (innerRadius + length),
    );
    const mixRatio = RING_DOT_COUNT <= 1 ? 0 : i / (RING_DOT_COUNT - 1);
    const dotRgb = mixRgb(theme.rgb, themeAlt.rgb, mixRatio);
    ctx.lineWidth = dotSize;
    ctx.strokeStyle = `rgba(${dotRgb}, ${0.55 + value * 0.45})`;
    ctx.shadowColor = `rgba(${dotRgb}, 0.8)`;
    ctx.shadowBlur = (5 + value * 10) * dpr;
    ctx.stroke();
  }
  ctx.restore();

  // info 左上方高光弧
  ctx.save();
  const arcRadius = innerRadius + maxLen * 0.55 + 20 * dpr;
  const arcOffset = rotationRad * 0.25;
  ctx.beginPath();
  ctx.arc(
    cx,
    cy,
    arcRadius,
    -Math.PI * 0.93 + arcOffset,
    -Math.PI * 0.63 + arcOffset,
  );
  ctx.strokeStyle = `rgba(${mixRgb(theme.rgb, themeAlt.rgb, 0.5)}, 0.85)`;
  ctx.lineWidth = 3 * dpr;
  ctx.lineCap = 'round';
  ctx.shadowBlur = 18 * dpr;
  ctx.shadowColor = `rgba(${mixRgb(theme.rgb, themeAlt.rgb, 0.5)}, 0.9)`;
  ctx.stroke();
  ctx.restore();
};
