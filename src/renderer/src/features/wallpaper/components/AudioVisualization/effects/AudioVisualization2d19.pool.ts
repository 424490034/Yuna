import type { Note, HitEffect, Particle, StarPoint, RenderState } from './AudioVisualization2d19.types';
import { QUALITY_PRESETS } from './AudioVisualization2d19.constants';

/** 音符对象池最大容量 */
const MAX_NOTES = 100;
/** 击打特效对象池最大容量 */
const MAX_HITS = 50;
/** 粒子对象池最大容量 */
const MAX_PARTICLES = 400;
/** 星空点对象池最大容量 */
const MAX_STARS = 80;

/** 创建空闲音符对象 */
const createNote = (): Note => ({
  trackIndex: 0,
  z: 0,
  speed: 0,
  color: '',
  dimColor: '',
  darkColor: '',
  type: 'normal',
  trail: [],
  active: false,
});

/** 创建空闲击打特效对象 */
const createHit = (): HitEffect => ({
  trackIndex: 0,
  life: 0,
  type: 'normal',
  color: '',
  active: false,
});

/** 创建空闲粒子对象 */
const createParticle = (): Particle => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  life: 0,
  color: '',
  size: 0,
  trail: [],
  active: false,
});

/** 创建空闲星空点对象 */
const createStar = (): StarPoint => ({
  x: 0,
  y: 0,
  size: 0,
  baseAlpha: 0,
  driftX: 0,
  driftY: 0,
  active: false,
});

/** 初始化渲染状态(含对象池预分配) */
export const createRenderState = (quality: string = 'high'): RenderState => ({
  dpr: window.devicePixelRatio || 1,
  notes: Array.from({ length: MAX_NOTES }, createNote),
  hits: Array.from({ length: MAX_HITS }, createHit),
  particles: Array.from({ length: MAX_PARTICLES }, createParticle),
  stars: Array.from({ length: MAX_STARS }, createStar),
  lastSpawnTime: [0, 0, 0, 0],
  gridOffset: 0,
  screenFlash: 0,
  trackBrightness: [0.6, 0.6, 0.6, 0.6],
  initialized: false,
  quality: QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.high,
});

/** 从对象池获取空闲项 */
export const acquireFromPool = <T extends { active: boolean }>(pool: T[]): T | undefined => {
  return pool.find(item => !item.active);
};

/** 遍历对象池活跃项 */
export const forEachActive = <T extends { active: boolean }>(pool: T[], fn: (item: T) => void) => {
  for (const item of pool) {
    if (item.active) fn(item);
  }
};

/** 统计对象池活跃数量 */
export const activeCount = <T extends { active: boolean }>(pool: T[]): number => {
  let count = 0;
  for (const item of pool) {
    if (item.active) count++;
  }
  return count;
};
