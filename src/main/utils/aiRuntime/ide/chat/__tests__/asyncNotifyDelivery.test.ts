// info 异步通知投递单测：与后台结果共用产出队列（轮内折入 / 空闲后续轮 / 代次失效）
import {
  bumpAsyncDeliveryEpoch,
  enqueueAsyncNotify,
  initIdeAsyncJobs,
  resetIdeAsyncJobsForTest,
  takeAsyncNotifyFollowUps,
  type IdeFollowUpEntry,
} from '../ideAsyncJobs';
import type { AsyncNotifyEntry } from '../asyncNotifyMessage';

/** 轮询等待条件成立 */
async function until(cond: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (cond()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** 构造一条通知 */
function makeNotify(threadId: string, id = 'job_1'): AsyncNotifyEntry {
  return {
    threadId,
    id,
    type: 'job',
    command: 'npm run dev',
    pattern: 'ERROR',
    running: () => true,
    lines: ['ERROR boom'],
    omitted: 0,
    stopped: false,
  };
}

describe('ideAsyncJobs 异步通知投递', () => {
  afterEach(() => {
    resetIdeAsyncJobsForTest();
  });

  it('线程忙时通知进入轮内队列，抽干后不再重复', () => {
    initIdeAsyncJobs({
      isThreadRunning: () => true,
      dispatchFollowUp: async () => undefined,
    });
    expect(enqueueAsyncNotify(makeNotify('t-busy'))).toBe(true);
    const batches = takeAsyncNotifyFollowUps('t-busy');
    expect(batches).toHaveLength(1);
    expect(batches[0].kind).toBe('async-notify');
    expect(batches[0].reports[0].id).toBe('job_1');
    expect(takeAsyncNotifyFollowUps('t-busy')).toEqual([]);
  });

  it('线程空闲时通知经后续轮通道投递', async () => {
    const delivered: IdeFollowUpEntry[] = [];
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async (entry) => {
        delivered.push(entry);
      },
    });
    expect(enqueueAsyncNotify(makeNotify('t-idle'))).toBe(true);
    await until(() => delivered.length > 0);
    expect(delivered[0].kind).toBe('async_notify');
    expect(delivered[0].threadId).toBe('t-idle');
    expect(delivered[0].text).toContain('ERROR boom');
    expect(delivered[0].notice).toContain('<system-notice>');
  });

  it('对话代次推进后旧通知在抽干时失效', () => {
    initIdeAsyncJobs({
      isThreadRunning: () => true,
      dispatchFollowUp: async () => undefined,
    });
    expect(enqueueAsyncNotify(makeNotify('t-epoch'))).toBe(true);
    bumpAsyncDeliveryEpoch('t-epoch');
    expect(takeAsyncNotifyFollowUps('t-epoch')).toEqual([]);
  });

  it('同一来源多批在同一 step 内合并', () => {
    initIdeAsyncJobs({
      isThreadRunning: () => true,
      dispatchFollowUp: async () => undefined,
    });
    enqueueAsyncNotify(makeNotify('t-merge'));
    enqueueAsyncNotify(makeNotify('t-merge'));
    const batches = takeAsyncNotifyFollowUps('t-merge');
    expect(batches).toHaveLength(1);
    expect(batches[0].reports[0].lines).toEqual(['ERROR boom', 'ERROR boom']);
  });
});
