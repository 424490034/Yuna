/**
 * physics/constants 数值锁定测试 —— 防止物理精确值被意外修改。
 */
import {
  GRAVITY,
  RESTITUTION,
  GROUND_FRICTION,
  DRAG_SPRING_K,
  DRAG_SPRING_C,
  SUBSTEP_PX,
  SUBSTEP_MAX,
  THROW_CAP,
  THROW_MIN,
  COLLISION_E,
  SQUASH_MS,
  TRACK_MS,
  DT_MAX,
  DEFAULT_PET_PHYSICS,
} from '../constants';

describe('physics/constants 精确值锁定', () => {
  it('核心常量与规格一致', () => {
    expect(GRAVITY).toBe(1400);
    expect(RESTITUTION).toBe(0.78);
    expect(GROUND_FRICTION).toBe(2.5);
    expect(DRAG_SPRING_K).toBe(200);
    expect(DRAG_SPRING_C).toBe(30);
    expect(SUBSTEP_PX).toBe(8);
    expect(SUBSTEP_MAX).toBe(64);
    expect(THROW_CAP).toBe(3600);
    expect(THROW_MIN).toBe(500);
    expect(COLLISION_E).toBe(0.995);
    expect(SQUASH_MS).toBe(220);
    expect(TRACK_MS).toBe(200);
    expect(DT_MAX).toBe(0.05);
  });

  it('默认物理参数与主进程契约一致', () => {
    expect(DEFAULT_PET_PHYSICS).toEqual({
      gravity: 1400,
      restitution: 0.78,
      groundFriction: 2.5,
      ceilingBounce: true,
      throwPower: 1.0,
      petCollision: true,
      dragSpring: true,
    });
  });
});
