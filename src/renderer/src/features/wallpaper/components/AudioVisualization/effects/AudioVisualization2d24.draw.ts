import { mixRgb, type ResolvedThemeColor } from '../utils/themeColor';

// info 霓虹套件漂浮尘埃粒子结构
export type NeonDust = {
  x: number;
  y: number;
  r: number;
  phase: number;
  twinkle: number;
  drift: number;
};

// info 圆周角常量
const TAU = Math.PI * 2;
// info 主频谱柱与副频谱柱数量
const MAIN_BAR_COUNT = 7;
const SUB_BAR_COUNT = 3;
// info 主频谱与副频谱山峰轮廓
const MAIN_PROFILE = [0.32, 0.6, 0.84, 1, 0.84, 0.6, 0.32];
const SUB_PROFILE = [0.55, 1, 0.55];

// info 创建霓虹套件漂浮尘埃粒子集合
export const createNeonDust = (
  width: number,
  height: number,
  count: number,
): NeonDust[] => {
  const dust: NeonDust[] = [];
  for (let i = 0; i < count; i++) {
    dust.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.7 + Math.random() * 2,
      phase: Math.random() * TAU,
      twinkle: 0.5 + Math.random() * 1.4,
      drift: 0.25 + Math.random() * 0.8,
    });
  }
  return dust;
};

// info 绘制霓虹套件主画布：左右对称发光频谱柱、横向点状虚线与星尘粒子
export const drawNeonScene = (params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  dt: number;
  time: number;
  bass: number;
  mid: number;
  barsSmooth: number[];
  dust: NeonDust[];
  voiceHigh: Uint8Array;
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
    barsSmooth,
    dust,
    voiceHigh,
    theme,
    themeAlt,
  } = params;

  ctx.clearRect(0, 0, width, height);

  const cssHeight = height / dpr;
  const len = voiceHigh.length;
  const centerY = height / 2;
  const energy = bass * 0.65 + mid * 0.35;

  // info 星尘粒子
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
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
    const dustRgb = i % 2 === 0 ? theme.rgb : themeAlt.rgb;
    ctx.fillStyle = `rgba(${dustRgb}, ${alpha * 0.8})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.5, p.r * dpr), 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // info 横向点状虚线
  const dotSpacing = 22 * dpr;
  const dotRadius = 2.1 * dpr;
  const drift = (((time * 18 * (1 + energy)) % dotSpacing) + dotSpacing) % dotSpacing;
  ctx.save();
  ctx.fillStyle = `rgba(${mixRgb(theme.rgb, themeAlt.rgb, 0.5)}, ${0.68 + bass * 0.28})`;
  ctx.shadowColor = `rgba(${theme.rgb}, 0.6)`;
  ctx.shadowBlur = 6 * dpr;
  ctx.beginPath();
  for (let x = -dotSpacing + drift; x <= width + dotSpacing; x += dotSpacing) {
    ctx.moveTo(x + dotRadius, centerY);
    ctx.arc(x, centerY, dotRadius, 0, TAU);
  }
  ctx.fill();
  ctx.restore();

  // info 更新所有频谱柱平滑值
  const totalBars =
    MAIN_BAR_COUNT * 2 + SUB_BAR_COUNT * 2;
  if (barsSmooth.length !== totalBars) {
    barsSmooth.length = totalBars;
    for (let i = 0; i < totalBars; i++) barsSmooth[i] = 0.05;
  }
  for (let i = 0; i < MAIN_BAR_COUNT; i++) {
    const freqIndex = Math.floor(
      (Math.abs(i - (MAIN_BAR_COUNT - 1) / 2) / MAIN_BAR_COUNT) * len * 0.9,
    );
    const raw = len > 0 ? (voiceHigh[freqIndex] ?? 0) : 0;
    const target = Math.pow(raw / 255, 1.25);
    const leftIndex = i;
    const rightIndex = MAIN_BAR_COUNT + i;
    barsSmooth[leftIndex] += (target - barsSmooth[leftIndex]) * Math.min(1, dt * 14);
    barsSmooth[rightIndex] += (target - barsSmooth[rightIndex]) * Math.min(1, dt * 14);
  }
  for (let i = 0; i < SUB_BAR_COUNT; i++) {
    const raw = len > 0 ? (voiceHigh[Math.floor((i + 4) * 12)] ?? 0) : 0;
    const target = Math.pow(raw / 255, 1.2);
    const leftIndex = MAIN_BAR_COUNT * 2 + i;
    const rightIndex = MAIN_BAR_COUNT * 2 + SUB_BAR_COUNT + i;
    barsSmooth[leftIndex] += (target - barsSmooth[leftIndex]) * Math.min(1, dt * 14);
    barsSmooth[rightIndex] += (target - barsSmooth[rightIndex]) * Math.min(1, dt * 14);
  }

  // info 绘制主频谱柱（左右两组镜像山峰轮廓）
  const mainBarWidth = 6.5 * dpr;
  const mainGap = 11 * dpr;
  const mainMaxHalf = cssHeight * 0.36 * dpr;
  const leftMainCenter = width * 0.07;
  const rightMainCenter = width - leftMainCenter;

  ctx.save();
  ctx.shadowColor = `rgba(${theme.rgb}, 0.75)`;
  ctx.shadowBlur = 14 * dpr;

  // info 绘制单组频谱柱
  const drawGroup = (group: {
    centerX: number;
    profile: number[];
    smoothStart: number;
    maxHalf: number;
    barWidth: number;
    gap: number;
    rgb: string;
  }) => {
    const { centerX, profile, smoothStart, maxHalf, barWidth, gap, rgb } =
      group;
    const count = profile.length;
    for (let i = 0; i < count; i++) {
      const value = barsSmooth[smoothStart + i] ?? 0;
      const halfHeight = Math.max(
        barWidth,
        maxHalf * profile[i] * (0.3 + value * 0.7),
      );
      const offset = (i - (count - 1) / 2) * gap;
      const barX = centerX + offset - barWidth / 2;
      ctx.beginPath();
      ctx.roundRect(
        barX,
        centerY - halfHeight,
        barWidth,
        halfHeight * 2,
        barWidth / 2,
      );
      ctx.fillStyle = `rgba(${rgb}, ${0.6 + value * 0.4})`;
      ctx.fill();
    }
  };

  drawGroup({
    centerX: leftMainCenter,
    profile: MAIN_PROFILE,
    smoothStart: 0,
    maxHalf: mainMaxHalf,
    barWidth: mainBarWidth,
    gap: mainGap,
    rgb: theme.rgb,
  });
  drawGroup({
    centerX: rightMainCenter,
    profile: MAIN_PROFILE,
    smoothStart: MAIN_BAR_COUNT,
    maxHalf: mainMaxHalf,
    barWidth: mainBarWidth,
    gap: mainGap,
    rgb: themeAlt.rgb,
  });

  // info 绘制副频谱柱（靠近中心的小柱群）
  const subBarWidth = 4 * dpr;
  const subGap = 8 * dpr;
  const subMaxHalf = cssHeight * 0.075 * dpr;
  drawGroup({
    centerX: width * 0.225,
    profile: SUB_PROFILE,
    smoothStart: MAIN_BAR_COUNT * 2,
    maxHalf: subMaxHalf,
    barWidth: subBarWidth,
    gap: subGap,
    rgb: mixRgb(theme.rgb, themeAlt.rgb, 0.33),
  });
  drawGroup({
    centerX: width * 0.775,
    profile: SUB_PROFILE,
    smoothStart: MAIN_BAR_COUNT * 2 + SUB_BAR_COUNT,
    maxHalf: subMaxHalf,
    barWidth: subBarWidth,
    gap: subGap,
    rgb: mixRgb(theme.rgb, themeAlt.rgb, 0.67),
  });
  ctx.restore();
};
