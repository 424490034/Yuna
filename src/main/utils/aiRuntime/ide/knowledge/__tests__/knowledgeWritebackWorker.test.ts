/**
 * knowledgeWritebackWorker 单测：到期筛选、认领、成功/失败退避、租约过期恢复（mock 存储/执行体）。
 */
jest.mock('../../../../nodeServer/store/ai/knowledgeWritebackJobStore', () => ({
  KnowledgeWritebackJobStore: {
    listOpenWritebackJobs: jest.fn(),
    claimWritebackJob: jest.fn(),
    updateWritebackJob: jest.fn(),
  },
}));
jest.mock('../knowledgeWritebackRunner', () => ({ executeWritebackJob: jest.fn() }));
jest.mock('../knowledgeWritebackEvents', () => ({ emitKnowledgeWritebackEvent: jest.fn() }));

import { KnowledgeWritebackJobStore } from '../../../../nodeServer/store/ai/knowledgeWritebackJobStore';
import { executeWritebackJob } from '../knowledgeWritebackRunner';
import { emitKnowledgeWritebackEvent } from '../knowledgeWritebackEvents';
import {
  processDueWritebackJobs,
  stopKnowledgeWritebackWorkerForTest,
} from '../knowledgeWritebackWorker';

const listMock = KnowledgeWritebackJobStore.listOpenWritebackJobs as jest.Mock;
const claimMock = KnowledgeWritebackJobStore.claimWritebackJob as jest.Mock;
const updateMock = KnowledgeWritebackJobStore.updateWritebackJob as jest.Mock;
const executeMock = executeWritebackJob as jest.Mock;
const emitMock = emitKnowledgeWritebackEvent as jest.Mock;

// info 任务夹具
function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-1', threadId: 'thread-1', assistantMessageId: 'assistant-1', userMessageId: 'user-1',
    userText: 'u', assistantText: 'a', provider: 'p', modelId: 'm', workspaceRoot: 'D:/proj',
    status: 'queued', attempts: 0, maxAttempts: 5, nextRetryAt: 0, leaseUntil: 0,
    lastError: '', resultJson: '', createdAt: 1, updatedAt: 1, ...overrides,
  };
}

describe('processDueWritebackJobs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stopKnowledgeWritebackWorkerForTest();
    claimMock.mockResolvedValue(true);
    updateMock.mockResolvedValue(undefined);
    executeMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    stopKnowledgeWritebackWorkerForTest();
  });

  it('空队列不做任何操作', async () => {
    listMock.mockResolvedValue([]);
    await processDueWritebackJobs();
    expect(claimMock).not.toHaveBeenCalled();
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('认领到期任务、递增尝试次数并执行', async () => {
    listMock.mockResolvedValueOnce([makeJob()]).mockResolvedValue([]);
    await processDueWritebackJobs();
    expect(claimMock).toHaveBeenCalledWith('job-1', expect.any(Number), expect.any(Number));
    expect(updateMock).toHaveBeenCalledWith('job-1', { attempts: 1, nextRetryAt: 0 });
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({
      id: 'job-1', attempts: 1, status: 'running',
    }));
  });

  it('未到期的 queued 与租约未过期的 running 不认领', async () => {
    const now = Date.now();
    listMock.mockResolvedValue([
      makeJob({ id: 'future', nextRetryAt: now + 60_000 }),
      makeJob({ id: 'leased', status: 'running', leaseUntil: now + 60_000 }),
    ]);
    await processDueWritebackJobs();
    expect(claimMock).not.toHaveBeenCalled();
  });

  it('租约过期的 running 任务可恢复认领', async () => {
    listMock.mockResolvedValueOnce([
      makeJob({ id: 'stuck', status: 'running', attempts: 2, leaseUntil: 1 }),
    ]).mockResolvedValue([]);
    await processDueWritebackJobs();
    expect(claimMock).toHaveBeenCalledWith('stuck', expect.any(Number), expect.any(Number));
    expect(updateMock).toHaveBeenCalledWith('stuck', { attempts: 3, nextRetryAt: 0 });
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'stuck', attempts: 3 }));
  });

  it('认领竞争失败时跳过执行', async () => {
    listMock.mockResolvedValueOnce([makeJob()]).mockResolvedValue([]);
    claimMock.mockResolvedValue(false);
    await processDueWritebackJobs();
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('首次失败按 5s 退避回 queued 并调度后续重试', async () => {
    listMock.mockResolvedValueOnce([makeJob({ attempts: 0 })]).mockResolvedValue([]);
    executeMock.mockRejectedValue(new Error('model timeout'));
    await processDueWritebackJobs();
    const failureCall = updateMock.mock.calls.find((call) => call[1]?.status === 'queued');
    expect(failureCall?.[0]).toBe('job-1');
    expect(failureCall?.[1]).toMatchObject({
      status: 'queued', leaseUntil: 0, lastError: 'model timeout',
      nextRetryAt: expect.any(Number),
    });
    expect(emitMock).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1', kind: 'job' }));
  });

  it('第 5 次失败标记 failed 并截断过长错误', async () => {
    listMock.mockResolvedValueOnce([makeJob({ attempts: 4 })]).mockResolvedValue([]);
    executeMock.mockRejectedValue(new Error('x'.repeat(2000)));
    await processDueWritebackJobs();
    const failedCall = updateMock.mock.calls.find((call) => call[1]?.status === 'failed');
    expect(failedCall?.[0]).toBe('job-1');
    expect(failedCall?.[1]).toMatchObject({ status: 'failed', leaseUntil: 0 });
    expect(String(failedCall?.[1]?.lastError).length).toBeLessThanOrEqual(1000);
  });
});
