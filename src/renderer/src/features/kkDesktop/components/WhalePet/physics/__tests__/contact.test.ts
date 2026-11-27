/**
 * physics/contact 单元测试 —— AABB 边界接触响应。
 */
import { resolveContact } from '../contact';
import { DEFAULT_PET_PHYSICS, PetPhysicsConfigInput } from '../constants';

describe('physics/contact', () => {
  it('左墙 vx<0 反弹为 vx*-0.78', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const out = resolveContact(-100, 0, 'left', physics, 0.016);
    expect(out.vx).toBeCloseTo(-100 * -0.78, 9);
    expect(out.vy).toBe(0);
  });

  it('左墙但 vx>0（正在离开）不反弹', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const out = resolveContact(50, 0, 'left', physics, 0.016);
    expect(out.vx).toBe(50);
  });

  it('右墙 vx>0 反弹为 vx*-0.78', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const out = resolveContact(100, 0, 'right', physics, 0.016);
    expect(out.vx).toBeCloseTo(100 * -0.78, 9);
  });

  it('地面上 vx 按 groundFriction/s 指数衰减且 vy 反弹', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const out = resolveContact(100, 300, 'bottom', physics, 0.016);
    expect(out.vy).toBeCloseTo(-300 * 0.78, 9);
    expect(out.vx).toBeCloseTo(100 * Math.exp(-2.5 * 0.016), 9);
  });

  it('触顶 ceilingBounce=true 时反弹', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const out = resolveContact(0, -200, 'top', physics, 0.016);
    expect(out.vy).toBeCloseTo(200 * 0.78, 9);
  });

  it('ceilingBounce=false 顶部 clamp 不反弹', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS, ceilingBounce: false };
    const out = resolveContact(30, -200, 'top', physics, 0.016);
    expect(out.vy).toBe(0);
    expect(out.vx).toBe(30);
  });

  it('纯函数：不修改入参', () => {
    const physics: PetPhysicsConfigInput = { ...DEFAULT_PET_PHYSICS };
    const snapshot: PetPhysicsConfigInput = { ...physics };
    resolveContact(-100, 0, 'left', physics, 0.016);
    expect(physics).toEqual(snapshot);
  });
});
