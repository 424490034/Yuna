// info 有界并发池 runLimit 测试

import { runLimit } from '../runLimit';

describe('runLimit', () => {
  // info 并发数不超过 limit 且全部执行
  it('并发数不超过 limit 且全部执行', async () => {
    let active = 0;
    let maxActive = 0;
    let done = 0;
    const tasks = Array.from({ length: 9 }, (_, i) => i);
    await runLimit(tasks, 4, async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      done += 1;
    });
    expect(maxActive).toBeLessThanOrEqual(4);
    expect(done).toBe(9);
  });

  // info 单项失败不中断整体
  it('单项失败不中断整体', async () => {
    const order: number[] = [];
    await runLimit([0, 1, 2, 3], 2, async (i) => {
      if (i === 1) throw new Error('boom');
      order.push(i);
    });
    expect(order.length).toBeGreaterThanOrEqual(2);
  });

  // info 空列表直接完成
  it('空列表直接完成', async () => {
    const worker = jest.fn();
    await runLimit([], 4, worker);
    expect(worker).not.toHaveBeenCalled();
  });

  // info 并发数大于列表长度时仍全部执行
  it('并发数大于列表长度时仍全部执行', async () => {
    let done = 0;
    await runLimit([1, 2, 3], 10, async () => {
      done += 1;
    });
    expect(done).toBe(3);
  });
});