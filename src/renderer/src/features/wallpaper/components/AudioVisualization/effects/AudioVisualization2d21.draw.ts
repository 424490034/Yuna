import type { ResolvedThemeColor } from '../utils/themeColor';

// info 古韵套件漂浮光尘粒子结构
export type GuYunParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  twinkle: number;
  tone: number;
};

// info 创建漂浮光尘粒子集合
export const createGuYunParticles = (
  width: number,
  height: number,
  count: number,
): GuYunParticle[] => {
  const particles: GuYunParticle[] = [];
  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 10,
      vy: -(6 + Math.random() * 16),
      size: 1 + Math.random() * 2.4,
      phase: Math.random() * Math.PI * 2,
      twinkle: 0.6 + Math.random() * 1.6,
      tone: i % 3,
    });
  }
  return particles;
};

// info 绘制古韵套件主画布：随音频震颤的发光横波与漂浮光尘
export const drawGuYunBackdrop = (params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  dt: number;
  time: number;
  bass: number;
  mid: number;
  particles: GuYunParticle[];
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
    particles,
    theme,
    themeAlt,
  } = params;
  ctx.clearRect(0, 0, width, height);

  const centerY = height / 2;
  const halfWidth = width / 2;
  // info 综合能量决定横波振幅与震颤强度
  const energy = bass * 0.65 + mid * 0.35;
  const baseAmplitude = (14 + energy * 42) * dpr;

  // info 计算对称圆峰波形纵坐标：靠近中心峰高、向两侧逐渐衰减
  const waveY = (x: number, amplitudeScale: number, phaseShift: number) => {
    const normalized = Math.min(1, Math.abs((x - halfWidth) / halfWidth));
    const hump =
      Math.sin(normalized * Math.PI * 2.55 + phaseShift) *
      Math.exp(-normalized * 1.35);
    // info 高频微幅抖动模拟随音频的震颤
    const tremble =
      Math.sin(x * (0.075 / dpr) + time * 19 + phaseShift * 3) *
      (0.5 + energy * 4.2) *
      dpr;
    const breathe = Math.sin(time * 3.1 + phaseShift) * 0.12 + 1;
    return centerY + (hump * baseAmplitude * amplitudeScale * breathe) - tremble;
  };

  // info 绘制单层波形路径
  const strokeWave = (params2: {
    amplitudeScale: number;
    phaseShift: number;
    color: string;
    alpha: number;
    lineWidth: number;
    blur: number;
    mirror?: boolean;
  }) => {
    const {
      amplitudeScale,
      phaseShift,
      color,
      alpha,
      lineWidth,
      blur,
      mirror,
    } = params2;
    const stepX = Math.max(3, 4 * dpr);
    ctx.save();
    ctx.beginPath();
    for (let x = 0; x <= width + stepX; x += stepX) {
      const rawY = waveY(Math.min(width, x), amplitudeScale, phaseShift);
      // info 镜像倒影层沿中心线向下压缩
      const y = mirror ? centerY + (centerY - rawY) * 0.32 : rawY;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.shadowBlur = blur;
    ctx.shadowColor = color;
    ctx.stroke();
    ctx.restore();
  };

  // info 淡雅倒影层
  strokeWave({
    amplitudeScale: 0.85,
    phaseShift: 0.15,
    color: `rgba(${themeAlt.rgb}, 0.9)`,
    alpha: 0.1,
    lineWidth: 1.2 * dpr,
    blur: 0,
    mirror: true,
  });

  // info 外圈辉光层
  strokeWave({
    amplitudeScale: 1,
    phaseShift: 0.15,
    color: `rgba(${theme.rgb}, 0.34)`,
    alpha: 0.5,
    lineWidth: 6 * dpr,
    blur: 24 * dpr,
  });

  // info 伴随波层
  strokeWave({
    amplitudeScale: 0.68,
    phaseShift: 0.15,
    color: `rgba(${themeAlt.rgb}, 0.36)`,
    alpha: 0.42,
    lineWidth: 1.4 * dpr,
    blur: 10 * dpr,
    mirror: true,
  });

  // info 主体波形层
  strokeWave({
    amplitudeScale: 1,
    phaseShift: 0.15,
    color: `rgba(${theme.rgb}, ${0.82 + bass * 0.18})`,
    alpha: 1,
    lineWidth: 2.2 * dpr,
    blur: 16 * dpr,
  });

  // info 漂浮光尘粒子，随低频提亮
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.x += p.vx * dpr * dt;
    p.y += p.vy * dpr * dt * (0.6 + mid * 1.4);
    const margin = 12 * dpr;
    if (p.y < -margin) {
      p.y = height + margin;
      p.x = Math.random() * width;
    }
    if (p.x < -margin) p.x = width + margin;
    if (p.x > width + margin) p.x = -margin;

    const twinkle = 0.45 + 0.55 * Math.sin(time * p.twinkle + p.phase);
    const alpha = Math.max(0.08, twinkle) * (0.5 + bass * 0.5);
    const radius = p.size * dpr * (0.8 + bass * 0.5);

    if (p.tone === 0) {
      ctx.fillStyle = `rgba(${theme.rgb}, ${alpha * 0.9})`;
    } else if (p.tone === 1) {
      ctx.fillStyle = `rgba(${themeAlt.rgb}, ${alpha * 0.55})`;
    } else {
      ctx.fillStyle = `rgba(${theme.rgb}, ${alpha * 0.75})`;
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.6, radius), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};
