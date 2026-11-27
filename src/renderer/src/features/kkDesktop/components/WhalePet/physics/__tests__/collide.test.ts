/**
 * physics/collide 单元测试 —— 双 AABB 互撞（法向动量公式）。
 */
import { resolveCollision } from '../collide';
import { PetBody } from '../constants';

/** 构造刚体 */
function makeBody(overrides: Partial<PetBody> = {}): PetBody {
  return { x: 0, y: 0, vx: 0, vy: 0, size: 100, resting: false, ...overrides };
}

describe('physics/collide', () => {
  it('等质量对撞：v1n=100, v2n=-100 交换后≈±99.5', () => {
    const a = makeBody({ x: 90, vx: 100, vy: 50 });
    const b = makeBody({ x: 110, vx: -100, vy: -30 });
    const [na, nb] = resolveCollision(a, b);
    expect(na.vx).toBeCloseTo(-99.5, 6);
    expect(nb.vx).toBeCloseTo(99.5, 6);
    // 切向分量保留
    expect(na.vy).toBe(50);
    expect(nb.vy).toBe(-30);
  });

  it('质量不等按动量公式精确求解（m∝size²）', () => {
    // m1=40000, m2=10000, e=0.995：v1n=100, v2n=0
    const a = makeBody({ x: 100, size: 200, vx: 100 });
    const b = makeBody({ x: 200, size: 100, vx: 0 });
    const [na, nb] = resolveCollision(a, b);
    expect(na.vx).toBeCloseTo(60.1, 6);
    expect(nb.vx).toBeCloseTo(159.6, 6);
  });

  it('无重叠时不触发碰撞', () => {
    const a = makeBody({ x: 0, vx: 100 });
    const b = makeBody({ x: 300, vx: -100 });
    const [na, nb] = resolveCollision(a, b);
    expect(na.vx).toBe(100);
    expect(nb.vx).toBe(-100);
  });

  it('x 向不重叠（仅 y 向重叠）时不触发碰撞', () => {
    const a = makeBody({ x: 0, y: 0, vx: 100 });
    const b = makeBody({ x: 50, y: 500, vx: -100 });
    const [na, nb] = resolveCollision(a, b);
    expect(na.vx).toBe(100);
    expect(nb.vx).toBe(-100);
  });

  it('纯函数：不修改入参 body', () => {
    const a = makeBody({ x: 90, vx: 100 });
    const b = makeBody({ x: 110, vx: -100 });
    const sa = { ...a };
    const sb = { ...b };
    resolveCollision(a, b);
    expect(a).toEqual(sa);
    expect(b).toEqual(sb);
  });
});
