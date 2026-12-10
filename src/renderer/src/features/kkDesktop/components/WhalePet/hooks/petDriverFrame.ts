/**
 * petDriverFrame — 驱动器单帧后半段：写回/落地挤压/朝向/快照发布。
 *
 * 输入 tick 前后实例数组与挤压状态，输出新快照数组；
 * 挤压状态作为独立参数传入由调用方持久化（保持纯数据操作）。
 */
import { SQUASH_MS, SQUASH_SPEED_MIN, type PetBody } from '../physics/constants';
import { squashScale } from '../physics/squash';
import type { DriverInstance } from './petDriverInstance';

/** 驱动器渲染快照（每帧发布；x/y 为窗口内中心坐标） */
export type PetDriverSnapshot = {
  /** 实例唯一 id */
  id: string;
  /** 中心 x（窗口内） */
  x: number;
  /** 中心 y（窗口内） */
  y: number;
  /** 实例边长（px） */
  size: number;
  /** 朝向 */
  facing: 'left' | 'right';
  /** 挤压 scaleY（1=无挤压） */
  scaleY: number;
  /** 是否贴边收起中 */
  peeked: boolean;
  /** 水平速度（世界坐标 px/s；跨窗碰撞动量上报） */
  vx: number;
  /** 竖直速度（世界坐标 px/s） */
  vy: number;
};

/** 帧后半段入参 */
export type FrameWritebackInput = {
  /** tick 前实例数组（写回目标与挤压状态载体） */
  instances: DriverInstance[];
  /** tick 前刚体快照（落地检测对照） */
  before: PetBody[];
  /** tick 后刚体快照（顺序与 instances 一致） */
  after: PetBody[];
  /** 当前帧时间戳（performance.now） */
  now: number;
  /** 漫游速度回调（每实例喂 |vx|） */
  onLocomotion: (speed: number) => void;
};

/** 减弱动态媒体查询（模块级缓存 MediaQueryList，matches 为实时值；动画热路径每帧读，禁止重复查询） */
const REDUCED_MOTION_QUERY =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

/** 是否系统减弱动态（挤压演出跳过） */
const prefersReducedMotion = (): boolean => REDUCED_MOTION_QUERY?.matches ?? false;

/** 朝向翻转水平速度阈值（px/s，低于该值保持当前朝向） */
const FACING_VX_THRESHOLD = 30;

/** 帧后半段：写回刚体 + 落地挤压结算 + 朝向翻转 + 构建渲染快照 */
export function writebackAndSnapshot(input: FrameWritebackInput): PetDriverSnapshot[] {
  const { instances, before, after, now, onLocomotion } = input;
  /** 输出快照数组 */
  const snapshots: PetDriverSnapshot[] = [];
  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    const prev = before[i];
    const next = after[i];
    // 落地挤压：由运动转为静止且落地速度达标
    if (!prev.resting && next.resting && prev.vy >= SQUASH_SPEED_MIN) {
      inst.squash = { landSpeed: prev.vy, startAt: now };
    }
    if (inst.squash && now - inst.squash.startAt >= SQUASH_MS) {
      inst.squash = null;
    }
    inst.body = next;
    // 朝向：显著水平速度驱动翻转，低速保持
    if (Math.abs(next.vx) > FACING_VX_THRESHOLD) {
      inst.facing = next.vx > 0 ? 'right' : 'left';
    }
    // 漫游速度回调（动画 moves 池判定）
    onLocomotion(Math.abs(next.vx));
    /** 挤压 scaleY（减弱动态时恒 1） */
    const scaleY = inst.squash
      ? squashScale(inst.squash.landSpeed, now - inst.squash.startAt, prefersReducedMotion())
      : 1;
    snapshots.push({
      id: inst.id,
      x: next.x,
      y: next.y,
      size: next.size,
      facing: inst.facing,
      scaleY,
      peeked: inst.peekSide !== null,
      vx: next.vx,
      vy: next.vy,
    });
  }
  return snapshots;
}
