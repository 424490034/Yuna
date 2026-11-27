/**
 * physics/integrate 单元测试 —— 半隐式欧拉 + 子步防穿透。
 */
import { stepBody, computeSubstepCount } from '../integrate';
import { Bounds, DEFAULT_PET_PHYSICS, PetBody, PetPhysicsConfigInput } from '../constants';

/** 宽敞边界（远离各面，纯自由落体场景） */
const OPEN_BOUNDS: Bounds = { minX: 0, minY: 0, maxX: 10000, maxY: 10000 };

/** 构造刚体 */
function makeBody(overrides: Partial<PetBody> = {}): PetBody {
  return { x: 500, y: 5000, vx: 0, vy: 0, size: 100, resting: false, ...overrides };
}

describe('physics/integrate', () => {
  it('dt=0.016 两帧后 vy≈1400*0.032', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    let body = makeBody();
    body = stepBody(body, OPEN_BOUNDS, physics, 0.016);
    body = stepBody(body, OPEN_BOUNDS, physics, 0.016);
    expect(body.vy).toBeCloseTo(1400 * 0.032, 6);
  });

  it('dt=0.1 夹取为 0.05（vy 与位移均按 0.05 计算）', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const body = stepBody(makeBody(), OPEN_BOUNDS, physics, 0.1);
    expect(body.vy).toBeCloseTo(1400 * 0.05, 6);
    // 半隐式欧拉：位移=新速度×h，单子步时 y 增量 = g*h²
    expect(body.y).toBeCloseTo(5000 + 1400 * 0.05 * 0.05, 6);
  });

  it('computeSubstepCount：按最大位移拆分且受上限约束', () => {
    // 100px 位移 → ceil(100/8)=13，每子步 ≈7.69px ≤ SUBSTEP_PX
    expect(computeSubstepCount(2000, 0, 0.05)).toBe(13);
    // 1000px 位移 → 超过 SUBSTEP_MAX，夹取为 64
    expect(computeSubstepCount(0, 20000, 0.05)).toBe(64);
    // 零速度 → 1
    expect(computeSubstepCount(0, 0, 0.016)).toBe(1);
    // 5px 位移 → 1
    expect(computeSubstepCount(100, 100, 0.05)).toBe(1);
  });

  it('位移 1000px 分帧推进，终位置正确', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    let body = makeBody({ x: 500, vx: 2000 });
    for (let i = 0; i < 10; i++) {
      body = stepBody(body, OPEN_BOUNDS, physics, 0.05);
    }
    // 每帧 100px × 10 帧 = 1000px，子步不改变总位移
    expect(body.x).toBeCloseTo(1500, 6);
    expect(body.vy).toBeCloseTo(1400 * 0.5, 6);
  });

  it('高速撞墙不越界（子步防穿透）', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 2000 };
    let body = makeBody({ x: 900, y: 1000, vx: 2000 });
    body = stepBody(body, bounds, physics, 0.05);
    expect(body.x).toBeLessThanOrEqual(950 + 1e-9);
    expect(body.vx).toBeLessThan(0);
    for (let i = 0; i < 30; i++) {
      body = stepBody(body, bounds, physics, 0.05);
      expect(body.x).toBeLessThanOrEqual(950 + 1e-9);
      expect(body.x).toBeGreaterThanOrEqual(50 - 1e-9);
    }
  });

  it('高速落地不穿透地面', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    let body = makeBody({ x: 500, y: 900, vy: 5000 });
    for (let i = 0; i < 10; i++) {
      body = stepBody(body, bounds, physics, 0.05);
      expect(body.y).toBeLessThanOrEqual(950 + 1e-9);
    }
  });

  it('低速贴地判 resting 并清零速度', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    const body = makeBody({ x: 500, y: 950, vx: 10, vy: 0 });
    const next = stepBody(body, bounds, physics, 0.016);
    expect(next.resting).toBe(true);
    expect(next.vx).toBe(0);
    expect(next.vy).toBe(0);
    expect(next.y).toBeCloseTo(950, 9);
  });

  it('高速落地不判 resting 且正常反弹', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    const body = makeBody({ x: 500, y: 949, vy: 800 });
    const next = stepBody(body, bounds, physics, 0.016);
    expect(next.resting).toBe(false);
    expect(next.vy).toBeLessThan(0);
  });

  it('resting 状态保持静止（不累积重力）', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    const body = makeBody({ x: 500, y: 950, resting: true });
    const next = stepBody(body, bounds, physics, 0.016);
    expect(next.y).toBeCloseTo(950, 9);
    expect(next.vx).toBe(0);
    expect(next.vy).toBe(0);
    expect(next.resting).toBe(true);
  });

  it('纯函数：不修改入参 body', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const body = makeBody({ x: 500, y: 5000, vx: 100, vy: 100 });
    const snapshot = { ...body };
    stepBody(body, OPEN_BOUNDS, physics, 0.016);
    expect(body).toEqual(snapshot);
  });

  it('resting 临界：恰 RESTING_VX=20 / RESTING_VY=30 判静止（<= 语义）', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    // 贴地 (y+half=maxY) 且 vx=20/vy=30 恰达阈值 → resting
    const body = makeBody({ x: 500, y: 950, vx: 20, vy: 30 });
    const next = stepBody(body, bounds, physics, 0.0001);
    expect(next.resting).toBe(true);
    expect(next.vx).toBe(0);
    expect(next.vy).toBe(0);
  });

  it('resting 临界：超过阈值不判静止', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };
    const body = makeBody({ x: 500, y: 950, vx: 20.1, vy: 30.1 });
    const next = stepBody(body, bounds, physics, 0.0001);
    expect(next.resting).toBe(false);
  });

  it('dt=0 时不推进不崩溃', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const body = makeBody({ x: 500, y: 5000, vx: 100, vy: 100 });
    const next = stepBody(body, OPEN_BOUNDS, physics, 0);
    expect(next.x).toBe(500);
    expect(next.y).toBe(5000);
  });

  it('dt 负值夹取为 0（不推进不崩溃）', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const body = makeBody({ x: 500, y: 5000, vx: 100, vy: 100 });
    const next = stepBody(body, OPEN_BOUNDS, physics, -0.05);
    expect(next.x).toBe(500);
    expect(next.y).toBe(5000);
    // 重力按 0 时长累加，速度不变
    expect(next.vx).toBe(100);
    expect(next.vy).toBe(100);
  });
});
