/** 后台任务 RPC 测试：worker 作业纳入快照，取消返回不支持而非报错。 */

import type { IdeAsyncResultFrame } from '../../../../ai/tools/ide/protocol';
import type { IdeEvictedJob } from '../../../../aiRuntime/ide/chat/asyncJobManagerCore';
import { handleAsyncJobRpc } from '../asyncJobRpc';
import {
  clearWorkerAsyncJobs,
  recordWorkerAsyncJobResult,
} from '../../../../aiRuntime/ide/chat/workerAsyncJobRegistry';

/** 主进程管理器返回值（默认无管理器） */
const mockGetManager = jest.fn();

/** 子代理任务视图最小结构（测试桩） */
interface SubAgentJobViewStub {
  id: string;
  type: string;
  status: string;
  label: string;
  startTime: number;
  agentId?: string;
}

/** 子代理任务视图返回值（默认无任务） */
const mockListSubAgentJobViews = jest.fn((_threadId?: string): SubAgentJobViewStub[] => []);

jest.mock('../../../../aiRuntime/ide/chat/ideAsyncJobs', () => ({
  getIdeAsyncJobManager: () => mockGetManager(),
  listSubAgentJobViews: (threadId: string) => mockListSubAgentJobViews(threadId),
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
  mockListSubAgentJobViews.mockReset();
  mockListSubAgentJobViews.mockReturnValue([]);
});

describe('后台任务快照', () => {
  it('无主进程管理器时仍返回 worker 作业快照', async () => {
    recordWorkerAsyncJobResult(makeFrame('bg_1'), 300);
    const result = await handleAsyncJobRpc({ action: 'snapshot' });
    expect(result.ok).toBe(true);
    expect(result.jobs?.map((job) => job.id)).toEqual(['bg_1']);
  });

  it('指定线程时合并子代理任务视图', async () => {
    mockListSubAgentJobViews.mockReturnValue([
      {
        id: 'ta-1',
        type: 'task',
        status: 'running',
        label: '子代理任务',
        startTime: 100,
        agentId: 'ta-1',
      },
    ]);
    const result = await handleAsyncJobRpc({ action: 'snapshot', threadId: 'thread-1' });
    expect(mockListSubAgentJobViews).toHaveBeenCalledWith('thread-1');
    expect(result.jobs?.map((job) => job.id)).toEqual(['ta-1']);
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

describe('后台任务驱逐墓碑', () => {
  /** 已驱逐任务记录 */
  const record: IdeEvictedJob = {
    id: 'job_gone',
    type: 'bash',
    label: 'build',
    threadId: 'thread-a',
    ownerId: 'owner-a',
    status: 'completed',
    endTime: 200,
    delivered: true,
    reason: 'cleared',
    evictedAt: 300,
  };

  /** 构造只返回指定 owner 墓碑的管理器 */
  function managerWithTombstone(): {
    cancel: () => boolean;
    get: () => undefined;
    list: () => Array<{
      id: string;
      threadId: string;
      ownerId: string;
      type: 'bash';
      status: 'completed';
      startTime: number;
      endTime: number;
      label: string;
      delivered: boolean;
      abortController: AbortController;
    }>;
    isDeliveryPending: () => boolean;
    getEvictedJob: (jobId: string, filter?: { ownerId?: string }) => IdeEvictedJob | undefined;
  } {
    return {
      cancel: () => false,
      get: () => undefined,
      list: () => [
        {
          id: 'job_a',
          threadId: 'owner-a',
          ownerId: 'owner-a',
          type: 'bash',
          status: 'completed',
          startTime: 100,
          endTime: 200,
          label: 'a',
          delivered: false,
          abortController: new AbortController(),
        },
        {
          id: 'job_b',
          threadId: 'owner-b',
          ownerId: 'owner-b',
          type: 'bash',
          status: 'completed',
          startTime: 300,
          endTime: 400,
          label: 'b',
          delivered: false,
          abortController: new AbortController(),
        },
      ],
      isDeliveryPending: () => false,
      getEvictedJob: (jobId, filter) =>
        jobId === record.id && filter?.ownerId === record.ownerId
          ? record
          : undefined,
    };
  }

  it('取消已驱逐任务返回墓碑而非仅未找到', async () => {
    mockGetManager.mockReturnValue(managerWithTombstone());
    const result = await handleAsyncJobRpc({
      action: 'cancel',
      jobId: 'job_gone',
      ownerId: 'owner-a',
    });
    expect(result.ok).toBe(true);
    expect(result.cancelled).toBe(false);
    expect(result.evicted).toMatchObject({
      id: 'job_gone',
      reason: 'cleared',
      delivered: true,
    });
    expect(result.message).toContain('job_gone');
  });

  it('跨 owner 查询墓碑被拒绝', async () => {
    mockGetManager.mockReturnValue(managerWithTombstone());
    const result = await handleAsyncJobRpc({
      action: 'cancel',
      jobId: 'job_gone',
      ownerId: 'owner-b',
    });
    expect(result.ok).toBe(false);
    expect(result.evicted).toBeUndefined();
    expect(result.error).toContain('not found');
  });

  it('快照按 owner 过滤，跨 owner 任务不可见', async () => {
    mockGetManager.mockReturnValue(managerWithTombstone());
    const result = await handleAsyncJobRpc({
      action: 'snapshot',
      ownerId: 'owner-a',
    });
    expect(result.jobs?.map((job) => job.id)).toEqual(['job_a']);
    // info threadId 在 ownerId 缺省时作为归属键
    const byThread = await handleAsyncJobRpc({
      action: 'snapshot',
      threadId: 'owner-b',
    });
    expect(byThread.jobs?.map((job) => job.id)).toEqual(['job_b']);
  });
});
