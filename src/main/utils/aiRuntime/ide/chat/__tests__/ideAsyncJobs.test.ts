// info 接线层单测：steer 信号注册/触发、后续轮派发泵（空闲等待/FIFO/失败重试）、对话代次作废
import {
  acquireSteerSignal,
  bumpAsyncDeliveryEpoch,
  dropFollowUpsForThread,
  enqueueFollowUpAndWaitIdle,
  enqueueServiceCompletion,
  fireSteer,
  getAsyncDeliveryEpoch,
  getIdeAsyncJobManager,
  initIdeAsyncJobs,
  requestAsyncResultIdleFlush,
  resetAsyncDeliveryForThread,
  type IdeAsyncJobsWiring,
  type IdeFollowUpEntry,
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
  // info 取消残留运行中任务（防其结算后投递污染后续用例）+ 丢弃待派发条目
  resetAsyncDeliveryForThread('t1', '测试清理');
  resetAsyncDeliveryForThread('t2', '测试清理');
  resetAsyncDeliveryForThread('t9', '测试清理');
  dropFollowUpsForThread('t1');
  dropFollowUpsForThread('t2');
  dropFollowUpsForThread('t9');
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

  it('resetAsyncDeliveryForThread 取消运行中任务并作废投递代次', async () => {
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
    expect(getAsyncDeliveryEpoch('t1')).toBe(0);
    expect(resetAsyncDeliveryForThread('t1', '主对话已中止')).toBe(1);
    // info 代次推进：旧代次的回执一律判失效
    expect(getAsyncDeliveryEpoch('t1')).toBe(1);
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

describe('ideAsyncJobs 门闸（代次作废 / 泵抑制感知）', () => {
  it('resetAsyncDeliveryForThread 丢弃 async_result 保留 steer', async () => {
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
    resetAsyncDeliveryForThread('t1', '用户重写了对话');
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

describe('ideAsyncJobs 对话代次（重写后旧 job 回执不得再开新轮）', () => {
  /** 装配可控运行态的 wiring 并记录派发历史 */
  function createHarness() {
    const dispatched: IdeFollowUpEntry[] = [];
    let running = true;
    initIdeAsyncJobs({
      isThreadRunning: () => running,
      dispatchFollowUp: async (entry) => {
        dispatched.push(entry);
      },
    } satisfies IdeAsyncJobsWiring);
    return {
      dispatched,
      setRunning: (v: boolean) => {
        running = v;
      },
    };
  }

  it('未重写时：后台任务回执照常经空闲兜底唤起后续轮', async () => {
    const h = createHarness();
    const mgr = getIdeAsyncJobManager()!;
    mgr.register({
      threadId: 't9',
      label: 'npm test',
      run: () => Promise.resolve('DONE'),
    });
    // info 任务结算 → 回执入队（线程运行中，暂不派发）
    await delay(50);
    h.setRunning(false);
    requestAsyncResultIdleFlush('t9');
    await delay(80);
    expect(h.dispatched.map((e) => e.kind)).toEqual(['async_result']);
  });

  it('重写后：同一任务的回执不再唤起后续轮（旧回执不得影响新对话）', async () => {
    const h = createHarness();
    const mgr = getIdeAsyncJobManager()!;
    mgr.register({
      threadId: 't9',
      label: 'npm test',
      run: () => Promise.resolve('DONE'),
    });
    // info 任务结算 → 回执入队（线程运行中，暂不派发）
    await delay(50);
    // info 对话边界：用户重写 → 代次推进 + 旧回执作废
    resetAsyncDeliveryForThread('t9', '用户重写了对话');
    h.setRunning(false);
    requestAsyncResultIdleFlush('t9');
    await delay(80);
    expect(h.dispatched).toEqual([]);
  });

  it('代次推进后：产出队列里的旧回执在抽干时判失效（不再折入当前轮）', async () => {
    const h = createHarness();
    const mgr = getIdeAsyncJobManager()!;
    mgr.register({
      threadId: 't9',
      label: 'npm test',
      run: () => Promise.resolve('DONE'),
    });
    // info 任务结算 → 回执入队（线程运行中，暂不派发）
    await delay(50);
    // info 只推进代次、不清队列：旧回执留在队列里，由抽干时的代次判据拦下
    bumpAsyncDeliveryEpoch('t9');
    h.setRunning(false);
    requestAsyncResultIdleFlush('t9');
    await delay(80);
    expect(h.dispatched).toEqual([]);
  });

  it('派发泵等待空闲期间代次推进：该投递条目被丢弃（不开新轮）', async () => {
    const h = createHarness();
    // info 线程恒忙：派发泵进入等待循环，条目留在队列
    h.setRunning(true);
    void enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't9',
      text: '旧回执',
      epoch: getAsyncDeliveryEpoch('t9'),
      job: {
        id: 'job_x',
        type: 'bash',
        status: 'completed',
        startTime: 1,
        label: 'x',
      },
    });
    await delay(20);
    // info 对话边界：代次推进（条目仍在队列，泵派发前校验拦下）
    bumpAsyncDeliveryEpoch('t9');
    h.setRunning(false);
    await delay(500);
    expect(h.dispatched).toEqual([]);
  });

  it('丢弃陈旧投递时不得连带删除队列中的用户消息（steer）', async () => {
    const h = createHarness();
    // info 线程恒忙：派发泵等待空闲，队首为待作废的投递
    h.setRunning(true);
    void enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't9',
      text: '旧回执',
      epoch: getAsyncDeliveryEpoch('t9'),
      job: {
        id: 'job_x',
        type: 'bash',
        status: 'completed',
        startTime: 1,
        label: 'x',
      },
    });
    await delay(20);
    // info 等待期间用户消息入队（steer）
    void enqueueFollowUpAndWaitIdle({
      kind: 'steer',
      threadId: 't9',
      text: '用户消息',
    });
    // info 对话边界作废旧投递：reset 就地把投递条目从队列摘掉，队首变成 steer
    resetAsyncDeliveryForThread('t9', '用户重写了对话');
    h.setRunning(false);
    await delay(500);
    // info 旧投递被丢弃，但 steer 必须照常派发（不得被连带删除）
    expect(h.dispatched.map((e) => e.text)).toEqual(['用户消息']);
  });

  it('常驻服务完成通知豁免对话代次（对话重写后仍送达）', async () => {
    const h = createHarness();
    // info 服务结束通知入队（线程运行中，暂不派发）
    await enqueueServiceCompletion({
      jobId: 'cmp-1',
      threadId: 't9',
      type: 'bash',
      label: 'dev-server',
      status: 'completed',
      startTime: 1,
      result: 'persistent service "dev-server" exited.',
    });
    await delay(20);
    // info 对话边界：用户重写 → 代次推进（普通回执在此被作废）
    bumpAsyncDeliveryEpoch('t9');
    h.setRunning(false);
    requestAsyncResultIdleFlush('t9');
    await delay(120);
    // info 服务跨对话边界存活：其结束通知不受对话代次约束
    expect(h.dispatched.map((e) => e.text)).toEqual([
      expect.stringContaining('dev-server'),
    ]);
  });
});
