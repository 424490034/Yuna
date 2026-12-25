/**
 * knowledgeWritebackQueue 单测：入队条件/幂等、手动重试校验与调度。
 */
jest.mock('../../../../nodeServer/store/ai/knowledgeWritebackJobStore', () => ({
  KnowledgeWritebackJobStore: {
    getId: jest.fn(() => 'job-new'),
    getWritebackJobByTurn: jest.fn(),
    createWritebackJob: jest.fn(),
    getWritebackJob: jest.fn(),
    updateWritebackJob: jest.fn(),
  },
}));
jest.mock('../knowledgeMountService', () => ({ resolveEffectiveMounts: jest.fn() }));
jest.mock('../knowledgeMountCore', () => ({ selectWritableMounts: jest.fn() }));
jest.mock('../knowledgeWritebackWorker', () => ({
  scheduleKnowledgeWritebackWorker: jest.fn(),
  initKnowledgeWritebackWorker: jest.fn(),
  processDueWritebackJobs: jest.fn(),
  stopKnowledgeWritebackWorkerForTest: jest.fn(),
}));
jest.mock('../knowledgeWritebackEvents', () => ({ emitKnowledgeWritebackEvent: jest.fn() }));

import { KnowledgeWritebackJobStore } from '../../../../nodeServer/store/ai/knowledgeWritebackJobStore';
import { resolveEffectiveMounts } from '../knowledgeMountService';
import { selectWritableMounts } from '../knowledgeMountCore';
import { scheduleKnowledgeWritebackWorker } from '../knowledgeWritebackWorker';
import { emitKnowledgeWritebackEvent } from '../knowledgeWritebackEvents';
import { enqueueTurnWriteback, retryWritebackJob } from '../knowledgeWritebackQueue';

const getByTurnMock = KnowledgeWritebackJobStore.getWritebackJobByTurn as jest.Mock;
const createJobMock = KnowledgeWritebackJobStore.createWritebackJob as jest.Mock;
const getJobMock = KnowledgeWritebackJobStore.getWritebackJob as jest.Mock;
const updateJobMock = KnowledgeWritebackJobStore.updateWritebackJob as jest.Mock;
const mountsMock = resolveEffectiveMounts as jest.Mock;
const writableMock = selectWritableMounts as jest.Mock;
const scheduleMock = scheduleKnowledgeWritebackWorker as jest.Mock;
const emitMock = emitKnowledgeWritebackEvent as jest.Mock;

// info 入队基础参数
const baseInput = {
  threadId: 'thread-1', workspaceRoot: 'D:/proj', assistantMessageId: 'assistant-1',
  userMessageId: 'user-1', userText: '问题', assistantText: '最终回答', provider: 'p', modelId: 'm',
};

// info 失败任务夹具
const failedJob = {
  id: 'job-f', threadId: 'thread-1', assistantMessageId: 'assistant-f', userMessageId: 'user-1',
  userText: 'u', assistantText: 'a', provider: 'p', modelId: 'm', workspaceRoot: 'D:/proj',
  status: 'failed', attempts: 5, maxAttempts: 5, nextRetryAt: 0, leaseUntil: 0,
  lastError: 'boom', resultJson: '', createdAt: 1, updatedAt: 1,
};

describe('enqueueTurnWriteback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mountsMock.mockResolvedValue([{ knowledgeBaseId: 1 }]);
    writableMock.mockReturnValue([{ knowledgeBaseId: 1 }]);
    getByTurnMock.mockResolvedValue(undefined);
    createJobMock.mockResolvedValue(undefined);
  });

  it('缺少 ID / 空回答直接拒绝且不访问挂载', async () => {
    expect(await enqueueTurnWriteback({ ...baseInput, threadId: ' ' })).toEqual({ enqueued: false, reason: 'missing-id' });
    expect(await enqueueTurnWriteback({ ...baseInput, assistantText: '  ' })).toEqual({ enqueued: false, reason: 'empty-answer' });
    expect(mountsMock).not.toHaveBeenCalled();
  });

  it('无可写挂载或挂载解析异常不入队', async () => {
    writableMock.mockReturnValue([]);
    expect(await enqueueTurnWriteback(baseInput)).toEqual({ enqueued: false, reason: 'no-writable-mount' });
    mountsMock.mockRejectedValue(new Error('db'));
    expect(await enqueueTurnWriteback(baseInput)).toEqual({ enqueued: false, reason: 'mount-resolve-failed' });
    expect(createJobMock).not.toHaveBeenCalled();
  });

  it('已有同轮任务返回 already-enqueued', async () => {
    getByTurnMock.mockResolvedValue({ id: 'job-existing' });
    expect(await enqueueTurnWriteback(baseInput)).toEqual({
      enqueued: false, jobId: 'job-existing', reason: 'already-enqueued',
    });
    expect(createJobMock).not.toHaveBeenCalled();
  });

  it('成功入队写入 queued 任务并调度 worker、推送事件', async () => {
    const result = await enqueueTurnWriteback(baseInput);
    expect(result).toEqual({ enqueued: true, jobId: 'job-new' });
    expect(createJobMock).toHaveBeenCalledWith(expect.objectContaining({
      id: 'job-new', threadId: 'thread-1', assistantMessageId: 'assistant-1',
      userText: '问题', assistantText: '最终回答', status: 'queued', attempts: 0,
      maxAttempts: 5, workspaceRoot: 'D:/proj',
    }));
    expect(scheduleMock).toHaveBeenCalledWith(0);
    expect(emitMock).toHaveBeenCalledWith(expect.objectContaining({
      threadId: 'thread-1', assistantMessageId: 'assistant-1', jobId: 'job-new', kind: 'job',
    }));
  });

  it('唯一键冲突时按幂等返回既有任务', async () => {
    createJobMock.mockRejectedValue(new Error('UNIQUE'));
    getByTurnMock.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: 'job-raced' });
    expect(await enqueueTurnWriteback(baseInput)).toEqual({
      enqueued: false, jobId: 'job-raced', reason: 'already-enqueued',
    });
  });

  it('唯一键冲突且查不到既有任务时重新抛出', async () => {
    createJobMock.mockRejectedValue(new Error('UNIQUE'));
    getByTurnMock.mockResolvedValue(undefined);
    await expect(enqueueTurnWriteback(baseInput)).rejects.toThrow('UNIQUE');
  });
});

describe('retryWritebackJob', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    updateJobMock.mockResolvedValue(undefined);
  });

  it('参数与状态校验', async () => {
    await expect(retryWritebackJob('')).rejects.toThrow(/任务 ID/);
    getJobMock.mockResolvedValue(undefined);
    await expect(retryWritebackJob('missing')).rejects.toThrow(/回写任务不存在/);
    getJobMock.mockResolvedValue({ ...failedJob, status: 'completed' });
    await expect(retryWritebackJob('job-f')).rejects.toThrow(/仅失败的回写任务/);
    expect(updateJobMock).not.toHaveBeenCalled();
  });

  it('失败任务重置为 queued 并清空尝试次数后调度', async () => {
    getJobMock.mockResolvedValue(failedJob);
    const updated = await retryWritebackJob('job-f');
    expect(updateJobMock).toHaveBeenCalledWith('job-f', {
      status: 'queued', attempts: 0, nextRetryAt: 0, leaseUntil: 0, lastError: '',
    });
    expect(updated).toMatchObject({ id: 'job-f', status: 'queued', attempts: 0, lastError: '' });
    expect(scheduleMock).toHaveBeenCalledWith(0);
    expect(emitMock).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-f', kind: 'job' }));
  });
});
