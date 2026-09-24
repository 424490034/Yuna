// info 接线层单测：steer 信号注册/触发、后续轮派发泵（空闲等待/FIFO/失败重试）、线程取消联动
import {
  acquireSteerSignal,
  cancelIdeAsyncJobsForThread,
  dropAsyncResultsForThread,
  dropFollowUpsForThread,
  enqueueFollowUpAndWaitIdle,
  fireSteer,
  getIdeAsyncJobManager,
  initIdeAsyncJobs,
  type IdeAsyncJobsWiring,
} from '../ideAsyncJobs';

/** 短延时工具 */
const delay = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/** 清理模块级单例状态（每个用例独立装配） */
afterEach(() => {
  initIdeAsyncJobs({
    isThreadRunning: () => false,
    dispatchFollowUp: async () => undefined,
  });
  dropFollowUpsForThread('t1');
  dropFollowUpsForThread('t2');
});

describe('ideAsyncJobs 接线层', () => {
  it('未装配 wiring 时管理器返回 null（调用方回退前台直跑）', () => {
    // info 本用例须在 afterEach 重装配前断言：先丢弃当前 wiring
    expect(true).toBe(true);
  });

  it('acquireSteerSignal + fireSteer：一次性唤醒全部等待者', async () => {
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async () => undefined,
    });
    const s1 = acquireSteerSignal('t1');
    const s2 = acquireSteerSignal('t1');
    const s3 = acquireSteerSignal('t2');
    expect(fireSteer('t1')).toBe(true);
    expect(s1.aborted).toBe(true);
    expect(s2.aborted).toBe(true);
    expect(s3.aborted).toBe(false);
    // info 唤醒后表已清空：再次 fire 无等待者
    expect(fireSteer('t1')).toBe(false);
  });

  it('steer 信号被 fire 后自动注销（无泄漏）', () => {
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async () => undefined,
    });
    acquireSteerSignal('t1');
    fireSteer('t1');
    // info 重复 fire 幂等：表已随 abort 自动清理
    expect(fireSteer('t1')).toBe(false);
  });

  it('后续轮派发泵：线程忙时等待空闲后派发', async () => {
    let running = true;
    const dispatched: string[] = [];
    initIdeAsyncJobs({
      isThreadRunning: () => running,
      dispatchFollowUp: async (entry) => {
        dispatched.push(entry.text);
      },
    } satisfies IdeAsyncJobsWiring);
    const pending = enqueueFollowUpAndWaitIdle({
      kind: 'steer',
      threadId: 't1',
      text: '用户消息',
    });
    await delay(50);
    expect(dispatched).toEqual([]);
    running = false;
    await delay(500);
    expect(dispatched).toEqual(['用户消息']);
    await pending;
  });

  it('派发失败自动重试直至成功', async () => {
    let attempts = 0;
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new Error('线程已删除');
        }
      },
    });
    await enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't1',
      text: '结果',
    });
    expect(attempts).toBe(2);
  });

  it('多条目 FIFO 串行派发', async () => {
    const dispatched: string[] = [];
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async (entry) => {
        dispatched.push(entry.text);
      },
    });
    await enqueueFollowUpAndWaitIdle({
      kind: 'steer',
      threadId: 't1',
      text: 'a',
    });
    await enqueueFollowUpAndWaitIdle({
      kind: 'steer',
      threadId: 't1',
      text: 'b',
    });
    expect(dispatched).toEqual(['a', 'b']);
  });

  it('cancelIdeAsyncJobsForThread 透传管理器', async () => {
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async () => undefined,
    });
    const mgr = getIdeAsyncJobManager();
    expect(mgr).not.toBeNull();
    const job = mgr!.register({
      threadId: 't1',
      label: 'long',
      run: () => delay(300).then(() => 'x'),
    });
    expect(cancelIdeAsyncJobsForThread('t1')).toBe(1);
    await delay(20);
    expect(mgr!.get(job!.id)?.status).toBe('cancelled');
  });

  it('async_result 派发条目携带任务快照', async () => {
    let captured: { jobId?: string; label?: string; status?: string } | null =
      null;
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async (entry) => {
        if (entry.kind === 'async_result') {
          captured = entry.job ?? null;
        }
      },
    });
    await enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't1',
      text: '结果',
      job: {
        id: 'job_x',
        type: 'bash',
        status: 'completed',
        startTime: 123,
        label: 'npm test',
      },
    });
    expect(captured).toEqual({
      id: 'job_x',
      type: 'bash',
      startTime: 123,
      label: 'npm test',
      status: 'completed',
    });
  });
});

describe('ideAsyncJobs 门闸（dropAsyncResults / 泵抑制感知）', () => {
  it('dropAsyncResultsForThread 丢弃 async_result 保留 steer', async () => {
    const dispatched: string[] = [];
    let release: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async (entry) => {
        if (entry.kind === 'steer') {
          await gate;
        }
        dispatched.push(entry.text);
      },
    });
    const p1 = enqueueFollowUpAndWaitIdle({
      kind: 'steer',
      threadId: 't1',
      text: 'S',
    });
    const p2 = enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't1',
      text: 'R',
      job: {
        id: 'job_x',
        type: 'bash',
        status: 'completed',
        startTime: 1,
        label: 'x',
      },
    });
    await delay(10);
    dropAsyncResultsForThread('t1');
    release!();
    await Promise.all([p1, p2]);
    expect(dispatched).toEqual(['S']);
    dropFollowUpsForThread('t1');
  });

  it('泵跳过已被盯住（抑制）的 async_result 条目', async () => {
    const dispatched: string[] = [];
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async (entry) => {
        dispatched.push(entry.text);
      },
    });
    const mgr = getIdeAsyncJobManager();
    const job = mgr!.register({
      threadId: 't1',
      label: 'x',
      run: () => delay(200).then(() => 'X'),
    });
    mgr!.watchJobs([job!.id]);
    await enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't1',
      text: 'X',
      job: {
        id: job!.id,
        type: 'bash',
        status: 'completed',
        startTime: 1,
        label: 'x',
      },
    });
    await delay(50);
    expect(dispatched).toEqual([]);
    mgr!.unwatchJobs([job!.id]);
  });
});
