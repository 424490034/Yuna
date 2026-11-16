/**
 * ideAsyncJobs 子代理完成投递单测。
 *
 * 覆盖：父线程忙时排队（下一 step 折入）、空闲时按后续轮唤醒。
 */

import {
  enqueueSubagentCompletionDelivery,
  initIdeAsyncJobs,
  resetAsyncDeliveryForThread,
  takeAsyncResultFollowUps,
  type IdeFollowUpEntry,
} from '../ideAsyncJobs';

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

describe('ideAsyncJobs 子代理完成投递', () => {
  afterEach(() => {
    resetAsyncDeliveryForThread('t-busy', '测试清理');
    resetAsyncDeliveryForThread('t-idle', '测试清理');
  });

  it('父线程忙时完成消息入队，下一 step 折入', () => {
    initIdeAsyncJobs({
      isThreadRunning: () => true,
      dispatchFollowUp: async () => undefined,
    });
    const ok = enqueueSubagentCompletionDelivery({
      threadId: 't-busy',
      taskId: 'ta-1',
      label: '探索代码',
      status: 'completed',
      result: '【子任务完成】探索代码（ta-1）\n产出',
      startTime: 1,
    });
    expect(ok).toBe(true);
    const batches = takeAsyncResultFollowUps('t-busy');
    expect(batches).toHaveLength(1);
    expect(batches[0].text).toContain('探索代码');
    expect(batches[0].jobs[0]).toMatchObject({ jobId: 'ta-1', type: 'task', status: 'completed' });
    // info 抽干后不再重复投递
    expect(takeAsyncResultFollowUps('t-busy')).toEqual([]);
  });

  it('父线程空闲时按后续轮唤醒', async () => {
    const delivered: IdeFollowUpEntry[] = [];
    initIdeAsyncJobs({
      isThreadRunning: () => false,
      dispatchFollowUp: async (entry) => {
        delivered.push(entry);
      },
    });
    const ok = enqueueSubagentCompletionDelivery({
      threadId: 't-idle',
      taskId: 'ta-2',
      label: '整理结论',
      status: 'completed',
      result: '【子任务完成】整理结论（ta-2）\n产出',
      startTime: 1,
    });
    expect(ok).toBe(true);
    await until(() => delivered.length > 0);
    expect(delivered[0].threadId).toBe('t-idle');
    expect(delivered[0].kind).toBe('async_result');
    expect(delivered[0].text).toContain('ta-2');
  });
});
