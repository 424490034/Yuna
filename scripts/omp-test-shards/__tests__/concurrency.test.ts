/** 有界并发执行测试。 */
import { runWithConcurrency } from '../concurrency';

/** 可手动放行的挂起器。 */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('runWithConcurrency', () => {
  it('限制同时在途任务数并保持结果顺序', async () => {
    const gates = Array.from({ length: 6 }, deferred);
    let active = 0;
    let maxActive = 0;
    const pending = runWithConcurrency([0, 1, 2, 3, 4, 5], { limit: 2 }, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gates[item]?.promise;
      active -= 1;
      return item * 10;
    });
    // 先放行前两个，等待下一批进入后再放行全部
    gates[0]?.resolve();
    gates[1]?.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const gate of gates) {
      gate.resolve();
    }
    await expect(pending).resolves.toEqual([0, 10, 20, 30, 40, 50]);
    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it('limit 超过任务数时全部并行', async () => {
    const started: number[] = [];
    const results = await runWithConcurrency([1, 2, 3], { limit: 10 }, async (item) => {
      started.push(item);
      return item + 1;
    });
    expect(started).toEqual([1, 2, 3]);
    expect(results).toEqual([2, 3, 4]);
  });
});
