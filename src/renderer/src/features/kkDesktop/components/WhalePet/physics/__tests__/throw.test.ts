/**
 * physics/throw 单元测试 —— 轨迹窗口甩抛初速。
 */
import { computeThrowVelocity } from '../throw';
import { TrackPoint } from '../constants';

/** 构造均匀 +x 轨迹（速度 speed px/s，采样间隔 16ms，共 200ms 窗口） */
function uniformTrack(speed: number): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (let t = 0; t <= 200; t += 16) {
    points.push({ x: (speed * t) / 1000, y: 0, t });
  }
  return points;
}

describe('physics/throw', () => {
  it('均匀 600px/s 轨迹 → 初速≈600 且非 gentle', () => {
    const out = computeThrowVelocity(uniformTrack(600), 1);
    expect(out.vx).toBeCloseTo(600, 1);
    expect(out.vy).toBeCloseTo(0, 6);
    expect(out.gentle).toBe(false);
  });

  it('均匀 300px/s 轨迹（<500）→ gentle=true', () => {
    const out = computeThrowVelocity(uniformTrack(300), 1);
    expect(out.vx).toBeCloseTo(300, 1);
    expect(out.gentle).toBe(true);
  });

  it('throwPower 作为初速倍率', () => {
    const out = computeThrowVelocity(uniformTrack(600), 2);
    expect(out.vx).toBeCloseTo(1200, 1);
    expect(out.gentle).toBe(false);
  });

  it('超高速轨迹受 THROW_CAP=3600 软上限约束', () => {
    const out = computeThrowVelocity(uniformTrack(6000), 1);
    expect(out.vx).toBeCloseTo(3600, 6);
  });

  it('方向取轨迹末段方向（-y 匀速上抛）', () => {
    const track: TrackPoint[] = [];
    for (let t = 0; t <= 200; t += 16) {
      track.push({ x: 0, y: (-600 * t) / 1000, t });
    }
    const out = computeThrowVelocity(track, 1);
    expect(out.vy).toBeCloseTo(-600, 1);
    expect(out.vx).toBeCloseTo(0, 6);
  });

  it('空轨迹 / 单点轨迹 → 温柔放下', () => {
    expect(computeThrowVelocity([], 1)).toEqual({ vx: 0, vy: 0, gentle: true });
    expect(computeThrowVelocity([{ x: 0, y: 0, t: 0 }], 1)).toEqual({ vx: 0, vy: 0, gentle: true });
  });

  it('窗口外旧采样点不参与计算', () => {
    const track: TrackPoint[] = [
      { x: 0, y: 0, t: 0 },
      { x: 10000, y: 0, t: 50 },
      // 之后静止 200ms
      { x: 10000, y: 0, t: 250 },
      { x: 10000, y: 0, t: 266 },
    ];
    const out = computeThrowVelocity(track, 1);
    expect(out.gentle).toBe(true);
    expect(out.vx).toBeCloseTo(0, 6);
  });

  it('往返轨迹（前进后退同幅度）→ gentle=true 且速度零', () => {
    // 窗口末端前 150ms 段为「出去又回来」：150ms 端点位移为 0、峰值速度高
    // 采样覆盖 0~250ms（真实指针采样持续到松手前最后一帧）
    const track: TrackPoint[] = [
      { x: 0, y: 0, t: 0 },
      { x: 50, y: 0, t: 50 },
      { x: 100, y: 0, t: 100 },
      { x: 150, y: 0, t: 150 },
      { x: 50, y: 0, t: 200 },
      { x: 100, y: 0, t: 250 },
    ];
    const out = computeThrowVelocity(track, 1);
    expect(out.gentle).toBe(true);
    expect(out.vx).toBeCloseTo(0, 6);
    expect(out.vy).toBeCloseTo(0, 6);
  });

  it('速度恰 = THROW_MIN=500 → 非 gentle（< 语义锁定）', () => {
    const out = computeThrowVelocity(uniformTrack(500), 1);
    expect(out.vx).toBeCloseTo(500, 6);
    expect(out.gentle).toBe(false);
  });
});
