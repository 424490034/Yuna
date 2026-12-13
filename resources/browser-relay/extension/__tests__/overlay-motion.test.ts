/**
 * @jest-environment node
 */
// info 浮层指针动效：路径规划、时长钳制、缓动与减少动效下的直接落位

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 平面坐标 */
interface Point {
  x: number;
  y: number;
}

/** 一次移动的规划结果 */
interface Trip {
  durationMs: number;
  points: Point[];
  leanDeg: number[];
}

/** 动效模块接口 */
interface MotionApi {
  TRIP: { snapPx: number; steps: number; minMs: number; maxMs: number };
  minimumJerk(s: number): number;
  tripDuration(distance: number): number;
  planTrip(from: Point, to: Point): Trip;
  tripPointAt(trip: Trip, elapsedMs: number): Point;
  tripLeanAt(trip: Trip, elapsedMs: number): number;
  skipMotion(): boolean;
  animate(options: {
    durationMs: number;
    onFrame: (progress: number) => void;
    onDone?: () => void;
  }): { cancel: () => void };
  animateTrip(
    from: Point,
    to: Point,
    options: { onFrame: (point: Point, lean: number) => void; onDone?: () => void },
  ): { cancel: () => void; plan: Trip };
}

/** 在隔离上下文加载 motion.js，可注入减少动效与逐帧驱动 */
function loadMotion(options: { reduced?: boolean; hidden?: boolean } = {}): MotionApi {
  const file = path.join(__dirname, '..', 'overlay', 'motion.js');
  const code = readFileSync(file, 'utf8');
  let clock = 0;
  const context: Record<string, unknown> = {
    console,
    Math,
    Date,
    Number,
    Object,
    Array,
    JSON,
    document: { hidden: options.hidden === true },
    matchMedia: () => ({ matches: options.reduced === true }),
    requestAnimationFrame: (callback: (timestamp: number) => void) => {
      clock += 100;
      const at = clock;
      callback(at);
      return at;
    },
    cancelAnimationFrame: () => undefined,
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { overlay: { motion: MotionApi } };
  return relay.overlay.motion;
}

describe('浮层指针动效规划', () => {
  const motion = loadMotion();

  it('最小冲击缓动在两端归零并钳制越界输入', () => {
    expect(motion.minimumJerk(-1)).toBe(0);
    expect(motion.minimumJerk(0)).toBe(0);
    expect(motion.minimumJerk(1)).toBe(1);
    expect(motion.minimumJerk(2)).toBe(1);
    expect(motion.minimumJerk(0.5)).toBeCloseTo(0.5, 6);
  });

  it('移动时长随距离增长并钳制在上下限内', () => {
    expect(motion.tripDuration(0)).toBe(0);
    expect(motion.tripDuration(motion.TRIP.snapPx / 2)).toBe(0);
    expect(motion.tripDuration(1)).toBe(motion.TRIP.minMs);
    expect(motion.tripDuration(100000)).toBe(motion.TRIP.maxMs);
    expect(motion.tripDuration(400)).toBeGreaterThan(motion.tripDuration(50));
  });

  it('规划路径终点精确落在目标，倾角两端归零', () => {
    const from = { x: 10, y: 20 };
    const to = { x: 310, y: 220 };
    const trip = motion.planTrip(from, to);
    expect(trip.durationMs).toBeGreaterThan(0);
    expect(trip.points).toHaveLength(motion.TRIP.steps + 1);
    expect(trip.points[0]).toEqual(from);
    expect(trip.points[trip.points.length - 1]).toEqual(to);
    expect(trip.leanDeg[0]).toBe(0);
    expect(trip.leanDeg[trip.leanDeg.length - 1]).toBe(0);
  });

  it('按时间取点：起点、终点与中间值都在路径上', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 240, y: 180 };
    const trip = motion.planTrip(from, to);
    expect(motion.tripPointAt(trip, 0)).toEqual(from);
    expect(motion.tripPointAt(trip, trip.durationMs)).toEqual(to);
    expect(motion.tripPointAt(trip, trip.durationMs * 2)).toEqual(to);
    const mid = motion.tripPointAt(trip, trip.durationMs / 2);
    expect(mid.x).toBeGreaterThan(0);
    expect(mid.x).toBeLessThan(to.x);
    expect(motion.tripLeanAt(trip, 0)).toBe(0);
    expect(motion.tripLeanAt(trip, trip.durationMs)).toBe(0);
  });
});

describe('浮层指针动效播放', () => {
  it('逐帧回调位置并在结束时停在目标', () => {
    const motion = loadMotion();
    const from = { x: 0, y: 0 };
    const to = { x: 200, y: 150 };
    const frames: Point[] = [];
    let done = false;
    motion.animateTrip(from, to, {
      onFrame: (point) => frames.push(point),
      onDone: () => {
        done = true;
      },
    });
    expect(done).toBe(true);
    expect(frames.length).toBeGreaterThan(1);
    expect(frames[0]).toEqual(from);
    expect(frames[frames.length - 1]).toEqual(to);
  });

  it('减少动效时直接落到目标且只回调一次', () => {
    const motion = loadMotion({ reduced: true });
    expect(motion.skipMotion()).toBe(true);
    const to = { x: 120, y: 80 };
    const frames: Point[] = [];
    let done = 0;
    motion.animateTrip({ x: 0, y: 0 }, to, {
      onFrame: (point) => frames.push(point),
      onDone: () => {
        done += 1;
      },
    });
    expect(frames).toEqual([to]);
    expect(done).toBe(1);
  });

  it('页面不可见时跳过动效', () => {
    const motion = loadMotion({ hidden: true });
    expect(motion.skipMotion()).toBe(true);
  });

  it('animate 在时长为零时直接以完成进度回调', () => {
    const motion = loadMotion();
    const progress: number[] = [];
    motion.animate({
      durationMs: 0,
      onFrame: (value) => progress.push(value),
    });
    expect(progress).toEqual([1]);
  });
});
