import { mixRgb, type ResolvedThemeColor } from '../utils/themeColor';

// info 剧场套件漂浮尘埃粒子结构
export type CurtainDust = {
  x: number;
  y: number;
  r: number;
  phase: number;
  twinkle: number;
  drift: number;
  tone: number;
};

// info 圆周角常量
const TAU = Math.PI * 2;
// info 环形频谱柱数量
const BAR_COUNT = 160;

// info 创建剧场尘埃与暖光斑粒子集合
export const createCurtainDust = (
  width: number,
  height: number,
  count: number,
): CurtainDust[] => {
  const dust: CurtainDust[] = [];
  for (let i = 0; i < count; i++) {
    const warm = i % 8 === 0;
    dust.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r: warm ? 2.4 + Math.random() * 2.8 : 0.6 + Math.random() * 1.1,
      phase: Math.random() * TAU,
      twinkle: 0.5 + Math.random() * 1.3,
      drift: 0.25 + Math.random() * 0.9,
      tone: warm ? 1 : 0,
    });
  }
  return dust;
};

// info 绘制剧场套件主画布：环绕唱片的放射频谱与舞台尘埃光斑
export const drawCurtainScene = (params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  dt: number;
  time: number;
  bass: number;
  mid: number;
  discRadius: number;
  centerX: number;
  centerY: number;
  barRotation: number;
  barsSmooth: number[];
  dust: CurtainDust[];
  voiceHigh: Uint8Array;
  // info 主题色
  theme: ResolvedThemeColor;
  // info 渐变第二主题色
  themeAlt: ResolvedThemeColor;
}) => {
  const {
    ctx,
    width,
    height,
    dpr,
    dt,
    time,
    bass,
    mid,
    discRadius,
    centerX,
    centerY,
    barRotation,
    barsSmooth,
    dust,
    voiceHigh,
    theme,
    themeAlt,
  } = params;

  ctx.clearRect(0, 0, width, height);

  const len = voiceHigh.length;
  const energy = bass * 0.7 + mid * 0.3;

  // info 舞台尘埃与暖色壁灯光斑
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < dust.length; i++) {
    const p = dust[i];
    p.x += Math.sin(time * p.drift + p.phase) * 4 * dpr * dt;
    p.y -= (4 + p.drift * 8) * dpr * dt;
    const margin = 18 * dpr;
    if (p.y < -margin) {
      p.y = height + margin;
      p.x = Math.random() * width;
    }
    if (p.x < -margin) p.x = width + margin;
    if (p.x > width + margin) p.x = -margin;

    const twinkle = 0.5 + 0.5 * Math.sin(time * p.twinkle + p.phase);
    const alpha = (0.2 + 0.8 * twinkle) * (0.65 + bass * 0.35);
    const radius = p.r * dpr * (1 + bass * 0.25);

    if (p.tone === 1) {
      ctx.fillStyle = `rgba(${themeAlt.rgb}, ${alpha * 0.16})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(${themeAlt.rgb}, ${alpha * 0.6})`;
    } else {
      ctx.fillStyle = `rgba(${theme.rgb}, ${alpha * 0.8})`;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.5, radius), 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // info 唱片外圈放射状白色频谱
  if (barsSmooth.length !== BAR_COUNT) {
    barsSmooth.length = BAR_COUNT;
    for (let i = 0; i < BAR_COUNT; i++) barsSmooth[i] = 0.04;
  }
  const innerRadius = discRadius + 4 * dpr;
  const maxBarLength = (26 + energy * 52) * dpr;
  const half = BAR_COUNT / 2;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = `rgba(${theme.rgb}, 0.55)`;
  ctx.shadowBlur = 7 * dpr;
  for (let i = 0; i < BAR_COUNT; i++) {
    const mirror = i < half ? i : BAR_COUNT - 1 - i;
    const freqIndex = Math.floor((mirror / half) * len * 0.58);
    const raw = len > 0 ? (voiceHigh[freqIndex] ?? 0) : 0;
    const target = Math.pow(raw / 255, 1.2);
    barsSmooth[i] += (target - barsSmooth[i]) * 0.4;
    const value = barsSmooth[i];

    const angle = -Math.PI / 2 + barRotation + (i / BAR_COUNT) * TAU;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const r1 = innerRadius;
    const r2 = r1 + 5 * dpr + value * maxBarLength;

    ctx.beginPath();
    ctx.moveTo(centerX + cos * r1, centerY + sin * r1);
    ctx.lineTo(centerX + cos * r2, centerY + sin * r2);
    const barRgb = mixRgb(theme.rgb, themeAlt.rgb, i / (BAR_COUNT - 1));
    ctx.strokeStyle = `rgba(${barRgb}, ${0.28 + value * 0.72})`;
    ctx.lineWidth = (1.4 + value * 1.5) * dpr;
    ctx.stroke();
  }
  ctx.restore();

  // info 唱片外沿细描边
  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, innerRadius - 3 * dpr, 0, TAU);
  ctx.strokeStyle = `rgba(${themeAlt.rgb}, 0.14)`;
  ctx.lineWidth = 1 * dpr;
  ctx.stroke();
  ctx.restore();
};
