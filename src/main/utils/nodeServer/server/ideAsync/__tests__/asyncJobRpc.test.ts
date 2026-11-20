/** 后台任务 RPC 测试：worker 作业纳入快照，取消返回不支持而非报错。 */

import type { IdeAsyncResultFrame } from '../../../../ai/tools/ide/protocol';
import { handleAsyncJobRpc } from '../asyncJobRpc';
import {
  clearWorkerAsyncJobs,
  recordWorkerAsyncJobResult,
} from '../../../../aiRuntime/ide/chat/workerAsyncJobRegistry';

/** 主进程管理器返回值（默认无管理器） */
const mockGetManager = jest.fn();

jest.mock('../../../../aiRuntime/ide/chat/ideAsyncJobs', () => ({
  getIdeAsyncJobManager: () => mockGetManager(),
}));

/** 构造 worker 结果帧 */
function makeFrame(jobId: string): IdeAsyncResultFrame {
  return {
    type: 'async-result',
    sessionKey: 'thread-1',
    job: {
      id: jobId,
      type: 'eval',
      status: 'completed',
      startTime: 100,
      label: '单元格',
    },
    text: '结果正文',
  };
}

beforeEach(() => {
  clearWorkerAsyncJobs();
  mockGetManager.mockReset();
  mockGetManager.mockReturnValue(null);
});

describe('后台任务快照', () => {
  it('无主进程管理器时仍返回 worker 作业快照', async () => {
    recordWorkerAsyncJobResult(makeFrame('bg_1'), 300);
    const result = await handleAsyncJobRpc({ action: 'snapshot' });
    expect(result.ok).toBe(true);
    expect(result.jobs?.map((job) => job.id)).toEqual(['bg_1']);
  });

  it('主进程任务快照带出已投递与待投递状态', async () => {
    mockGetManager.mockReturnValue({
      list: () => [
        {
          id: 'job_delivered',
          threadId: 't1',
          type: 'bash',
          status: 'completed',
          startTime: 100,
          endTime: 200,
          label: 'build',
          delivered: true,
          abortController: new AbortController(),
        },
        {
          id: 'job_pending',
          threadId: 't1',
          type: 'bash',
          status: 'completed',
          startTime: 300,
          endTime: 400,
          label: 'test',
          delivered: false,
          abortController: new AbortController(),
        },
      ],
      isDeliveryPending: (jobId: string) => jobId === 'job_pending',
    });
    const result = await handleAsyncJobRpc({ action: 'snapshot' });
    expect(result.jobs?.map((job) => [job.id, job.delivered, job.deliveryPending])).toEqual([
      ['job_pending', false, true],
      ['job_delivered', true, false],
    ]);
  });
});

describe('后台任务取消', () => {
  it('取消 worker 作业返回明确不支持标记', async () => {
    recordWorkerAsyncJobResult(makeFrame('bg_2'), 300);
    const result = await handleAsyncJobRpc({ action: 'cancel', jobId: 'bg_2' });
    expect(result).toMatchObject({
      ok: true,
      cancelled: false,
      unsupported: true,
    });
    expect(result.message).toContain('do not support cancellation');
  });

  it('主进程管理器不可用且作业未登记时返回通道不可用', async () => {
    const result = await handleAsyncJobRpc({ action: 'cancel', jobId: 'bg_missing' });
    expect(result).toMatchObject({
      ok: false,
      error: 'background jobs are unavailable',
    });
  });
});
