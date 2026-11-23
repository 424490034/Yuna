// info update 合帧器单测：有序派发、硬上限立即冲刷、高水位背压、释放停止派发

import { OrderedUpdateBatcher } from '../orderedUpdateBatcher';

// info 等待指定毫秒
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('OrderedUpdateBatcher', () => {
  it('窗口内批量派发且严格保持入队顺序', async () => {
    const received: number[] = [];
    const batcher = new OrderedUpdateBatcher<number>({
      dispatch: (item) => received.push(item),
      intervalMs: 10,
      maxPending: 100,
      highWater: 50,
    });
    for (let i = 0; i < 5; i += 1) {
      batcher.enqueue(i);
    }
    // info 未到窗口前不应派发
    expect(received).toEqual([]);
    await delay(30);
    expect(received).toEqual([0, 1, 2, 3, 4]);
    batcher.dispose();
  });

  it('积压达到硬上限立即冲刷', () => {
    const received: number[] = [];
    const batcher = new OrderedUpdateBatcher<number>({
      dispatch: (item) => received.push(item),
      intervalMs: 1000,
      maxPending: 3,
      highWater: 2,
    });
    batcher.enqueue(1);
    batcher.enqueue(2);
    expect(received).toEqual([]);
    batcher.enqueue(3);
    expect(received).toEqual([1, 2, 3]);
    batcher.dispose();
  });

  it('高水位只触发一次暂停，冲刷后恢复一次', async () => {
    let pauses = 0;
    let drains = 0;
    const batcher = new OrderedUpdateBatcher<number>({
      dispatch: () => undefined,
      intervalMs: 10,
      maxPending: 100,
      highWater: 2,
      onHighWater: () => {
        pauses += 1;
      },
      onDrained: () => {
        drains += 1;
      },
    });
    batcher.enqueue(1);
    batcher.enqueue(2);
    batcher.enqueue(3);
    expect(pauses).toBe(1);
    await delay(30);
    expect(drains).toBe(1);
    batcher.dispose();
  });

  it('dispose 后丢弃积压且不再派发', async () => {
    const received: number[] = [];
    const batcher = new OrderedUpdateBatcher<number>({
      dispatch: (item) => received.push(item),
      intervalMs: 10,
    });
    batcher.enqueue(1);
    batcher.dispose();
    await delay(30);
    expect(received).toEqual([]);
    // info dispose 后再入队也不派发
    batcher.enqueue(2);
    await delay(20);
    expect(received).toEqual([]);
  });
});
