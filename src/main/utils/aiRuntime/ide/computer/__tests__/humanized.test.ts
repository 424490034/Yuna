/**
 * @jest-environment node
 */
// info 人类化指针轨迹用例：确定性、边界内、最小步数与同点零移动

import { planPointerPath } from '../humanized';

/** 固定随机源（返回 0.5，保持轨迹对称） */
const CENTER_RANDOM = (): number => 0.5;

describe('planPointerPath', () => {
  it('同点移动返回单点轨迹', () => {
    const points = planPointerPath({ x: 10, y: 20 }, { x: 10, y: 20 });
    expect(points).toEqual([{ x: 10, y: 20 }]);
  });

  it('轨迹起点与终点精确落在目标上', () => {
    const points = planPointerPath({ x: 0, y: 0 }, { x: 320, y: 180 }, {
      random: CENTER_RANDOM,
    });
    expect(points.length).toBeGreaterThan(2);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points.at(-1)).toEqual({ x: 320, y: 180 });
  });

  it('所有中间点都在起止包围盒内', () => {
    const points = planPointerPath({ x: 100, y: 90 }, { x: 40, y: 300 }, {
      random: () => 0.9,
    });
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(40);
      expect(point.x).toBeLessThanOrEqual(100);
      expect(point.y).toBeGreaterThanOrEqual(90);
      expect(point.y).toBeLessThanOrEqual(300);
    }
  });

  it('长距离按上限截断步数，短距离按最小步数', () => {
    const long = planPointerPath({ x: 0, y: 0 }, { x: 4000, y: 4000 }, {
      random: CENTER_RANDOM,
      maxSteps: 20,
    });
    expect(long.length).toBeLessThanOrEqual(21);
    const short = planPointerPath({ x: 0, y: 0 }, { x: 4, y: 3 }, {
      random: CENTER_RANDOM,
      minSteps: 3,
    });
    expect(short.length).toBeGreaterThanOrEqual(4);
  });

  it('相同入参产生相同轨迹（可测试的确定性）', () => {
    const first = planPointerPath({ x: 5, y: 8 }, { x: 640, y: 480 }, {
      random: () => 0.25,
    });
    const second = planPointerPath({ x: 5, y: 8 }, { x: 640, y: 480 }, {
      random: () => 0.25,
    });
    expect(second).toEqual(first);
  });
});
