/**
 * physics/spring 单元测试 —— 过阻尼弹簧单步。
 */
import { springStep } from '../spring';

describe('physics/spring', () => {
  it('初速为零时按公式给出加速度冲量', () => {
    // v=0, x=0, target=100, dt=0.016, power=1 → (100*200-0)*0.016 = 320
    const out = springStep(0, 0, 100, 0.016, 1);
    expect(out).toBeCloseTo(320, 9);
  });

  it('通用公式：v + ((target-x)*K - v*C)*power*dt', () => {
    // v=10, x=20, target=100, dt=0.025, power=0.5
    // → 10 + (80*200 - 10*30)*0.5*0.025 = 10 + (16000-300)*0.0125 = 206.25
    const out = springStep(10, 20, 100, 0.025, 0.5);
    expect(out).toBeCloseTo(206.25, 9);
  });

  it('power=0（拖拽弹簧关闭）时速度不变', () => {
    const out = springStep(42, 0, 100, 0.016, 0);
    expect(out).toBe(42);
  });
});
