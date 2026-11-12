// info worker 后台作业结果投递接线测试：帧字段映射到会话系统事件消息

import type { IdeAsyncResultFrame } from '../../../../ai/tools/ide/protocol';
import { deliverKernelAsyncResult } from '../ideKernelAsyncResult';

/** 已入队的投递条目记录 */
const mockDeliveries: unknown[] = [];
/** 线程存在性判据返回值 */
let mockThreadKnown = true;

jest.mock('../ideAsyncJobs', () => ({
  isIdeThreadKnown: () => mockThreadKnown,
  enqueueServiceCompletion: async (entry: unknown) => {
    mockDeliveries.push(entry);
    return true;
  },
}));

/** 构造一帧后台作业结果 */
function makeFrame(overrides: Partial<IdeAsyncResultFrame> = {}): IdeAsyncResultFrame {
  return {
    type: 'async-result',
    sessionKey: 'thread-1',
    job: { id: 'job-1', type: 'eval', status: 'completed', startTime: 200, label: 'cell' },
    text: '结果正文',
    ...overrides,
  };
}

beforeEach(() => {
  mockDeliveries.length = 0;
  mockThreadKnown = true;
});

describe('worker 后台作业结果投递', () => {
  it('帧字段映射为常驻服务完成投递条目', async () => {
    const delivered = await deliverKernelAsyncResult(makeFrame());
    expect(delivered).toBe(true);
    expect(mockDeliveries).toEqual([
      {
        jobId: 'job-1',
        threadId: 'thread-1',
        type: 'eval',
        label: 'cell',
        status: 'completed',
        startTime: 200,
        result: '结果正文',
      },
    ]);
  });

  it('失败与取消状态归一为 failed', async () => {
    await deliverKernelAsyncResult(
      makeFrame({ job: { id: 'job-2', type: 'eval', status: 'cancelled' } }),
    );
    expect(mockDeliveries[0]).toMatchObject({ status: 'failed' });
  });

  it('缺省开始时间以入队时刻补齐', async () => {
    await deliverKernelAsyncResult(
      makeFrame({ job: { id: 'job-3', type: 'eval', status: 'completed' } }),
    );
    expect(mockDeliveries[0]).toMatchObject({ startTime: expect.any(Number) });
  });

  it('来源线程已删除时丢弃', async () => {
    mockThreadKnown = false;
    const delivered = await deliverKernelAsyncResult(makeFrame());
    expect(delivered).toBe(false);
    expect(mockDeliveries).toHaveLength(0);
  });
});
