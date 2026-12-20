import { mixRgb, type ResolvedThemeColor } from './themeColor';

// info 同步磨玻璃胶囊内部画布的物理像素尺寸
export const syncCapsuleCanvasSize = (
  canvas: HTMLCanvasElement | null,
  dpr: number,
) => {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width * dpr));
  const height = Math.max(1, Math.floor(rect.height * dpr));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
};

// info 绘制磨玻璃胶囊内的白色对称律动波形
export const drawCapsuleWave = (params: {
  canvas: HTMLCanvasElement | null;
  voiceHigh: Uint8Array;
  energy: number;
  smooth: number[];
  // info 主题色
  color?: ResolvedThemeColor;
  // info 渐变第二颜色
  colorAlt?: ResolvedThemeColor;
}) => {
  const {
    canvas,
    voiceHigh,
    energy,
    smooth,
    color = { hex: '#ffffff', rgb: '255, 255, 255' },
    colorAlt,
  } = params;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.width;
  const height = canvas.height;
  if (width <= 0 || height <= 0) return;

  ctx.clearRect(0, 0, width, height);

  const barCount = 30;
  const len = voiceHigh.length;
  const step = Math.max(1, Math.floor((len * 0.65) / barCount));
  if (smooth.length !== barCount) {
    smooth.length = barCount;
    for (let i = 0; i < barCount; i++) smooth[i] = 0.2;
  }

  const slot = width / barCount;
  const maxHeight = height * 0.76;
  const centerY = height / 2;

  ctx.shadowColor = `rgba(${color.rgb}, 0.55)`;
  ctx.shadowBlur = Math.max(2, height * 0.14);

  for (let i = 0; i < barCount; i++) {
    const raw = voiceHigh[i * step] ?? 0;
    const t = barCount <= 1 ? 0.5 : i / (barCount - 1);
    // info 中高两端低的对称包络
    const envelope = 0.28 + 0.72 * Math.sin(Math.PI * t);
    const target = Math.min(
      1,
      (raw / 255) * envelope * 1.4 + energy * envelope * 0.25,
    );
    const next = Math.max(0.1, target);
    smooth[i] += (next - smooth[i]) * 0.35;
    const value = smooth[i];
    const x = slot * i + slot / 2;
    const barRgb = colorAlt ? mixRgb(color.rgb, colorAlt.rgb, t) : color.rgb;
    ctx.fillStyle = `rgb(${barRgb})`;

    if (i % 4 === 1) {
      // info 间隔点缀圆点，还原点线波形节奏
      const radius = Math.max(1, Math.min(slot * 0.16, value * maxHeight * 0.42));
      ctx.beginPath();
      ctx.arc(x, centerY, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const barHeight = Math.max(height * 0.16, value * maxHeight);
      const barWidth = Math.max(1.5, slot * 0.34);
      const radius = Math.min(barWidth / 2, height * 0.1);
      ctx.beginPath();
      ctx.roundRect(
        x - barWidth / 2,
        centerY - barHeight / 2,
        barWidth,
        barHeight,
        radius,
      );
      ctx.fill();
    }
  }

  ctx.shadowBlur = 0;
};
