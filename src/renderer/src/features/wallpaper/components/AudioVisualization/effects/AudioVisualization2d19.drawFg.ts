import type { ProjectFn, Note, HitEffect, Particle } from './AudioVisualization2d19.types';
import { NEON_ABYSS_COLORS, TRACK_COLORS, TRACK_DIM_COLORS } from './AudioVisualization2d19.constants';
import { acquireFromPool } from './AudioVisualization2d19.pool';

/** 绘制赛道能量壁(发光边界线) */
export const drawTrackWalls = (
  ctx: CanvasRenderingContext2D,
  trackBrightness: number[],
  project: ProjectFn,
  dpr: number,
  blurScale: number,
) => {
  ctx.lineWidth = 2 * dpr;
  for (let i = 0; i <= 4; i++) {
    const u = i / 4 - 0.5;
    const p1 = project(u, 0);
    const p2 = project(u, 1);
    const isOuter = i === 0 || i === 4;
    const trackIdx = isOuter ? (i === 0 ? 0 : 3) : i;
    const brightness = trackBrightness[trackIdx] ?? 0.6;
    ctx.strokeStyle = TRACK_DIM_COLORS[trackIdx];
    ctx.shadowBlur = (isOuter ? 20 : 8) * dpr * blurScale * brightness;
    ctx.shadowColor = TRACK_COLORS[trackIdx];
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
};

/** 绘制三层激光击打线 */
export const drawHitLine = (
  ctx: CanvasRenderingContext2D,
  project: ProjectFn,
  bottomY: number,
  width: number,
  dpr: number,
  blurScale: number,
  pulse: number,
) => {
  /* 外辉光层 */
  ctx.shadowBlur = 40 * dpr * blurScale;
  ctx.shadowColor = NEON_ABYSS_COLORS.HITLINE_GLOW;
  ctx.strokeStyle = NEON_ABYSS_COLORS.HITLINE_GLOW;
  ctx.lineWidth = 6 * dpr;
  ctx.globalAlpha = 0.3 * pulse;
  ctx.beginPath();
  ctx.moveTo(0, bottomY);
  ctx.lineTo(width, bottomY);
  ctx.stroke();
  /* 中辉光层 */
  ctx.shadowBlur = 20 * dpr * blurScale;
  ctx.lineWidth = 4 * dpr;
  ctx.globalAlpha = 0.6 * pulse;
  ctx.beginPath();
  ctx.moveTo(0, bottomY);
  ctx.lineTo(width, bottomY);
  ctx.stroke();
  /* 核心白线 */
  ctx.shadowBlur = 0;
  ctx.strokeStyle = NEON_ABYSS_COLORS.HITLINE_CORE;
  ctx.lineWidth = 3 * dpr;
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  ctx.moveTo(0, bottomY);
  ctx.lineTo(width, bottomY);
  ctx.stroke();
  ctx.globalAlpha = 1;
  /* 赛道中心菱形标记 */
  for (let i = 0; i < 4; i++) {
    const uCenter = (i + 0.5) / 4 - 0.5;
    const p = project(uCenter, 1);
    const ms = 4 * dpr;
    ctx.fillStyle = TRACK_COLORS[i];
    ctx.globalAlpha = 0.3 * pulse;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - ms);
    ctx.lineTo(p.x + ms, p.y);
    ctx.lineTo(p.x, p.y + ms);
    ctx.lineTo(p.x - ms, p.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
};

/** 绘制全息棱镜音符(菱形+拖尾+辉光) */
export const drawNote = (
  ctx: CanvasRenderingContext2D,
  note: Note,
  project: ProjectFn,
  dpr: number,
  blurScale: number,
) => {
  const uCenter = (note.trackIndex + 0.5) / 4 - 0.5;
  const uLeft = note.trackIndex / 4 - 0.5;
  const uRight = (note.trackIndex + 1) / 4 - 0.5;
  const pCenter = project(uCenter, note.z);
  const pLeft = project(uLeft, note.z);
  const pRight = project(uRight, note.z);
  const noteWidth = (pRight.x - pLeft.x) * 0.7;
  const noteHeight = Math.max(4 * dpr * pCenter.scale, 2 * dpr);
  const cx = pCenter.x;
  const cy = pCenter.y;
  const alpha = 0.4 + note.z * 0.6;
  /* 绘制拖尾残影 */
  for (let t = 0; t < note.trail.length; t++) {
    const tp = note.trail[t];
    const trailAlpha = (t / note.trail.length) * 0.3 * alpha;
    ctx.globalAlpha = trailAlpha;
    ctx.fillStyle = note.dimColor;
    const trailW = noteWidth * (t / note.trail.length);
    ctx.fillRect(tp.x - trailW / 2, tp.y - noteHeight * 0.3, trailW, noteHeight * 0.6);
  }
  /* 外层辉光 */
  ctx.globalAlpha = alpha * 0.3;
  ctx.shadowBlur = 25 * dpr * blurScale;
  ctx.shadowColor = note.color;
  ctx.fillStyle = note.color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - noteHeight);
  ctx.lineTo(cx + noteWidth / 2, cy);
  ctx.lineTo(cx, cy + noteHeight);
  ctx.lineTo(cx - noteWidth / 2, cy);
  ctx.closePath();
  ctx.fill();
  /* 核心面 */
  ctx.shadowBlur = 10 * dpr * blurScale;
  ctx.globalAlpha = alpha * 0.8;
  ctx.fillStyle = note.color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - noteHeight * 0.7);
  ctx.lineTo(cx + noteWidth * 0.35, cy);
  ctx.lineTo(cx, cy + noteHeight * 0.7);
  ctx.lineTo(cx - noteWidth * 0.35, cy);
  ctx.closePath();
  ctx.fill();
  /* 顶部高光三角 */
  ctx.shadowBlur = 0;
  ctx.globalAlpha = alpha * 0.5;
  ctx.fillStyle = NEON_ABYSS_COLORS.WHITE;
  ctx.beginPath();
  ctx.moveTo(cx, cy - noteHeight * 0.7);
  ctx.lineTo(cx + noteWidth * 0.15, cy - noteHeight * 0.2);
  ctx.lineTo(cx - noteWidth * 0.15, cy - noteHeight * 0.2);
  ctx.closePath();
  ctx.fill();
  /* 强音/低音额外边框 */
  if (note.type === 'strong' || note.type === 'bass') {
    ctx.globalAlpha = alpha * 0.4;
    ctx.strokeStyle = NEON_ABYSS_COLORS.WHITE;
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(cx, cy - noteHeight * 0.5);
    ctx.lineTo(cx + noteWidth * 0.25, cy);
    ctx.lineTo(cx, cy + noteHeight * 0.5);
    ctx.lineTo(cx - noteWidth * 0.25, cy);
    ctx.closePath();
    ctx.stroke();
  }
  /* 低音音符外圈脉冲环 */
  if (note.type === 'bass') {
    ctx.globalAlpha = alpha * 0.3;
    ctx.strokeStyle = note.color;
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.arc(cx, cy, noteWidth * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
};

/** 绘制击打特效(光束+冲击波) */
export const drawHitEffect = (
  ctx: CanvasRenderingContext2D,
  hit: HitEffect,
  project: ProjectFn,
  height: number,
  dpr: number,
) => {
  const uCenter = (hit.trackIndex + 0.5) / 4 - 0.5;
  const p = project(uCenter, 1);
  const isStrong = hit.type === 'strong' || hit.type === 'perfect';
  const isPerfect = hit.type === 'perfect';
  /* 垂直光束 */
  const beamWidth = (isPerfect ? 70 : isStrong ? 50 : 30) * dpr;
  const beamHeight = height * (isPerfect ? 0.8 : isStrong ? 0.6 : 0.4) * hit.life;
  const beamGrad = ctx.createLinearGradient(p.x, p.y, p.x, p.y - beamHeight);
  beamGrad.addColorStop(0, hit.color);
  beamGrad.addColorStop(1, 'transparent');
  ctx.globalAlpha = hit.life * 0.5;
  ctx.fillStyle = beamGrad;
  ctx.fillRect(p.x - beamWidth / 2, p.y - beamHeight, beamWidth, beamHeight);
  /* 光束白色核心 */
  const coreWidth = beamWidth * 0.3;
  ctx.globalAlpha = hit.life;
  ctx.fillStyle = NEON_ABYSS_COLORS.WHITE;
  ctx.fillRect(p.x - coreWidth / 2, p.y - beamHeight, coreWidth, beamHeight);
  /* 内层冲击波(白) */
  ctx.strokeStyle = NEON_ABYSS_COLORS.WHITE;
  ctx.lineWidth = 2 * dpr;
  ctx.globalAlpha = hit.life;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, 40 * dpr * (1 - hit.life), 15 * dpr * (1 - hit.life), 0, 0, Math.PI * 2);
  ctx.stroke();
  /* 外层冲击波(赛道色) */
  ctx.strokeStyle = hit.color;
  ctx.lineWidth = 1 * dpr;
  ctx.globalAlpha = hit.life * 0.5;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, 60 * dpr * (1 - hit.life), 22 * dpr * (1 - hit.life), 0, 0, Math.PI * 2);
  ctx.stroke();
  /* Perfect第三层冲击波 */
  if (isPerfect) {
    ctx.globalAlpha = hit.life * 0.2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 100 * dpr * (1 - hit.life), 35 * dpr * (1 - hit.life), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
};

/** 绘制粒子(圆+拖尾线+白色高光) */
export const drawParticle = (
  ctx: CanvasRenderingContext2D,
  particle: Particle,
) => {
  /* 拖尾线 */
  if (particle.trail.length > 1) {
    ctx.strokeStyle = particle.color;
    ctx.lineWidth = particle.size * 0.5;
    ctx.globalAlpha = particle.life * 0.4;
    ctx.beginPath();
    ctx.moveTo(particle.trail[0].x, particle.trail[0].y);
    for (let i = 1; i < particle.trail.length; i++) {
      ctx.lineTo(particle.trail[i].x, particle.trail[i].y);
    }
    ctx.lineTo(particle.x, particle.y);
    ctx.stroke();
  }
  /* 核心圆 */
  ctx.globalAlpha = particle.life;
  ctx.fillStyle = particle.color;
  ctx.beginPath();
  ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
  ctx.fill();
  /* 白色高光点 */
  ctx.fillStyle = NEON_ABYSS_COLORS.WHITE;
  ctx.globalAlpha = particle.life * 0.5;
  ctx.beginPath();
  ctx.arc(particle.x, particle.y, particle.size * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
};

/** 生成击打爆炸粒子 */
export const spawnHitParticles = (
  particles: Particle[],
  x: number,
  y: number,
  color: string,
  count: number,
  dpr: number,
) => {
  for (let k = 0; k < count; k++) {
    const p = acquireFromPool(particles);
    if (!p) break;
    p.x = x;
    p.y = y;
    p.vx = (Math.random() - 0.5) * 12 * dpr;
    p.vy = (Math.random() - 1) * 15 * dpr;
    p.life = 1.0;
    p.color = color;
    p.size = (2 + Math.random() * 3) * dpr;
    p.trail = [{ x, y }];
    p.active = true;
  }
};
