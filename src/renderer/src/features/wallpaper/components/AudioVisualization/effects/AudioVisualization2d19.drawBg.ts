import type { RenderState, ProjectFn } from './AudioVisualization2d19.types';
import { NEON_ABYSS_COLORS } from './AudioVisualization2d19.constants';

/** 初始化星空点(仅首次调用) */
export const initStars = (s: RenderState) => {
  if (s.initialized) return;
  s.initialized = true;
  let idx = 0;
  for (const star of s.stars) {
    star.x = Math.random();
    star.y = Math.random() * 0.5;
    star.size = 0.5 + Math.random() * 1.0;
    star.baseAlpha = 0.1 + Math.random() * 0.3;
    star.driftX = (Math.random() - 0.5) * 0.0003;
    star.driftY = (Math.random() - 0.5) * 0.0001;
    star.active = true;
    idx++;
    if (idx >= 60) break;
  }
};

/** 绘制星空层 */
export const drawStarfield = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  width: number,
  height: number,
  dpr: number,
  bassEnergy: number,
) => {
  if (!s.quality.enableStarfield) return;
  for (const star of s.stars) {
    if (!star.active) continue;
    /* 星空漂移 */
    star.x += star.driftX;
    star.y += star.driftY;
    if (star.x < 0) star.x = 1;
    if (star.x > 1) star.x = 0;
    if (star.y < 0) star.y = 0.5;
    if (star.y > 0.5) star.y = 0;
    /* 低频脉冲增强亮度 */
    const alpha = Math.min(1, star.baseAlpha + bassEnergy * 0.2);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = NEON_ABYSS_COLORS.WHITE;
    ctx.beginPath();
    ctx.arc(star.x * width, star.y * height, star.size * dpr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
};

/** 绘制赛博朋克网格地板 */
export const drawGrid = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  project: ProjectFn,
  width: number,
  dpr: number,
  bassEnergy: number,
) => {
  /* 网格移动速度随低频增强 */
  s.gridOffset = (s.gridOffset + 0.004 + bassEnergy * 0.006) % 0.1;
  ctx.lineWidth = 1 * dpr;
  /* 水平网格线(远淡近亮) */
  for (let i = 0; i < 20; i++) {
    const z = (i / 20 + s.gridOffset) % 1;
    const alpha = 0.02 + z * 0.06;
    ctx.strokeStyle = `rgba(0, 229, 255, ${alpha})`;
    const p1 = project(-2, z);
    const p2 = project(2, z);
    ctx.beginPath();
    ctx.moveTo(0, p1.y);
    ctx.lineTo(width, p2.y);
    ctx.stroke();
  }
  /* 垂直网格线(扇形展开) */
  for (let i = -10; i <= 10; i++) {
    const u = i * 0.5;
    const pTop = project(u, 0);
    const pBot = project(u, 1);
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.03)';
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pBot.x, pBot.y);
    ctx.stroke();
  }
};

/** 绘制雾气层 */
export const drawFog = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  bassEnergy: number,
  enabled: boolean,
) => {
  if (!enabled) return;
  const fogY = height * 0.55;
  const fogRadiusX = width * 0.4;
  const offsetX = Math.sin(time / 8000) * width * 0.05;
  const alpha = 0.04 + bassEnergy * 0.04;
  const gradient = ctx.createRadialGradient(
    width / 2 + offsetX, fogY, 0,
    width / 2 + offsetX, fogY, fogRadiusX,
  );
  gradient.addColorStop(0, `rgba(0, 229, 255, ${alpha})`);
  gradient.addColorStop(1, 'transparent');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, fogY - height * 0.15, width, height * 0.3);
};

/** 绘制地平线脉冲光带 */
export const drawHorizonPulse = (
  ctx: CanvasRenderingContext2D,
  horizonY: number,
  width: number,
  dpr: number,
  bassEnergy: number,
) => {
  if (bassEnergy < 0.3) return;
  const alpha = 0.05 + (bassEnergy - 0.3) * 0.5;
  ctx.fillStyle = `rgba(0, 229, 255, ${Math.min(0.2, alpha)})`;
  ctx.fillRect(0, horizonY - 5 * dpr, width, 10 * dpr);
};

/** 绘制暗角效果(径向渐变) */
export const drawVignette = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bassEnergy: number,
) => {
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(width, height) * 0.7;
  const edgeAlpha = 0.5 + bassEnergy * 0.2;
  const gradient = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, radius);
  gradient.addColorStop(0, 'transparent');
  gradient.addColorStop(1, `rgba(10, 10, 18, ${edgeAlpha})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
};

/** 绘制CRT扫描线效果 */
export const drawScanlines = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  enabled: boolean,
) => {
  if (!enabled) return;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.03)';
  for (let y = 0; y < height; y += 2 * dpr) {
    ctx.fillRect(0, y, width, dpr);
  }
};
