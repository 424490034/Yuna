/** IdeAsyncJobManagerCore owner 屏障：结算等待、有界回收、状态迁移事件与有界 dispose。 */
import { IdeAsyncJobManagerCore, type IdeJobStatusChange } from '../asyncJobManagerCore';

/** 延迟工具 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 构造可手动结算的 job 工作体 */
function deferredRun(): { run: () => Promise<string>; finish: (value: string) => void } {
  let finish: (value: string) => void = () => {};
  const promise = new Promise<string>((resolve) => {
    finish = resolve;
  });
  return { run: () => promise, finish };
}

describe('IdeAsyncJobManagerCore owner 屏障', () => {
  it('waitForOwnerJobs 等到 owner 任务结算后才返回', async () => {
    const manager = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retryBaseMs: 10,
      retryMaxMs: 20,
    });
    const deferred = deferredRun();
    const job = manager.register({
      threadId: 't1',
      ownerId: 'owner-1',
      label: 'slow',
      run: deferred.run,
    });
    let settled = false;
    const waiting = manager.waitForOwnerJobs('owner-1').then(() => {
      settled = true;
    });
    await delay(10);
    expect(settled).toBe(false);
    deferred.finish('done');
    await waiting;
    expect(settled).toBe(true);
    expect(manager.get(job!.id)?.status).toBe('completed');
    await manager.dispose({ timeoutMs: 50 });
  });

  it('cancelAndReapOwnerJobs 截止后返回待结算 id 与完成信号', async () => {
    const manager = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retryBaseMs: 10,
      retryMaxMs: 20,
    });
    const deferred = deferredRun();
    const job = manager.register({
      threadId: 't1',
      ownerId: 'owner-2',
      label: 'stuck',
      // 忽略中止信号，模拟进程收尾缓慢
      run: async () => deferred.run(),
    });
    const result = await manager.cancelAndReapOwnerJobs('owner-2', Date.now() + 10);
    expect(result.settled).toBe(false);
    expect(result.pendingJobIds).toContain(job!.id);
    expect(manager.get(job!.id)?.status).toBe('cancelled');
    deferred.finish('late');
    await result.completion;
    // 已取消任务的工作体迟到返回不得改回 completed
    expect(manager.get(job!.id)?.status).toBe('cancelled');
    await manager.dispose({ timeoutMs: 50 });
  });

  it('状态迁移事件只在状态跨越时推送', async () => {
    const changes: IdeJobStatusChange[] = [];
    const manager = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retryBaseMs: 10,
      retryMaxMs: 20,
      onJobsChanged: (next) => changes.push(...next),
    });
    const deferred = deferredRun();
    const job = manager.register({
      threadId: 't1',
      ownerId: 'owner-3',
      label: 'once',
      run: deferred.run,
    });
    expect(changes.map((item) => item.status)).toEqual(['running']);
    deferred.finish('ok');
    await delay(20);
    expect(changes.map((item) => item.status)).toEqual(['running', 'completed']);
    expect(changes[1]?.ownerId).toBe('owner-3');
    // 结算后标记消费不改变状态，不得再推事件
    manager.markDelivered(job!.id);
    expect(changes.map((item) => item.status)).toEqual(['running', 'completed']);
    await manager.dispose({ timeoutMs: 50 });
  });

  it('dispose 等待 owner 任务结算后再清空', async () => {
    const manager = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retryBaseMs: 10,
      retryMaxMs: 20,
    });
    const deferred = deferredRun();
    const job = manager.register({
      threadId: 't1',
      ownerId: 'owner-4',
      label: 'dispose',
      run: deferred.run,
    });
    const disposing = manager.dispose({ timeoutMs: 1_000 });
    await delay(10);
    expect(manager.get(job!.id)?.status).toBe('cancelled');
    deferred.finish('done');
    await expect(disposing).resolves.toBe(true);
    expect(manager.get(job!.id)).toBeUndefined();
  });
});
