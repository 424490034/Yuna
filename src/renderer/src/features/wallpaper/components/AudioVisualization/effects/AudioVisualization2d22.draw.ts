import type { ResolvedThemeColor } from '../utils/themeColor';

// info 星空套件星点粒子结构
export type StarNode = {
  x: number;
  y: number;
  r: number;
  phase: number;
  twinkle: number;
  drift: number;
  tone: number;
  large: boolean;
};

// info 创建星空粒子集合
export const createStarNodes = (
  width: number,
  height: number,
  count: number,
): StarNode[] => {
  const nodes: StarNode[] = [];
  for (let i = 0; i < count; i++) {
    const large = i % 7 === 0;
    nodes.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r: large ? 2.4 + Math.random() * 3.2 : 0.6 + Math.random() * 1.2,
      phase: Math.random() * Math.PI * 2,
      twinkle: 0.5 + Math.random() * 1.5,
      drift: 0.2 + Math.random() * 0.8,
      tone: i % 4,
      large,
    });
  }
  return nodes;
};

// info 绘制星空套件主画布：星点光斑、发光波浪线、刻度环与底部频谱
export const drawStarScene = (params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  dt: number;
  time: number;
  waveTime: number;
  bass: number;
  mid: number;
  discRadius: number;
  tickRotation: number;
  nodes: StarNode[];
  barsSmooth: number[];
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
    waveTime,
    bass,
    mid,
    discRadius,
    tickRotation,
    nodes,
    barsSmooth,
    voiceHigh,
    theme,
    themeAlt,
  } = params;

  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const len = voiceHigh.length;

  // info 星点与粉色光斑，随低中频提亮
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i];
    p.x += Math.sin(time * p.drift + p.phase) * 5 * dpr * dt;
    p.y += Math.cos(time * p.drift * 0.7 + p.phase) * 3.5 * dpr * dt;
    const margin = 20 * dpr;
    if (p.x < -margin) p.x = width + margin;
    if (p.x > width + margin) p.x = -margin;
    if (p.y < -margin) p.y = height + margin;
    if (p.y > height + margin) p.y = -margin;

    const twinkle = 0.5 + 0.5 * Math.sin(time * p.twinkle + p.phase);
    const alpha = (0.22 + 0.78 * twinkle) * (0.6 + bass * 0.4);
    const radius = p.r * dpr * (1 + bass * 0.35);

    if (p.large) {
      const glowAlpha =
        p.tone === 0 ? alpha * 0.16 : p.tone === 1 ? alpha * 0.16 : alpha * 0.14;
      const glowRgb = p.tone === 1 ? themeAlt.rgb : theme.rgb;
      ctx.fillStyle = `rgba(${glowRgb}, ${glowAlpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    const coreAlpha =
      p.tone === 1 ? alpha * 0.8 : p.tone === 2 ? alpha * 0.7 : alpha * 0.85;
    ctx.fillStyle = `rgba(${p.tone === 1 ? themeAlt.rgb : theme.rgb}, ${coreAlpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.5, radius), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // info 横贯画面的发光正弦波浪线（主波 + 两道伴随波）
  const drawWave = (
    phaseOffset: number,
    amplitudeScale: number,
    color: string,
    lineWidth: number,
    blur: number,
  ) => {
    const amplitude = (6 + mid * 24) * dpr * amplitudeScale;
    const k = (Math.PI * 2 * 1.45) / width;
    const stepX = Math.max(4, 8 * dpr);
    ctx.save();
    ctx.beginPath();
    for (let x = 0; x <= width + stepX; x += stepX) {
      const t = Math.min(1, Math.max(0, x / width));
      const edge = Math.sin(Math.PI * t);
      const y =
        cy +
        Math.sin(x * k + waveTime + phaseOffset) *
          amplitude *
          (0.35 + 0.65 * edge);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.shadowBlur = blur;
    ctx.shadowColor = color;
    ctx.stroke();
    ctx.restore();
  };

  drawWave(
    0,
    1,
    `rgba(${theme.rgb}, ${0.72 + bass * 0.28})`,
    2.2 * dpr,
    18 * dpr,
  );
  drawWave(1.1, 0.78, `rgba(${themeAlt.rgb}, 0.34)`, 1.4 * dpr, 10 * dpr);
  drawWave(-0.8, 0.62, `rgba(${theme.rgb}, 0.26)`, 1.2 * dpr, 8 * dpr);

  // info 唱片外圈放射状刻度环
  const tickBase = discRadius * 1.04 + 10 * dpr;
  const tickCount = 72;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, tickBase - 4 * dpr, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(${themeAlt.rgb}, 0.12)`;
  ctx.lineWidth = 1 * dpr;
  ctx.stroke();

  for (let i = 0; i < tickCount; i++) {
    const angle = tickRotation + (i / tickCount) * Math.PI * 2;
    const major = i % 6 === 0;
    const minor = i % 3 === 0;
    const baseLen = major ? 22 : minor ? 13 : 7;
    const tickLen = baseLen * dpr * (0.72 + bass * 0.55);
    const r1 = tickBase + (major ? 0 : 2 * dpr);
    const r2 = r1 + tickLen;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.beginPath();
    ctx.moveTo(cx + cos * r1, cy + sin * r1);
    ctx.lineTo(cx + cos * r2, cy + sin * r2);
    const tickRgb = major ? theme.rgb : themeAlt.rgb;
    ctx.strokeStyle = major
      ? `rgba(${tickRgb}, ${0.78 + bass * 0.2})`
      : `rgba(${tickRgb}, ${minor ? 0.5 : 0.3})`;
    ctx.lineWidth = (major ? 2 : 1) * dpr;
    ctx.stroke();
  }
  ctx.restore();

  // info 底部白色柱状频谱
  const barCount = 88;
  if (barsSmooth.length !== barCount) {
    barsSmooth.length = barCount;
    for (let i = 0; i < barCount; i++) barsSmooth[i] = 0.05;
  }
  const usable = Math.min(width * 0.72, 1100 * dpr);
  const startX = (width - usable) / 2;
  const slot = usable / barCount;
  const baseY = height - 26 * dpr;
  const maxBarHeight = Math.min(height * 0.15, 150 * dpr);
  const half = barCount / 2;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < barCount; i++) {
    const mirror = i < half ? i : barCount - 1 - i;
    const freqIndex = Math.floor((mirror / half) * len * 0.5);
    const raw = len > 0 ? (voiceHigh[freqIndex] ?? 0) : 0;
    const envelope = 0.4 + 0.6 * Math.sin(Math.PI * ((mirror + 0.5) / half));
    const target = Math.pow(raw / 255, 1.25) * envelope;
    barsSmooth[i] += (target - barsSmooth[i]) * 0.38;
    const barHeight = Math.max(
      2 * dpr,
      barsSmooth[i] * maxBarHeight * (0.75 + bass * 0.45),
    );
    const barWidth = Math.max(2 * dpr, slot * 0.42);
    const x = startX + slot * i + (slot - barWidth) / 2;
    ctx.roundRect(x, baseY - barHeight, barWidth, barHeight, [
      barWidth / 2,
      barWidth / 2,
      0,
      0,
    ]);
  }
  ctx.fillStyle = `rgba(${theme.rgb}, 0.9)`;
  ctx.shadowColor = `rgba(${theme.rgb}, 0.55)`;
  ctx.shadowBlur = 10 * dpr;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(startX, baseY + 3 * dpr);
  ctx.lineTo(startX + usable, baseY + 3 * dpr);
  ctx.strokeStyle = `rgba(${themeAlt.rgb}, 0.16)`;
  ctx.lineWidth = 1 * dpr;
  ctx.stroke();
  ctx.restore();
};
