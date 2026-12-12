// info 仅观察作业语义单测：不阻塞齐活判定、不自动投递、可列举与可终止
import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';

/** 短延时工具 */
const delay = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/** 轮询等待条件成立（超时抛错） */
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

/** 构造管理器，记录投递/结算/状态迁移 */
function createManager(): {
  mgr: IdeAsyncJobManagerCore;
  delivered: string[];
  settled: string[];
} {
  const delivered: string[] = [];
  const settled: string[] = [];
  const mgr = new IdeAsyncJobManagerCore({
    onDeliver: async (info) => {
      delivered.push(info.jobId);
    },
    onSettle: (info) => {
      settled.push(info.jobId);
    },
  });
  return { mgr, delivered, settled };
}

describe('IdeAsyncJobManagerCore 仅观察作业', () => {
  it('运行中不阻塞线程齐活判定', () => {
    const { mgr } = createManager();
    let release: () => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = () => resolve('done');
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'daemon',
      observeOnly: true,
      run: async () => gate,
    });
    expect(job).not.toBeNull();
    expect(mgr.hasRunningJobsForThread('t1')).toBe(false);
    release();
    void mgr.dispose();
  });

  it('普通运行中作业阻塞线程齐活判定', () => {
    const { mgr } = createManager();
    let release: () => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = () => resolve('done');
    });
    mgr.register({
      threadId: 't1',
      label: 'cmd',
      run: async () => gate,
    });
    expect(mgr.hasRunningJobsForThread('t1')).toBe(true);
    release();
    void mgr.dispose();
  });

  it('结算后不自动投递但仍触发结算通知', async () => {
    const { mgr, delivered, settled } = createManager();
    const job = mgr.register({
      threadId: 't1',
      label: 'daemon',
      observeOnly: true,
      run: async () => 'exit',
    });
    await waitForCondition(() => mgr.get(job!.id)?.status === 'completed');
    // info 仅观察不计入投递
    expect(delivered).toHaveLength(0);
    expect(mgr.get(job!.id)?.delivered).toBe(false);
    // info 结算通知照常触发（渲染层 live 刷新数据源）
    expect(settled).toContain(job!.id);
    expect(mgr.isDeliverySuppressed(job!.id)).toBe(true);
    void mgr.dispose();
  });

  it('列表可见且携带仅观察标记', () => {
    const { mgr } = createManager();
    let release: () => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = () => resolve('done');
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'daemon',
      observeOnly: true,
      run: async () => gate,
    });
    const listed = mgr.list('t1');
    expect(listed.map((item) => item.id)).toContain(job!.id);
    expect(listed.find((item) => item.id === job!.id)?.observeOnly).toBe(true);
    release();
    void mgr.dispose();
  });

  it('取消仅观察作业按 cancelled 结算', async () => {
    const { mgr } = createManager();
    let release: () => void = () => {};
    const gate = new Promise<string>((resolve) => {
      release = () => resolve('done');
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'daemon',
      observeOnly: true,
      run: async (signal) =>
        new Promise<string>((resolve) => {
          signal.addEventListener('abort', () => resolve('aborted'), { once: true });
          void gate.then(() => resolve('done'));
        }),
    });
    expect(mgr.cancel(job!.id)).toBe(true);
    await waitForCondition(() => mgr.get(job!.id)?.status === 'cancelled');
    release();
    void mgr.dispose();
  });
});
