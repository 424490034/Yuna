import type { RenderState, ProjectFn, ProjectResult } from './AudioVisualization2d19.types';
import { NEON_ABYSS_COLORS, TRACK_COLORS, TRACK_DIM_COLORS, TRACK_DARK_COLORS, BAND_RANGES } from './AudioVisualization2d19.constants';
import { acquireFromPool, forEachActive } from './AudioVisualization2d19.pool';
import { initStars, drawStarfield, drawGrid, drawFog, drawHorizonPulse, drawVignette, drawScanlines } from './AudioVisualization2d19.drawBg';
import { drawTrackWalls, drawHitLine, drawNote, drawHitEffect, drawParticle, spawnHitParticles } from './AudioVisualization2d19.drawFg';
import { energy01, avgRange } from '../utils/audio';

/** 创建透视投影函数(四次方Z轴增强纵深) */
export const createProjector = (params: {
  horizonY: number;
  topWidth: number;
  bottomWidth: number;
  centerX: number;
  trackLength: number;
}): ProjectFn => {
  return (u: number, z: number): ProjectResult => {
    const visualZ = z * z * z * z;
    const y = params.horizonY + visualZ * params.trackLength;
    const currentWidth = params.topWidth + visualZ * (params.bottomWidth - params.topWidth);
    const x = params.centerX + u * currentWidth;
    return { x, y, scale: visualZ };
  };
};

/** 计算音符分段缓动速度(远慢近快) */
const getNoteSpeed = (z: number, bassEnergy: number) => {
  const baseSpeed = 0.004;
  const bassBoost = bassEnergy * 0.004;
  if (z < 0.3) {
    return (baseSpeed + bassBoost) * (0.5 + (z / 0.3) * 0.5);
  }
  if (z < 0.7) {
    return baseSpeed + bassBoost;
  }
  const t = (z - 0.7) / 0.3;
  return (baseSpeed + bassBoost) * (1.0 + t);
};

/** 分析音频频段能量(对数频率划分) */
const analyzeBands = (voiceHigh: Uint8Array): number[] => {
  const len = voiceHigh.length;
  return BAND_RANGES.map(range => {
    const start = Math.floor(len * range.start);
    const end = Math.floor(len * range.end);
    return energy01(avgRange(voiceHigh, start, end));
  });
};

/** 主渲染函数(半透明清屏+分层绘制+后处理) */
export const render = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  voiceHigh: Uint8Array,
  width: number,
  height: number,
) => {
  const dpr = s.dpr;
  const now = performance.now();
  /* 半透明清屏(产生运动拖影) */
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(10, 10, 18, 0.85)';
  ctx.fillRect(0, 0, width, height);
  /* 透视参数 */
  const horizonY = height * 0.08;
  const bottomY = height * 0.92;
  const topWidth = width * 0.03;
  const bottomWidth = width * 0.92;
  const trackLength = bottomY - horizonY;
  const centerX = width / 2;
  const project = createProjector({ horizonY, topWidth, bottomWidth, centerX, trackLength });
  /* 音频分析 */
  const bands = analyzeBands(voiceHigh);
  const bassEnergy = bands[0];
  /* 初始化星空 */
  initStars(s);
  /* 绘制背景层 */
  drawStarfield(ctx, s, width, height, dpr, bassEnergy);
  drawGrid(ctx, s, project, width, dpr, bassEnergy);
  drawHorizonPulse(ctx, horizonY, width, dpr, bassEnergy);
  drawFog(ctx, width, height, now, bassEnergy, s.quality.enableFog);
  /* 赛道地板音频响应+音符生成 */
  for (let i = 0; i < 4; i++) {
    const e = bands[i];
    /* 赛道亮度平滑插值(呼吸效果) */
    const targetBrightness = 0.6 + e * 0.4;
    s.trackBrightness[i] += (targetBrightness - s.trackBrightness[i]) * 0.15;
    /* 赛道地板渐变填充 */
    if (e > 0.1) {
      const uLeft = i / 4 - 0.5;
      const uRight = (i + 1) / 4 - 0.5;
      const pBL = project(uLeft, 1);
      const pBR = project(uRight, 1);
      const pTL = project(uLeft, 0);
      const pTR = project(uRight, 0);
      const gradient = ctx.createLinearGradient(0, horizonY, 0, bottomY);
      gradient.addColorStop(0, 'rgba(0,0,0,0)');
      gradient.addColorStop(1, TRACK_COLORS[i] + Math.floor(e * 40).toString(16).padStart(2, '0'));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(pTL.x, pTL.y);
      ctx.lineTo(pTR.x, pTR.y);
      ctx.lineTo(pBR.x, pBR.y);
      ctx.lineTo(pBL.x, pBL.y);
      ctx.closePath();
      ctx.fill();
    }
    /* 生成音符 */
    if (e > 0.55 && now - s.lastSpawnTime[i] > 120) {
      const note = acquireFromPool(s.notes);
      if (note) {
        note.trackIndex = i;
        note.z = 0;
        note.speed = 0.01 + e * 0.02;
        note.color = TRACK_COLORS[i];
        note.dimColor = TRACK_DIM_COLORS[i];
        note.darkColor = TRACK_DARK_COLORS[i];
        note.type = e > 0.8 ? 'strong' : (i === 0 && bassEnergy > 0.7) ? 'bass' : 'normal';
        note.trail = [];
        note.active = true;
      }
      s.lastSpawnTime[i] = now;
    }
  }
  /* 绘制赛道能量壁 */
  drawTrackWalls(ctx, s.trackBrightness, project, dpr, s.quality.shadowBlurScale);
  /* 绘制击打线(2Hz呼吸脉冲) */
  const hitLinePulse = 0.8 + Math.sin(now / 500) * 0.2;
  drawHitLine(ctx, project, bottomY, width, dpr, s.quality.shadowBlurScale, hitLinePulse);
  /* 更新并绘制音符 */
  forEachActive(s.notes, (note) => {
    note.z += getNoteSpeed(note.z, bassEnergy);
    if (note.z >= 1) {
      note.active = false;
      /* 三级击打判定 */
      const hitType = bassEnergy > 0.7 ? 'perfect' : bassEnergy > 0.5 ? 'strong' : 'normal';
      const hit = acquireFromPool(s.hits);
      if (hit) {
        hit.trackIndex = note.trackIndex;
        hit.life = 1.0;
        hit.type = hitType;
        hit.color = note.color;
        hit.active = true;
      }
      const uCenter = (note.trackIndex + 0.5) / 4 - 0.5;
      const p = project(uCenter, 1);
      const particleCount = hitType === 'perfect' ? 24 : hitType === 'strong' ? 16 : 8;
      spawnHitParticles(s.particles, p.x, p.y, note.color, particleCount, dpr);
      if (hitType === 'perfect') {
        s.screenFlash = 0.15;
      }
      return;
    }
    /* 更新拖尾历史 */
    const uCenter = (note.trackIndex + 0.5) / 4 - 0.5;
    const p = project(uCenter, note.z);
    note.trail.push({ x: p.x, y: p.y });
    if (note.trail.length > 5) note.trail.shift();
    drawNote(ctx, note, project, dpr, s.quality.shadowBlurScale);
  });
  /* 更新并绘制击打特效 */
  forEachActive(s.hits, (hit) => {
    hit.life -= 0.06;
    if (hit.life <= 0) {
      hit.active = false;
      return;
    }
    drawHitEffect(ctx, hit, project, height, dpr);
  });
  /* 更新并绘制粒子 */
  forEachActive(s.particles, (p) => {
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 3) p.trail.shift();
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.3 * dpr;
    p.life -= 0.025;
    if (p.life <= 0 || p.y > height) {
      p.active = false;
      return;
    }
    drawParticle(ctx, p);
  });
  /* 后处理: 暗角+扫描线 */
  drawVignette(ctx, width, height, bassEnergy);
  drawScanlines(ctx, width, height, dpr, s.quality.enableScanlines);
  /* 屏幕闪白(Perfect击打) */
  if (s.screenFlash > 0) {
    ctx.globalAlpha = s.screenFlash;
    ctx.fillStyle = NEON_ABYSS_COLORS.WHITE;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    s.screenFlash -= 0.025;
  }
  /* 伪泛光(高性能设备) */
  if (s.quality.enablePseudoBloom) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.08;
    ctx.filter = `blur(${8 * dpr}px)`;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
};
