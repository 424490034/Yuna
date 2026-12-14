/**
 * @jest-environment node
 */
// info 外部宿主线程后台结果投递测试：不启动隐形轮、下一条 prompt 合并、恰好一次

import {
  getIdeAsyncJobManager,
  initIdeAsyncJobs,
  resetIdeAsyncJobsForTest,
  setAutonomousTurnDeferral,
  takeDeferredAsyncResults,
  flushDeferredAsyncResultsToQueue,
  takeAsyncResultFollowUps,
  hasDeferredAsyncResults,
  enqueueFollowUpAndWaitIdle,
  type IdeFollowUpEntry,
} from '../ideAsyncJobs';

// info 等待条件成立（任务结算与投递为异步）
async function until(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > deadline) {
      throw new Error('等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// info 装配测试宿主
function setup(options: {
  deferred: boolean;
  clientPromptInFlight?: boolean;
  running?: boolean;
}): { dispatched: IdeFollowUpEntry[] } {
  const dispatched: IdeFollowUpEntry[] = [];
  initIdeAsyncJobs({
    isThreadRunning: () => options.running === true,
    dispatchFollowUp: async (entry) => {
      dispatched.push(entry);
    },
    shouldDeferAutonomousTurn: () => options.deferred,
    hasClientPromptInFlight: () => options.clientPromptInFlight === true,
  });
  return { dispatched };
}

describe('后台结果跨 prompt 投递', () => {
  beforeEach(() => {
    resetIdeAsyncJobsForTest();
  });

  it('外部宿主线程空闲时暂存结果，不自动开隐形轮', async () => {
    const { dispatched } = setup({ deferred: true });
    const manager = getIdeAsyncJobManager();
    expect(manager).not.toBeNull();
    manager!.register({
      threadId: 't1',
      label: 'sleep 10',
      run: async () => 'done-output',
    });
    await until(() => hasDeferredAsyncResults('t1'));
    expect(dispatched).toHaveLength(0);
    const results = takeDeferredAsyncResults('t1');
    expect(results).toHaveLength(1);
    expect(results[0].text).toContain('done-output');
    // info 取走即清空：下一条 prompt 不会重复收到
    expect(takeDeferredAsyncResults('t1')).toHaveLength(0);
  });

  it('客户端 prompt 在途时正常折入当前轮（仍不开隐形轮）', async () => {
    const { dispatched } = setup({ deferred: true, clientPromptInFlight: true, running: true });
    const manager = getIdeAsyncJobManager();
    manager!.register({
      threadId: 't2',
      label: 'job',
      run: async () => 'inline-output',
    });
    await until(() => takeAsyncResultFollowUps('t2').length > 0);
    expect(dispatched).toHaveLength(0);
    expect(hasDeferredAsyncResults('t2')).toBe(false);
  });

  it('内置线程（未声明外部宿主）保持既有后续轮派发', async () => {
    const { dispatched } = setup({ deferred: false });
    const manager = getIdeAsyncJobManager();
    manager!.register({
      threadId: 't3',
      label: 'job',
      run: async () => 'legacy-output',
    });
    await until(() => dispatched.length > 0);
    expect(dispatched[0].threadId).toBe('t3');
    expect(dispatched[0].text).toContain('legacy-output');
  });

  it('显式标记线程延迟后，暂存结果重新入队供内置轮折入', async () => {
    setup({ deferred: false });
    setAutonomousTurnDeferral('t4', true);
    const manager = getIdeAsyncJobManager();
    manager!.register({
      threadId: 't4',
      label: 'job',
      run: async () => 'queued-output',
    });
    await until(() => hasDeferredAsyncResults('t4'));
    expect(flushDeferredAsyncResultsToQueue('t4')).toBe(1);
    const asides = takeAsyncResultFollowUps('t4');
    expect(asides).toHaveLength(1);
    expect(asides[0].text).toContain('queued-output');
    expect(takeDeferredAsyncResults('t4')).toHaveLength(0);
  });

  it('延迟期已入队的后台结果转暂存，不派发新轮', async () => {
    const { dispatched } = setup({ deferred: true });
    await enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't5',
      text: '预算已耗尽',
      notice: '系统事件',
      job: { id: 'job-5', type: 'bash', status: 'completed', startTime: 1000, label: '任务' },
    });
    expect(dispatched).toHaveLength(0);
    const buffered = takeDeferredAsyncResults('t5');
    expect(buffered).toHaveLength(1);
    expect(buffered[0].text).toContain('预算已耗尽');
    expect(buffered[0].jobs[0]?.jobId).toBe('job-5');
  });

  it('延迟期 steer 仍正常派发（用户消息不被闸门拦截）', async () => {
    const { dispatched } = setup({ deferred: true });
    await enqueueFollowUpAndWaitIdle({ kind: 'steer', threadId: 't6', text: '继续' });
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].kind).toBe('steer');
  });
});
