/**
 * petDriverTick.test.ts — 桌宠物理驱动器单帧纯逻辑测试。
 *
 * 覆盖 brief Step 1 三断言：互撞后位置分离（两实例不重叠）、
 * 拖拽中不受重力（dragging 标志）、暂停（asleep）时完全冻结；
 * 另补刚性贴鼠标、拖拽实例不参与互撞、petCollision 开关等边界。
 */
import type { PetBody, PetPhysicsConfigInput } from '../../physics/constants';
import {
  PetDriverTickInstance,
  tickPetDriverInstances,
} from '../petDriverTick';

/** 构造刚体（默认窗口中部落地附近） */
const makeBody = (overrides: Partial<PetBody> = {}): PetBody => ({
  x: 100,
  y: 300,
  vx: 0,
  vy: 0,
  size: 100,
  resting: false,
  ...overrides,
});

/** 构造驱动器实例 */
const makeInstance = (
  overrides: Partial<PetDriverTickInstance> = {},
): PetDriverTickInstance => ({
  id: 'a',
  body: makeBody(),
  dragging: false,
  dragTarget: null,
  paused: false,
  ...overrides,
});

/** 默认边界（窗口内可活动区域） */
const BOUNDS = { minX: 0, minY: 0, maxX: 800, maxY: 600 };

/** 默认物理配置（与主进程默认值一致） */
const PHYSICS: PetPhysicsConfigInput = {
  gravity: 1400,
  restitution: 0.78,
  groundFriction: 2.5,
  ceilingBounce: true,
  throwPower: 1,
  petCollision: true,
  dragSpring: true,
};

/** 无重力物理（互撞/拖拽用例隔离重力） */
const PHYSICS_NO_GRAVITY: PetPhysicsConfigInput = { ...PHYSICS, gravity: 0 };

/** 单帧步长（约 60fps） */
const DT = 0.016;

describe('petDriverTick 单帧纯逻辑', () => {
  it('互撞后位置分离：两实例不再重叠（防粘连）', () => {
    const a = makeInstance({ id: 'a', body: makeBody({ x: 100, vx: 100 }) });
    const b = makeInstance({ id: 'b', body: makeBody({ x: 150 }) });

    const result = tickPetDriverInstances([a, b], DT, {
      bounds: BOUNDS,
      physics: PHYSICS_NO_GRAVITY,
    });

    // 分离后两实例中心距不小于半边长之和（AABB 不重叠）
    const halfSum = (a.body.size + b.body.size) / 2;
    expect(Math.abs(result[0].body.x - result[1].body.x)).toBeGreaterThanOrEqual(halfSum);
    // 速度按动量交换：动者减速、静者获得速度
    expect(result[0].body.vx).toBeLessThan(a.body.vx);
    expect(result[1].body.vx).toBeGreaterThan(0);
  });

  it('拖拽中不受重力：弹簧目标即当前位置时保持不动', () => {
    const dragging = makeInstance({
      id: 'drag',
      dragging: true,
      dragTarget: { x: 200, y: 300 },
      body: makeBody({ x: 200, y: 300 }),
    });
    const free = makeInstance({ id: 'free', body: makeBody({ x: 500, y: 300 }) });

    const result = tickPetDriverInstances([dragging, free], DT, {
      bounds: BOUNDS,
      physics: PHYSICS,
    });

    // 拖拽实例无重力位移、无重力速度累积
    expect(result[0].body.y).toBe(300);
    expect(result[0].body.vy).toBe(0);
    // 对照：自由实例同帧受重力下落
    expect(result[1].body.y).toBeGreaterThan(300);
  });

  it('asleep（paused）时暂停：位置与速度完全冻结', () => {
    const sleeping = makeInstance({
      id: 'sleep',
      paused: true,
      body: makeBody({ x: 100, y: 100, vx: 50, vy: 60 }),
    });

    const result = tickPetDriverInstances([sleeping], DT, {
      bounds: BOUNDS,
      physics: PHYSICS,
    });

    expect(result[0].body.x).toBe(100);
    expect(result[0].body.y).toBe(100);
    expect(result[0].body.vx).toBe(50);
    expect(result[0].body.vy).toBe(60);
    expect(result[0].body.resting).toBe(false);
  });

  it('dragSpring=false 时刚性贴鼠标：位置直达弹簧目标', () => {
    const rigid = makeInstance({
      id: 'rigid',
      dragging: true,
      dragTarget: { x: 400, y: 500 },
      body: makeBody({ x: 200, y: 300 }),
    });

    const result = tickPetDriverInstances([rigid], DT, {
      bounds: BOUNDS,
      physics: { ...PHYSICS, dragSpring: false },
    });

    expect(result[0].body.x).toBe(400);
    expect(result[0].body.y).toBe(500);
  });

  it('拖拽/暂停实例不参与互撞（弹簧主导，不被动量交换干扰）', () => {
    const dragging = makeInstance({
      id: 'drag',
      dragging: true,
      dragTarget: { x: 150, y: 300 },
      body: makeBody({ x: 150, y: 300 }),
    });
    const free = makeInstance({ id: 'free', body: makeBody({ x: 160, y: 300 }) });

    const result = tickPetDriverInstances([dragging, free], DT, {
      bounds: BOUNDS,
      physics: PHYSICS_NO_GRAVITY,
    });

    // 拖拽实例速度未被交换（仍为 0），位置未被动量分离推开
    expect(result[0].body.vx).toBe(0);
    expect(result[0].body.x).toBe(150);
  });

  it('physics.petCollision=false 时不做互撞', () => {
    const a = makeInstance({ id: 'a', body: makeBody({ x: 100, vx: 100 }) });
    const b = makeInstance({ id: 'b', body: makeBody({ x: 150 }) });

    const result = tickPetDriverInstances([a, b], DT, {
      bounds: BOUNDS,
      physics: { ...PHYSICS_NO_GRAVITY, petCollision: false },
    });

    expect(result[0].body.vx).toBe(100);
    expect(result[1].body.vx).toBe(0);
  });

  it('互撞使静止实例获得显著速度时解除 resting', () => {
    const moving = makeInstance({
      id: 'moving',
      body: makeBody({ x: 100, y: 550, vx: 300 }),
    });
    const resting = makeInstance({
      id: 'resting',
      body: makeBody({ x: 150, y: 550, vy: 0, resting: true }),
    });

    const result = tickPetDriverInstances([moving, resting], DT, {
      bounds: BOUNDS,
      physics: PHYSICS,
    });

    expect(result[1].body.resting).toBe(false);
  });
});

describe('对外 API 位置目标', () => {
  it('spring 模式朝目标移动且不受重力（y 向目标靠近）', () => {
    const inst = makeInstance({
      id: 'api',
      body: makeBody({ x: 100, y: 100 }),
      apiTarget: { x: 100, y: 300, mode: 'spring' },
    });

    const result = tickPetDriverInstances([inst], DT, {
      bounds: BOUNDS,
      physics: PHYSICS,
    });

    // 弹簧朝下目标推进，且不被重力额外拉低（无重力项叠加）
    expect(result[0].body.y).toBeGreaterThan(100);
    expect(result[0].body.y).toBeLessThan(300);
    expect(result[0].body.vy).toBeGreaterThan(0);
  });

  it('line 模式匀速直线逼近目标且单帧不越过', () => {
    const inst = makeInstance({
      id: 'api',
      body: makeBody({ x: 100, y: 300 }),
      apiTarget: { x: 105, y: 300, mode: 'line' },
    });

    const result = tickPetDriverInstances([inst], DT, {
      bounds: BOUNDS,
      physics: PHYSICS_NO_GRAVITY,
    });

    // 单帧步长很小（600px/s × 0.016s ≈ 9.6px），但距离仅 5px → 直接吸附到目标
    expect(result[0].body.x).toBe(105);
    expect(result[0].body.vx).toBe(0);
  });

  it('暂停实例即使有位置目标也完全冻结', () => {
    const inst = makeInstance({
      id: 'api',
      body: makeBody({ x: 100, y: 100 }),
      apiTarget: { x: 400, y: 400, mode: 'line' },
      paused: true,
    });

    const result = tickPetDriverInstances([inst], DT, {
      bounds: BOUNDS,
      physics: PHYSICS,
    });

    expect(result[0].body.x).toBe(100);
    expect(result[0].body.y).toBe(100);
  });

  it('位置目标被边界夹取（不越出窗口）', () => {
    const inst = makeInstance({
      id: 'api',
      body: makeBody({ x: 100, y: 300 }),
      apiTarget: { x: -500, y: 300, mode: 'line' },
    });

    const result = tickPetDriverInstances([inst], DT, {
      bounds: BOUNDS,
      physics: PHYSICS_NO_GRAVITY,
    });

    // 半边长 50 → 最小中心 x 为 50
    expect(result[0].body.x).toBeGreaterThanOrEqual(50);
  });
});

describe('petDriverTick 固定位置', () => {
  it('固定实例自由状态不重力下坠', () => {
    const inst = makeInstance({ id: 'fixed', fixed: true, body: makeBody({ x: 200, y: 200 }) });
    let current = inst;
    for (let i = 0; i < 120; i += 1) {
      current = tickPetDriverInstances([current], DT, { bounds: BOUNDS, physics: PHYSICS })[0];
    }
    expect(current.body.x).toBe(200);
    expect(current.body.y).toBe(200);
    expect(current.body.vx).toBe(0);
    expect(current.body.vy).toBe(0);
  });

  it('固定实例拖拽时仍跟手', () => {
    const inst = makeInstance({
      id: 'fixed',
      fixed: true,
      dragging: true,
      dragTarget: { x: 300, y: 300 },
      body: makeBody({ x: 200, y: 200 }),
    });
    const result = tickPetDriverInstances([inst], DT, { bounds: BOUNDS, physics: PHYSICS })[0];
    expect(result.body.x).toBeGreaterThan(200);
    expect(result.body.y).toBeGreaterThan(200);
  });
});
