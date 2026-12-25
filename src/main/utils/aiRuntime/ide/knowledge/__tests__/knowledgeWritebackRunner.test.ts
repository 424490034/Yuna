/**
 * knowledgeWritebackRunner 单测：任务编排、策略分流、候选幂等与结果汇总（mock 存储/提取/落地）。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: { getKnowledgeDetail: jest.fn() },
}));
jest.mock('../../../../nodeServer/store/ai/knowledgeWritebackJobStore', () => ({
  KnowledgeWritebackJobStore: { updateWritebackJob: jest.fn() },
}));
jest.mock('../../../../nodeServer/store/ai/knowledgeWritebackCandidateStore', () => ({
  KnowledgeWritebackCandidateStore: {
    getId: jest.fn(() => 'cand-new'),
    findWritebackCandidateByDedupe: jest.fn(),
    createWritebackCandidate: jest.fn(),
    updateWritebackCandidate: jest.fn(),
  },
}));
jest.mock('../knowledgeMountService', () => ({ resolveEffectiveMounts: jest.fn() }));
jest.mock('../knowledgeMountCore', () => ({ selectWritableMounts: jest.fn() }));
jest.mock('../knowledgeSettingsReader', () => ({ readKnowledgeWritebackSettings: jest.fn() }));
jest.mock('../knowledgeWritebackExtract', () => ({ extractCandidatesForJob: jest.fn() }));
jest.mock('../knowledgeWritebackPrepare', () => ({ prepareWritebackCandidates: jest.fn() }));
jest.mock('../knowledgeWritebackRunnerHelpers', () => ({
  buildCandidateRow: jest.fn(),
  applyPreparedCandidate: jest.fn(),
  resolveWritableBases: jest.fn(),
  finishWritebackJob: jest.fn(),
}));

import { KnowledgeWritebackCandidateStore } from '../../../../nodeServer/store/ai/knowledgeWritebackCandidateStore';
import { resolveEffectiveMounts } from '../knowledgeMountService';
import { selectWritableMounts } from '../knowledgeMountCore';
import { readKnowledgeWritebackSettings } from '../knowledgeSettingsReader';
import { extractCandidatesForJob } from '../knowledgeWritebackExtract';
import { prepareWritebackCandidates } from '../knowledgeWritebackPrepare';
import {
  applyPreparedCandidate,
  buildCandidateRow,
  finishWritebackJob,
  resolveWritableBases,
} from '../knowledgeWritebackRunnerHelpers';
import { executeWritebackJob } from '../knowledgeWritebackRunner';
import type { AIKnowledgeWritebackJob } from '../../../../nodeServer/types/ai/knowledgeType';
import type { WritableBaseInternal } from '../knowledgeWritebackExtract';

const findMock = KnowledgeWritebackCandidateStore.findWritebackCandidateByDedupe as jest.Mock;
const createCandidateMock = KnowledgeWritebackCandidateStore.createWritebackCandidate as jest.Mock;
const updateCandidateMock = KnowledgeWritebackCandidateStore.updateWritebackCandidate as jest.Mock;
const mountsMock = resolveEffectiveMounts as jest.Mock;
const selectWritableMock = selectWritableMounts as jest.Mock;
const settingsMock = readKnowledgeWritebackSettings as jest.Mock;
const extractMock = extractCandidatesForJob as jest.Mock;
const prepareMock = prepareWritebackCandidates as jest.Mock;
const buildRowMock = buildCandidateRow as jest.Mock;
const applyMock = applyPreparedCandidate as jest.Mock;
const resolveBasesMock = resolveWritableBases as jest.Mock;
const finishMock = finishWritebackJob as jest.Mock;

// info 任务夹具
const job: AIKnowledgeWritebackJob = {
  id: 'job-1', threadId: 'thread-1', assistantMessageId: 'assistant-1', userMessageId: 'user-1',
  userText: '问', assistantText: '答', provider: 'p', modelId: 'm', workspaceRoot: 'D:/proj',
  status: 'running', attempts: 1, maxAttempts: 5, nextRetryAt: 0, leaseUntil: 0,
  lastError: '', resultJson: '', createdAt: 1, updatedAt: 1,
};

// info 可写库夹具
const baseInternal = {
  baseId: 1, name: '库1', description: '', extractionInstructions: '',
  writeMode: 'direct', writebackPolicy: 'conservative',
  base: { id: 1, name: '库1', rootPath: 'D:/kb/1' },
} as unknown as WritableBaseInternal;

// info 已准备候选夹具
function makePrepared(overrides: Record<string, unknown> = {}) {
  return {
    candidate: {
      baseId: 1, action: 'create', targetItemId: null, title: '标题', markdown: '正文',
      oldText: null, reason: '理由', confidence: 0.9,
    },
    base: baseInternal,
    baseVersion: null,
    baseHash: null,
    conflictReason: '',
    ...overrides,
  };
}

// info 候选行夹具
function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cand-new', jobId: 'job-1', baseId: 1, targetItemId: null, action: 'create',
    title: '标题', markdown: '正文', oldText: null, reason: '理由', confidence: 0.9,
    status: 'pending', reviewNote: '', baseVersion: null, baseHash: null,
    sourceThreadId: 'thread-1', sourceAssistantMessageId: 'assistant-1',
    appliedItemId: null, dedupeKey: 'key-1', createdAt: 1, reviewedAt: 0, ...overrides,
  };
}

describe('executeWritebackJob', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    settingsMock.mockReturnValue({ writebackPolicy: 'conservative', writebackModelMode: 'base-first' });
    mountsMock.mockResolvedValue([{ knowledgeBaseId: 1 }]);
    selectWritableMock.mockReturnValue([{ knowledgeBaseId: 1 }]);
    resolveBasesMock.mockResolvedValue([baseInternal]);
    extractMock.mockResolvedValue({ candidates: [], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [], skipped: [] });
    findMock.mockResolvedValue(undefined);
    buildRowMock.mockReturnValue(makeRow());
    createCandidateMock.mockResolvedValue(undefined);
    updateCandidateMock.mockResolvedValue(undefined);
    finishMock.mockResolvedValue(undefined);
    applyMock.mockResolvedValue({ ok: true, appliedItemId: 'item-1', version: 1 });
  });

  it('无可写挂载时标记 skipped(unmounted)', async () => {
    resolveBasesMock.mockResolvedValue([]);
    await executeWritebackJob(job);
    expect(finishMock).toHaveBeenCalledWith(job, 'skipped', expect.stringContaining('unmounted'));
    expect(extractMock).not.toHaveBeenCalled();
  });

  it('direct 模式高置信度候选直接写入并汇总 written', async () => {
    const prepared = makePrepared();
    extractMock.mockResolvedValue({ candidates: [{ candidate: prepared.candidate, routeKey: 'k' }], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [prepared], skipped: [] });
    await executeWritebackJob(job);
    expect(createCandidateMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending' }));
    expect(applyMock).toHaveBeenCalled();
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-new', expect.objectContaining({
      status: 'approved', appliedItemId: 'item-1',
    }));
    const summary = JSON.parse(String(finishMock.mock.calls[0]?.[2]));
    expect(summary.totals.written).toBe(1);
    expect(finishMock.mock.calls[0]?.[1]).toBe('completed');
  });

  it('audit 模式与冲突候选进入待审核，不直接写入', async () => {
    const auditBase: WritableBaseInternal = { ...baseInternal, writeMode: 'audit' };
    const preparedAudit = makePrepared({ base: auditBase });
    extractMock.mockResolvedValue({ candidates: [{ candidate: preparedAudit.candidate, routeKey: 'k' }], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [preparedAudit], skipped: [] });
    await executeWritebackJob(job);
    expect(applyMock).not.toHaveBeenCalled();
    expect(JSON.parse(String(finishMock.mock.calls[0]?.[2])).totals.pending).toBe(1);

    jest.clearAllMocks();
    settingsMock.mockReturnValue({ writebackPolicy: 'conservative', writebackModelMode: 'base-first' });
    mountsMock.mockResolvedValue([{ knowledgeBaseId: 1 }]);
    selectWritableMock.mockReturnValue([{ knowledgeBaseId: 1 }]);
    resolveBasesMock.mockResolvedValue([baseInternal]);
    finishMock.mockResolvedValue(undefined);
    findMock.mockResolvedValue(undefined);
    createCandidateMock.mockResolvedValue(undefined);
    updateCandidateMock.mockResolvedValue(undefined);
    const preparedConflict = makePrepared({ conflictReason: '锚点失效' });
    extractMock.mockResolvedValue({ candidates: [{ candidate: preparedConflict.candidate, routeKey: 'k' }], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [preparedConflict], skipped: [] });
    await executeWritebackJob(job);
    expect(applyMock).not.toHaveBeenCalled();
    expect(buildRowMock).toHaveBeenCalledWith(job, preparedConflict, expect.any(String), '锚点失效');
    expect(JSON.parse(String(finishMock.mock.calls[0]?.[2])).totals.pending).toBe(1);
  });

  it('直接写入返回冲突时保留 pending；非冲突错误抛出让任务重试', async () => {
    const prepared = makePrepared();
    extractMock.mockResolvedValue({ candidates: [{ candidate: prepared.candidate, routeKey: 'k' }], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [prepared], skipped: [] });
    applyMock.mockResolvedValue({ ok: false, conflict: true, reason: '版本已变化' });
    await executeWritebackJob(job);
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-new', { reviewNote: '版本已变化' });
    expect(JSON.parse(String(finishMock.mock.calls[0]?.[2])).totals.pending).toBe(1);

    jest.clearAllMocks();
    settingsMock.mockReturnValue({ writebackPolicy: 'conservative', writebackModelMode: 'base-first' });
    mountsMock.mockResolvedValue([{ knowledgeBaseId: 1 }]);
    selectWritableMock.mockReturnValue([{ knowledgeBaseId: 1 }]);
    resolveBasesMock.mockResolvedValue([baseInternal]);
    extractMock.mockResolvedValue({ candidates: [{ candidate: prepared.candidate, routeKey: 'k' }], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [prepared], skipped: [] });
    findMock.mockResolvedValue(undefined);
    buildRowMock.mockReturnValue(makeRow());
    createCandidateMock.mockResolvedValue(undefined);
    updateCandidateMock.mockResolvedValue(undefined);
    applyMock.mockResolvedValue({ ok: false, conflict: false, error: 'disk full' });
    await expect(executeWritebackJob(job)).rejects.toThrow('disk full');
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-new', { reviewNote: '应用失败: disk full' });
    expect(finishMock).not.toHaveBeenCalled();
  });

  it('已批准的既有候选幂等跳过重复写入并计数', async () => {
    const prepared = makePrepared();
    extractMock.mockResolvedValue({ candidates: [{ candidate: prepared.candidate, routeKey: 'k' }], skipped: [], rejectedSensitive: 0 });
    prepareMock.mockResolvedValue({ prepared: [prepared], skipped: [] });
    findMock.mockResolvedValue(makeRow({ status: 'approved', appliedItemId: 'item-1' }));
    await executeWritebackJob(job);
    expect(createCandidateMock).not.toHaveBeenCalled();
    expect(applyMock).not.toHaveBeenCalled();
    expect(JSON.parse(String(finishMock.mock.calls[0]?.[2])).totals.written).toBe(1);
  });

  it('提取阶段敏感拒绝/跳过计入逐库统计', async () => {
    const prepared = makePrepared();
    extractMock.mockResolvedValue({
      candidates: [{ candidate: prepared.candidate, routeKey: 'k' }],
      skipped: [
        { baseId: 1, reason: '敏感内容（凭据/私钥等）拒绝写入知识库' },
        { baseId: 1, reason: '模型输出缺少字段' },
      ],
      rejectedSensitive: 1,
    });
    prepareMock.mockResolvedValue({ prepared: [prepared], skipped: [] });
    await executeWritebackJob(job);
    const summary = JSON.parse(String(finishMock.mock.calls[0]?.[2]));
    expect(summary.bases[0]).toMatchObject({ rejectedSensitive: 1, skipped: 1 });
  });
});
