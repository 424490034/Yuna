// info 后台任务管理器单测：注册/结算/容量上限/投递重试退避/取消/回收全链路
import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';

/** 短延时工具 */
const delay = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/** 轮询等待条件成立（超时抛错，避免用例无限挂起） */
async function waitForCondition(
  cond: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('等待条件超时');
    }
    await delay(5);
  }
}

/** 构造管理器的快捷工厂（可覆盖投递 sink 与退避参数） */
function createManager(
  overrides: Partial<{
    onDeliver: (info: { jobId: string }, text: string) => Promise<void>;
    maxRunningJobs: number;
    retryBaseMs: number;
    retentionMs: number;
    consumedEvictionMs: number;
    longRunningThresholdMs: number;
  }> = {},
): IdeAsyncJobManagerCore {
  return new IdeAsyncJobManagerCore({
    onDeliver: overrides.onDeliver ?? (async () => undefined),
    maxRunningJobs: overrides.maxRunningJobs,
    retryBaseMs: overrides.retryBaseMs ?? 10,
    retryMaxMs: 50,
    retentionMs: overrides.retentionMs,
    consumedEvictionMs: overrides.consumedEvictionMs,
  });
}

describe('IdeAsyncJobManagerCore', () => {
  it('注册即运行：工作体完成后状态收敛 completed 并携带结果', async () => {
    const mgr = createManager();
    const job = mgr.register({
      threadId: 't1',
      label: 'echo hi',
      run: async () => 'hi',
    });
    expect(job).not.toBeNull();
    expect(job!.status).toBe('running');
    await delay(20);
    expect(mgr.get(job!.id)?.status).toBe('completed');
    expect(mgr.get(job!.id)?.resultText).toBe('hi');
    void mgr.dispose();
  });

  it('listRunningJobsForThread 只返回该线程仍在运行的任务快照', async () => {
    const mgr = createManager();
    const first = mgr.register({
      threadId: 't1',
      label: 'first',
      run: (signal) => new Promise<string>((resolve) => {
        signal.addEventListener('abort', () => resolve(''));
      }),
    });
    mgr.register({
      threadId: 't2',
      label: 'other',
      run: (signal) => new Promise<string>((resolve) => {
        signal.addEventListener('abort', () => resolve(''));
      }),
    });
    expect(first).not.toBeNull();
    expect(mgr.listRunningJobsForThread('t1').map((job) => job.label)).toEqual(['first']);
    expect(mgr.listRunningJobsForThread('t1')[0]).not.toBe(first);
    await mgr.dispose();
  });

  it('工作体抛错时收敛 failed 并携带错误文本', async () => {
    const mgr = createManager();
    const job = mgr.register({
      threadId: 't1',
      label: 'boom',
      run: async () => {
        throw new Error('命令失败');
      },
    });
    await delay(20);
    expect(mgr.get(job!.id)?.status).toBe('failed');
    expect(mgr.get(job!.id)?.errorText).toBe('命令失败');
    void mgr.dispose();
  });

  it('同时运行数达上限时 register 返回 null（调用方回退前台）', () => {
    const mgr = createManager({ maxRunningJobs: 1 });
    const first = mgr.register({
      threadId: 't1',
      label: 'a',
      run: () => delay(200).then(() => 'a'),
    });
    expect(first).not.toBeNull();
    const second = mgr.register({
      threadId: 't1',
      label: 'b',
      run: async () => 'b',
    });
    expect(second).toBeNull();
    void mgr.dispose();
  });

  it('结算后投递 sink 被调用且标记 delivered', async () => {
    const delivered: Array<{ id: string; text: string }> = [];
    const mgr = createManager({
      onDeliver: async (info, text) => {
        delivered.push({ id: info.jobId, text });
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'ok',
      run: async () => '结果文本',
    });
    await delay(30);
    expect(delivered).toEqual([{ id: job!.id, text: '结果文本' }]);
    expect(mgr.get(job!.id)?.delivered).toBe(true);
    void mgr.dispose();
  });

  it('isDeliveryPending 反映排队/在途投递，消费后立即清除', async () => {
    let release: () => void = () => {};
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
      label: 'pending',
      run: async () => 'p',
    });
    await delay(20);
    expect(mgr.isDeliveryPending(job!.id)).toBe(true);
    expect(mgr.consumeJobResults([job!.id])).toBe(1);
    expect(mgr.isDeliveryPending(job!.id)).toBe(false);
    release();
    await delay(10);
    void mgr.dispose();
  });

  it('投递失败按指数退避重试直至成功', async () => {
    let attempts = 0;
    const mgr = createManager({
      retryBaseMs: 10,
      onDeliver: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error('线程忙');
        }
      },
    });
    mgr.register({
      threadId: 't1',
      label: 'retry',
      run: async () => 'r',
    });
    await delay(120);
    expect(attempts).toBeGreaterThanOrEqual(3);
    void mgr.dispose();
  });

  it('取消任务：运行中任务被 abort 且不投递', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_job, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'long',
      run: (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('任务已取消')));
        }),
    });
    await delay(10);
    expect(mgr.cancel(job!.id)).toBe(true);
    await delay(30);
    expect(mgr.get(job!.id)?.status).toBe('cancelled');
    expect(delivered).toEqual([]);
    void mgr.dispose();
  });

  it('工作体忽略中止信号而正常返回时：已取消任务保持 cancelled 且不投递', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_job, text) => {
        delivered.push(text);
      },
    });
    // info 工作体不观察 abort 信号：取消后仍会 resolve（真实进程未被杀干净的边界）
    const job = mgr.register({
      threadId: 't1',
      label: 'ignores-abort',
      run: () => delay(30).then(() => 'late-output'),
    });
    await delay(10);
    expect(mgr.cancel(job!.id)).toBe(true);
    await delay(60);
    // info 状态不得被工作体的正常返回改回 completed（否则已取消任务仍会产出回执）
    expect(mgr.get(job!.id)?.status).toBe('cancelled');
    expect(delivered).toEqual([]);
    void mgr.dispose();
  });

  it('cancelAllForThread 仅影响目标线程的运行中任务', async () => {
    const mgr = createManager();
    const j1 = mgr.register({
      threadId: 't1',
      label: 'a',
      run: () => delay(200).then(() => 'a'),
    });
    const j2 = mgr.register({
      threadId: 't2',
      label: 'b',
      run: () => delay(200).then(() => 'b'),
    });
    const count = mgr.cancelAllForThread('t1');
    expect(count).toBe(1);
    expect(mgr.get(j1!.id)?.status).toBe('cancelled');
    expect(mgr.get(j2!.id)?.status).toBe('running');
    void mgr.dispose();
  });

  it('已投递行在 consumedEviction 后回收', async () => {
    const mgr = createManager({ consumedEvictionMs: 20 });
    const job = mgr.register({
      threadId: 't1',
      label: 'evict',
      run: async () => 'x',
    });
    await delay(80);
    expect(mgr.get(job!.id)).toBeUndefined();
    void mgr.dispose();
  });

  it('retention 回收未投递行后投递仍以自包含快照完成（对齐 IDE jobSnapshot）', async () => {
    // info sink 阻塞 200ms：期间 30ms retention 先回收行，投递必须仍送达
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const delivered: Array<{ id: string; text: string }> = [];
    const mgr = createManager({
      retentionMs: 30,
      onDeliver: async (info, text) => {
        await gate;
        delivered.push({ id: info.jobId, text });
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'snapshot',
      run: async () => '滞留结果',
    });
    await delay(10);
    expect(mgr.get(job!.id)).not.toBeUndefined();
    await delay(60);
    expect(mgr.get(job!.id)).toBeUndefined();
    release!();
    await delay(30);
    expect(delivered).toEqual([{ id: job!.id, text: '滞留结果' }]);
    void mgr.dispose();
  });

  it('多任务相继结算时投递不重入：队头条目 pending 期间后续 settle 不重复触发 onDeliver', async () => {
    // info 复现路径：j1 投递被 gate 阻塞（pendingDeliveries 队头未 shift），
    // j2 settle 重入 processDeliveryQueue 会再次对队头 j1 调 onDeliver → 重复投递
    const delivered: string[] = [];
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const mgr = createManager({
      onDeliver: async (info) => {
        delivered.push(info.jobId);
        // info 仅首个条目首次投递阻塞：模拟线程忙等空闲的长 pending
        if (delivered.length === 1) {
          await gate;
        }
      },
    });
    const j1 = mgr.register({
      threadId: 't1',
      label: 'first',
      run: async () => 'a',
    });
    await delay(10);
    const j2 = mgr.register({
      threadId: 't1',
      label: 'second',
      run: async () => 'b',
    });
    // info j2 settle 时 j1 投递仍 pending：防重入生效则 j1 仅被调用一次
    await delay(50);
    expect(delivered.filter((id) => id === j1!.id)).toHaveLength(1);
    release!();
    await delay(50);
    // info j1 释放后队列推进：j2 恰好投递一次
    expect(delivered.filter((id) => id === j2!.id)).toHaveLength(1);
    expect(delivered).toEqual([j1!.id, j2!.id]);
    void mgr.dispose();
  });

  it('list 按线程过滤且新任务靠前', async () => {
    const mgr = createManager();
    const j1 = mgr.register({ threadId: 't1', label: 'a', run: async () => 'a' });
    const j2 = mgr.register({ threadId: 't2', label: 'b', run: async () => 'b' });
    const rows = mgr.list('t1');
    expect(rows.map((r) => r.id)).toEqual([j1!.id]);
    expect(mgr.list().map((r) => r.id)).toEqual([j2!.id, j1!.id]);
    void mgr.dispose();
  });

  it('dispose 后拒绝新注册并终止运行中任务', async () => {
    const mgr = createManager();
    const job = mgr.register({
      threadId: 't1',
      label: 'long',
      run: () => delay(200).then(() => 'x'),
    });
    await mgr.dispose();
    expect(mgr.register({ threadId: 't1', label: 'n', run: async () => 'n' })).toBeNull();
    expect(mgr.get(job!.id)).toBeUndefined();
  });
});

describe('IdeAsyncJobManagerCore 门闸（watch/acknowledge/consume/resume/drop）', () => {
  it('watch 抑制自动投递：盯住期间结算不投递，unwatch 后补投递一次', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'w',
      run: () => delay(30).then(() => 'W'),
    });
    mgr.watchJobs([job!.id]);
    await delay(60);
    expect(delivered).toEqual([]);
    expect(mgr.isDeliverySuppressed(job!.id)).toBe(true);
    mgr.unwatchJobs([job!.id]);
    await delay(30);
    expect(delivered).toEqual(['W']);
    void mgr.dispose();
  });

  it('watch 窗口到期自动解抑并补投递（防结果滞留）', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      retentionMs: 40,
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'w',
      run: () => delay(10).then(() => 'W'),
    });
    mgr.watchJobs([job!.id]);
    await delay(15);
    expect(delivered).toEqual([]);
    // watch 窗口 = retention/2 = 20ms：到期后补投递（且赶在 40ms 回收前）
    await delay(35);
    expect(delivered).toEqual(['W']);
    void mgr.dispose();
  });

  it('acknowledge 结算前抑制，resume 恢复恰好一次', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'a',
      run: () => delay(40).then(() => 'A'),
    });
    // info 结算前抑制（前台竞速语义）
    expect(mgr.acknowledgeDeliveries([job!.id])).toBe(1);
    await delay(60);
    expect(delivered).toEqual([]);
    mgr.resumeDeliveries([job!.id]);
    await delay(20);
    expect(delivered).toEqual(['A']);
    void mgr.dispose();
  });

  it('consumeJobResults 消费排队中的已结算结果（不再投递）', async () => {
    const delivered: string[] = [];
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const mgr = createManager({
      onDeliver: async (info) => {
        await gate;
        delivered.push(info.jobId);
      },
    });
    const j1 = mgr.register({ threadId: 't1', label: 'a', run: async () => 'A' });
    await delay(10);
    const j2 = mgr.register({ threadId: 't1', label: 'c', run: async () => 'C' });
    await delay(20);
    expect(mgr.consumeJobResults([j2!.id])).toBe(1);
    release!();
    await delay(30);
    expect(delivered).toEqual([j1!.id]);
    expect(mgr.get(j2!.id)?.delivered).toBe(true);
    void mgr.dispose();
  });

  it('consumeJobResultWhenSettled：运行中任务结算后自动消费', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'cs',
      run: () => delay(40).then(() => 'CS'),
    });
    mgr.consumeJobResultWhenSettled(job!.id);
    await delay(80);
    expect(delivered).toEqual([]);
    expect(mgr.get(job!.id)?.delivered).toBe(true);
    void mgr.dispose();
  });

  it('dropDeliveriesForThread 丢弃该线程排队中的待投递条目', async () => {
    const delivered: string[] = [];
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const mgr = createManager({
      onDeliver: async (info) => {
        await gate;
        delivered.push(info.jobId);
      },
    });
    const j1 = mgr.register({ threadId: 't1', label: 'a', run: async () => 'A' });
    await delay(10);
    // info 第二任务仅作排队条目存在（无变量绑定，仅用于形成队列）
    mgr.register({ threadId: 't1', label: 'c', run: async () => 'C' });
    await delay(20);
    // j1 投递在途（阻塞，仍在队数组内）、第二任务排队 → drop 从队列移除全部 t1 条目（2 条）
    expect(mgr.dropDeliveriesForThread('t1')).toBe(2);
    release!();
    await delay(30);
    // j1 在途投递不可取消仍送达；j2 被丢弃不再投递
    expect(delivered).toEqual([j1!.id]);
    void mgr.dispose();
  });

  it('hasRunningJobsForThread：仅统计该线程运行中任务', async () => {
    const mgr = createManager();
    mgr.register({
      threadId: 't1',
      label: 'a',
      run: () => delay(60).then(() => 'A'),
    });
    mgr.register({
      threadId: 't2',
      label: 'b',
      run: () => delay(60).then(() => 'B'),
    });
    expect(mgr.hasRunningJobsForThread('t1')).toBe(true);
    expect(mgr.hasRunningJobsForThread('t2')).toBe(true);
    expect(mgr.hasRunningJobsForThread('t3')).toBe(false);
    // info 结算后不再视为运行中
    await delay(90);
    expect(mgr.hasRunningJobsForThread('t1')).toBe(false);
    void mgr.dispose();
  });

  it('hasRunningJobsForThread：被抑制（模型盯住）的运行中任务不再计入阻塞', async () => {
    const mgr = createManager();
    const job = mgr.register({
      threadId: 't1',
      label: 'dev server',
      run: () => delay(60).then(() => 'A'),
    });
    expect(mgr.hasRunningJobsForThread('t1')).toBe(true);
    // info 模型显式盯住后：不再阻塞等待与出队齐活判定（被抑制的任务不会再唤醒本轮）
    mgr.watchJobs([job!.id]);
    expect(mgr.hasRunningJobsForThread('t1')).toBe(false);
    await delay(90);
    void mgr.dispose();
  });

  it('hasRunningJobsForThread：运行中的后台任务一律计入阻塞（无常驻豁免）', async () => {
    const mgr = createManager();
    mgr.register({
      threadId: 't1',
      label: 'pnpm dev',
      run: () => delay(200).then(() => 'A'),
    });
    expect(mgr.hasRunningJobsForThread('t1')).toBe(true);
    await delay(120);
    // info 常驻判定已收敛为「模型显式声明」：超长运行时间不再自动降级为非阻塞
    expect(mgr.hasRunningJobsForThread('t1')).toBe(true);
    await delay(120);
    void mgr.dispose();
  });

  // info 以下用例验证「终止后投递永久抑制」语义（方案 A）：
  // info dropDeliveriesForThread 须清 watch 定时器/acknowledge 抑制表，
  // info 并将已结算未投递任务标记 consumed，防 watch 窗口到期/unwatch/resume 复活投递

  it('dropDeliveriesForThread 清除 watch 定时器：窗口到期后不补投递', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      retentionMs: 100,
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'w',
      run: () => delay(10).then(() => 'W'),
    });
    mgr.watchJobs([job!.id]);
    await delay(15);
    // info 结算后被 watch 抑制，未投递
    expect(delivered).toEqual([]);
    // info 终止联动 drop：清 watch 定时器 + 标记 consumed
    expect(mgr.dropDeliveriesForThread('t1')).toBe(0);
    // info watch 窗口（retention/2=50ms）到期后不补投递（须赶在 100ms 回收前断言）
    await delay(60);
    expect(delivered).toEqual([]);
    expect(mgr.isDeliverySuppressed(job!.id)).toBe(true);
    void mgr.dispose();
  });

  it('dropDeliveriesForThread 永久抑制已结算未投递任务（防 unwatch/resume 复活）', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'a',
      run: () => delay(10).then(() => 'A'),
    });
    mgr.watchJobs([job!.id]);
    await delay(20);
    // info 结算后被 watch 抑制
    expect(delivered).toEqual([]);
    mgr.dropDeliveriesForThread('t1');
    // info 复活通路全部触发：unwatch 与 resume 正常语义会补投递
    mgr.unwatchJobs([job!.id]);
    mgr.resumeDeliveries([job!.id]);
    await delay(30);
    // info 标记 consumed 后 isDeliverySuppressed 永真，复活通路被门闸拦截
    expect(delivered).toEqual([]);
    expect(mgr.isDeliverySuppressed(job!.id)).toBe(true);
    void mgr.dispose();
  });

  it('dropDeliveriesForThread 清除 acknowledge 抑制（防 resumeDeliveries 复活）', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_i, text) => {
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'a',
      run: () => delay(40).then(() => 'A'),
    });
    // info 结算前抑制（前台竞速语义）
    expect(mgr.acknowledgeDeliveries([job!.id])).toBe(1);
    await delay(60);
    expect(delivered).toEqual([]);
    // info 终止联动 drop：清 acknowledge + 标记 consumed
    mgr.dropDeliveriesForThread('t1');
    // info resume 正常语义会恢复投递，此处须被 consumed 标记拦截
    mgr.resumeDeliveries([job!.id]);
    await delay(30);
    expect(delivered).toEqual([]);
    expect(mgr.isDeliverySuppressed(job!.id)).toBe(true);
    void mgr.dispose();
  });

  it('dropDeliveriesForThread 不影响其他线程的投递生命周期', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (info) => {
        delivered.push(info.jobId);
      },
    });
    const j1 = mgr.register({ threadId: 't1', label: 'a', run: async () => 'A' });
    const j2 = mgr.register({ threadId: 't2', label: 'b', run: async () => 'B' });
    mgr.watchJobs([j1!.id, j2!.id]);
    await delay(20);
    // info t1 终止联动 drop：仅抑制 t1
    mgr.dropDeliveriesForThread('t1');
    // info t2 仍被 watch 抑制（未受 drop 影响）
    expect(mgr.isDeliverySuppressed(j2!.id)).toBe(true);
    // info t2 unwatch 后正常补投递（drop 未误伤 t2 的投递生命周期）
    mgr.unwatchJobs([j2!.id]);
    await delay(30);
    expect(delivered).toEqual([j2!.id]);
    void mgr.dispose();
  });

  it('快照消费排队结果后标记已取代，且不会再次自动投递', async () => {
    const delivered: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const mgr = createManager({
      onDeliver: async (info) => {
        delivered.push(info.jobId);
        await gate;
      },
    });
    const job = mgr.register({ threadId: 't1', label: 'late', run: async () => 'L' });
    await delay(20);
    // info 消费前仍有排队推送：本次消费应记为取代
    expect(mgr.isDeliveryPending(job!.id)).toBe(true);
    expect(mgr.consumeJobResults([job!.id])).toBe(1);
    expect(mgr.isDeliverySuperseded(job!.id)).toBe(true);
    release();
    await delay(20);
    // info 重复消费幂等，且自动投递不会二次触发
    expect(mgr.consumeJobResults([job!.id])).toBe(0);
    expect(delivered).toEqual([job!.id]);
    void mgr.dispose();
  });

  it('未排队的结果消费后不标记取代', async () => {
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (info) => {
        delivered.push(info.jobId);
      },
    });
    const job = mgr.register({ threadId: 't1', label: 'quiet', run: async () => 'Q' });
    // info 结算前先确认：自动投递被抑制，消费时队列里没有待投递条目
    mgr.acknowledgeDeliveries([job!.id]);
    await delay(20);
    expect(mgr.consumeJobResults([job!.id])).toBe(1);
    expect(mgr.isDeliverySuperseded(job!.id)).toBe(false);
    expect(delivered).toEqual([]);
    void mgr.dispose();
  });
});

describe('IdeAsyncJobManagerCore 投递状态与排空（drain）', () => {
  it('有排队投递时 hasPendingDeliveries=true，排空后归零', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (info) => {
        delivered.push(info.jobId);
        await gate;
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'pending',
      run: async () => 'P',
    });
    // info 等待结算进入在途投递（sink 被 gate 阻塞，队列仍保留条目）
    await waitForCondition(() => mgr.isDeliveryPending(job!.id));
    expect(mgr.hasPendingDeliveries()).toBe(true);
    expect(mgr.getDeliveryState().pending).toBe(1);
    expect(mgr.getDeliveryState().pendingDeliveries).toBe(true);

    // info 释放 sink 后 drain 应观察到已完成排空
    const drainPromise = mgr.drainDeliveries({ timeoutMs: 500 });
    release();
    const result = await drainPromise;
    expect(result).toEqual({ drained: true, pendingJobIds: [], remaining: 0 });
    expect(mgr.hasPendingDeliveries()).toBe(false);
    expect(mgr.getDeliveryState().pending).toBe(0);
    void mgr.dispose();
  });

  it('drainDeliveries 有界超时：投递未完成时按截止返回未完成状态', async () => {
    let release: () => void = () => undefined;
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
      label: 'blocked',
      run: async () => 'B',
    });
    await waitForCondition(() => mgr.isDeliveryPending(job!.id));

    const startedAt = Date.now();
    const result = await mgr.drainDeliveries({ timeoutMs: 40 });
    const elapsed = Date.now() - startedAt;
    expect(result.drained).toBe(false);
    expect(result.pendingJobIds).toEqual([job!.id]);
    expect(result.remaining).toBe(1);
    expect(elapsed).toBeGreaterThanOrEqual(30);
    expect(elapsed).toBeLessThan(1000);
    expect(mgr.hasPendingDeliveries()).toBe(true);

    // info 释放后在途投递完成，队列归零（避免残留定时器干扰后续用例）
    release();
    expect((await mgr.drainDeliveries({ timeoutMs: 500 })).drained).toBe(true);
    void mgr.dispose();
  });

  it('drainDeliveries 保持线程内 FIFO 排空顺序', async () => {
    const delivered: string[] = [];
    let releaseFirst: () => void = () => undefined;
    let firstStarted = false;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const mgr = createManager({
      onDeliver: async (info) => {
        // info 首条投递阻塞，使第二条在同一线程排队等待，验证 FIFO
        if (!firstStarted) {
          firstStarted = true;
          await gate;
        }
        delivered.push(info.jobId);
      },
    });
    const j1 = mgr.register({ threadId: 't1', label: 'a', run: async () => 'A' });
    const j2 = mgr.register({ threadId: 't1', label: 'b', run: async () => 'B' });
    // info 两条均已结算入队：首条在途、第二条排队
    await waitForCondition(() => mgr.getDeliveryState().pending >= 2);
    expect(delivered).toEqual([]);

    releaseFirst();
    const result = await mgr.drainDeliveries({ timeoutMs: 500 });
    expect(result.drained).toBe(true);
    expect(delivered).toEqual([j1!.id, j2!.id]);
    void mgr.dispose();
  });

  it('dispose 等待并排空已完成投递，不丢弃排队结果', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delivered: string[] = [];
    const mgr = createManager({
      onDeliver: async (_info, text) => {
        await gate;
        delivered.push(text);
      },
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'done',
      run: async () => 'DONE',
    });
    await waitForCondition(() => mgr.isDeliveryPending(job!.id));

    // info dispose 期间有界等待排空：sink 释放后结果仍须送达
    const disposePromise = mgr.dispose({ timeoutMs: 500 });
    await delay(20);
    release();
    const settled = await disposePromise;
    expect(settled).toBe(true);
    expect(delivered).toEqual(['DONE']);
  });

  it('无待投递时 drainDeliveries 立即返回已排空', async () => {
    const mgr = createManager();
    const startedAt = Date.now();
    const result = await mgr.drainDeliveries({ timeoutMs: 1000 });
    const elapsed = Date.now() - startedAt;
    expect(result).toEqual({ drained: true, pendingJobIds: [], remaining: 0 });
    expect(elapsed).toBeLessThan(100);
    void mgr.dispose();
  });
});
