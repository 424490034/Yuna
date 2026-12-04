// info 后台任务投递按线程隔离测试
// info 单个线程投递阻塞时，其他线程的结算结果必须继续投递（不全局队头阻塞）
import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';

// info 短延时工具
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// info 轮询等待条件成立
async function waitFor(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor 超时：条件未在限时内成立');
    }
    await delay(10);
  }
}

describe('IdeAsyncJobManagerCore 投递线程隔离', () => {
  it('单线程投递阻塞不阻塞其他线程且线程内保持 FIFO', async () => {
    const delivered: string[] = [];
    let releaseBlocked: (() => void) | null = null;
    let t1Blocked = false;
    const blocked = new Promise<void>((resolve) => {
      releaseBlocked = resolve;
    });

    const manager = new IdeAsyncJobManagerCore({
      retryBaseMs: 10,
      retryMaxMs: 50,
      onDeliver: async (info) => {
        delivered.push(info.jobId);
        // info t1 首条投递长期阻塞，模拟线程忙/长时间开轮
        if (info.threadId === 't1' && !t1Blocked) {
          t1Blocked = true;
          await blocked;
        }
      },
    });

    const j1 = manager.register({
      threadId: 't1',
      label: 'long',
      run: async () => 'A',
    });
    const j2 = manager.register({
      threadId: 't2',
      label: 'other',
      run: async () => 'B',
    });

    expect(j1).not.toBeNull();
    expect(j2).not.toBeNull();

    // info t1 在途阻塞期间，t2 的投递必须已送达
    await waitFor(() => delivered.includes(j2!.id));
    expect(delivered.filter((id) => id === j1!.id)).toHaveLength(1);

    // info 同线程第二条进入队列，但在首条投递完成前不得投递
    const j3 = manager.register({
      threadId: 't1',
      label: 'queued',
      run: async () => 'C',
    });
    expect(j3).not.toBeNull();
    await delay(40);
    expect(delivered).not.toContain(j3!.id);

    const stats = manager.getDeliveryQueueStats();
    expect(stats.threads.some((row) => row.threadId === 't1' && row.delivering)).toBe(
      true,
    );

    // info 释放后 t1 队列按 FIFO 推进
    releaseBlocked!();
    await waitFor(
      () =>
        delivered.filter((id) => id === j1!.id).length === 1 &&
        delivered.filter((id) => id === j3!.id).length === 1,
    );
    expect(delivered.indexOf(j1!.id)).toBeLessThan(delivered.indexOf(j3!.id));
    expect(manager.getDeliveryQueueStats().total).toBe(0);

    void manager.dispose();
  });

  it('drainDeliveries 在单线程阻塞时按截止返回未完成，释放后完成排空', async () => {
    const delivered: string[] = [];
    let releaseBlocked: (() => void) | null = null;
    let t1Blocked = false;
    const gate = new Promise<void>((resolve) => {
      releaseBlocked = resolve;
    });

    const manager = new IdeAsyncJobManagerCore({
      retryBaseMs: 10,
      retryMaxMs: 50,
      onDeliver: async (info) => {
        delivered.push(info.jobId);
        // info t1 首条投递长期阻塞，t2 不受影响继续投递
        if (info.threadId === 't1' && !t1Blocked) {
          t1Blocked = true;
          await gate;
        }
      },
    });

    const j1 = manager.register({
      threadId: 't1',
      label: 'blocked',
      run: async () => 'A',
    });
    const j2 = manager.register({
      threadId: 't2',
      label: 'ok',
      run: async () => 'B',
    });

    // info t2 已送达，t1 在途阻塞：有界排空按截止返回未完成
    await waitFor(() => delivered.includes(j2!.id));
    const partial = await manager.drainDeliveries({ timeoutMs: 30 });
    expect(partial.drained).toBe(false);
    expect(partial.pendingJobIds).toEqual([j1!.id]);

    // info 释放阻塞后 drain 完成，队列清空
    releaseBlocked!();
    const drained = await manager.drainDeliveries({ timeoutMs: 1000 });
    expect(drained.drained).toBe(true);
    expect(manager.hasPendingDeliveries()).toBe(false);
    void manager.dispose();
  });
});
