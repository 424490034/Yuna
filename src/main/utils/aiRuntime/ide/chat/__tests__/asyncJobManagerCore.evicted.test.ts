// info 后台任务驱逐墓碑：到期/清理原因、投递标记、上限淘汰、owner 隔离与立即回收清投递
import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';

/** 短延时工具 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 构造管理器的快捷工厂（可覆盖投递 sink 与回收窗口） */
function createManager(
  overrides: Partial<{
    onDeliver: (info: { jobId: string }, text: string) => Promise<void>;
    retentionMs: number;
    consumedEvictionMs: number;
  }> = {},
): IdeAsyncJobManagerCore {
  return new IdeAsyncJobManagerCore({
    onDeliver: overrides.onDeliver ?? (async () => undefined),
    retryBaseMs: 10,
    retryMaxMs: 50,
    ...(overrides.retentionMs !== undefined
      ? { retentionMs: overrides.retentionMs }
      : {}),
    ...(overrides.consumedEvictionMs !== undefined
      ? { consumedEvictionMs: overrides.consumedEvictionMs }
      : {}),
  });
}

describe('IdeAsyncJobManagerCore 驱逐墓碑', () => {
  it('retention 到期回收后保留 expired 墓碑与未投递标记', async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const mgr = createManager({
      retentionMs: 20,
      onDeliver: async () => {
        await gate;
      },
    });
    const job = mgr.register({
      threadId: 't1',
      ownerId: 'owner-a',
      label: '慢任务',
      run: async () => 'ok',
    });
    await delay(60);
    // info 行已回收但墓碑仍可按 id 查到
    expect(mgr.get(job!.id)).toBeUndefined();
    const record = mgr.getEvictedJob(job!.id);
    expect(record).toMatchObject({
      id: job!.id,
      type: 'bash',
      label: '慢任务',
      ownerId: 'owner-a',
      status: 'completed',
      delivered: false,
      reason: 'expired',
    });
    expect(typeof record?.endTime).toBe('number');
    expect(typeof record?.evictedAt).toBe('number');
    expect(mgr.getEvictedJobs().map((item) => item.id)).toEqual([job!.id]);
    release!();
    await delay(10);
    await mgr.dispose({ timeoutMs: 50 });
  });

  it('已投递结果回收时墓碑记录 delivered=true', async () => {
    const mgr = createManager({ consumedEvictionMs: 20 });
    const job = mgr.register({
      threadId: 't1',
      ownerId: 'owner-b',
      label: '快任务',
      run: async () => 'ok',
    });
    await delay(10);
    expect(mgr.get(job!.id)?.delivered).toBe(true);
    await delay(60);
    expect(mgr.get(job!.id)).toBeUndefined();
    const record = mgr.getEvictedJob(job!.id);
    expect(record).toMatchObject({
      id: job!.id,
      status: 'completed',
      delivered: true,
      reason: 'expired',
    });
    await mgr.dispose({ timeoutMs: 50 });
  });

  it('evictCompletedJobs 立即回收并清空排队投递，墓碑记录 cleared', async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const mgr = createManager({
      onDeliver: async () => {
        await gate;
      },
    });
    const job = mgr.register({
      threadId: 't1',
      ownerId: 'owner-c',
      label: '待回收',
      run: async () => 'ok',
    });
    await delay(20);
    // info 结算后投递在途，队列条目仍存在
    expect(mgr.isDeliveryPending(job!.id)).toBe(true);
    expect(mgr.evictCompletedJobs({ ownerId: 'owner-c' })).toBe(1);
    expect(mgr.get(job!.id)).toBeUndefined();
    expect(mgr.isDeliveryPending(job!.id)).toBe(false);
    expect(mgr.getDeliveryQueueStats().total).toBe(0);
    expect(mgr.getEvictedJob(job!.id)).toMatchObject({
      id: job!.id,
      status: 'completed',
      ownerId: 'owner-c',
      delivered: false,
      reason: 'cleared',
    });
    release!();
    await delay(10);
    await mgr.dispose({ timeoutMs: 50 });
  });

  it('墓碑数量超过 256 时按回收顺序淘汰最旧记录', async () => {
    // info 投递保持挂起：确保回收动作不会因投递完成而提前改写行
    const mgr = createManager({
      onDeliver: () => new Promise<void>(() => undefined),
    });
    const ids: string[] = [];
    for (let index = 0; index < 257; index += 1) {
      const id = `job_limit_${index}`;
      ids.push(id);
      mgr.restoreInterrupted({
        id,
        threadId: 'owner-limit',
        type: 'bash',
        label: `任务 ${index}`,
        startTime: index,
        reason: '中断',
      });
    }
    expect(mgr.evictCompletedJobs({ ownerId: 'owner-limit' })).toBe(257);
    expect(mgr.getEvictedJobs({ ownerId: 'owner-limit' })).toHaveLength(256);
    expect(mgr.getEvictedJob(ids[0]!)).toBeUndefined();
    expect(mgr.getEvictedJob(ids[1]!)).toBeDefined();
    expect(mgr.getEvictedJob(ids[256]!)?.id).toBe(ids[256]);
    await mgr.dispose({ timeoutMs: 50 });
  });

  it('墓碑按 owner 隔离，跨 owner 查不到也清理不到', async () => {
    const mgr = createManager();
    mgr.restoreInterrupted({
      id: 'job_owner_a',
      threadId: 'owner-a',
      type: 'bash',
      label: 'a',
      startTime: 1,
      reason: '中断',
    });
    mgr.restoreInterrupted({
      id: 'job_owner_b',
      threadId: 'owner-b',
      type: 'bash',
      label: 'b',
      startTime: 2,
      reason: '中断',
    });
    expect(mgr.evictCompletedJobs({ ownerId: 'owner-a' })).toBe(1);
    expect(mgr.get('job_owner_a')).toBeUndefined();
    // info owner-b 的任务不受 owner-a 的清理影响
    expect(mgr.get('job_owner_b')?.status).toBe('failed');
    expect(mgr.getEvictedJob('job_owner_a', { ownerId: 'owner-b' })).toBeUndefined();
    expect(mgr.getEvictedJob('job_owner_a', { ownerId: 'owner-a' })?.id).toBe(
      'job_owner_a',
    );
    expect(mgr.getEvictedJobs({ ownerId: 'owner-b' })).toEqual([]);
    await mgr.dispose({ timeoutMs: 50 });
  });

  it('evictCompletedJobs 不回收运行中与已取消任务', async () => {
    const mgr = createManager();
    const running = mgr.register({
      threadId: 't1',
      ownerId: 'owner-d',
      label: '运行中',
      run: () => delay(200).then(() => 'ok'),
    });
    const cancelled = mgr.register({
      threadId: 't1',
      ownerId: 'owner-d',
      label: '取消',
      run: (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('取消')));
        }),
    });
    await delay(10);
    mgr.cancel(cancelled!.id);
    expect(mgr.evictCompletedJobs({ ownerId: 'owner-d' })).toBe(0);
    expect(mgr.get(running!.id)?.status).toBe('running');
    expect(mgr.get(cancelled!.id)?.status).toBe('cancelled');
    await mgr.dispose({ timeoutMs: 20 });
  });
});
