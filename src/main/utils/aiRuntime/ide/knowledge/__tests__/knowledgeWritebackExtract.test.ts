/**
 * knowledgeWritebackExtract 单测：路由分组、关联片段查询、候选校验/敏感统计与解析失败。
 */
jest.mock('../../../../ai/tools/repository/KnowledgeSearchService', () => ({
  KnowledgeSearchService: { search: jest.fn() },
}));
jest.mock('../../../../ai/tools/repository/EmbeddingService', () => ({
  EmbeddingService: { generateEmbedding: jest.fn() },
}));
jest.mock('../knowledgeWritebackModel', () => ({
  callWritebackExtractionModel: jest.fn(),
}));

import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../../ai/tools/repository/EmbeddingService';
import { extractCandidatesForJob, type WritableBaseInternal } from '../knowledgeWritebackExtract';
import type { AIKnowledgeWritebackJob, AIKnowledgeModel } from '../../../../nodeServer/types/ai/knowledgeType';

const searchMock = KnowledgeSearchService.search as jest.Mock;
const embeddingMock = EmbeddingService.generateEmbedding as jest.Mock;

// info 任务夹具
const job: AIKnowledgeWritebackJob = {
  id: 'job-1', threadId: 'thread-1', assistantMessageId: 'assistant-1', userMessageId: 'user-1',
  userText: '部署端口问题', assistantText: '生产统一 3080', provider: 'p1', modelId: 'm1',
  workspaceRoot: 'D:/proj', status: 'running', attempts: 1, maxAttempts: 5,
  nextRetryAt: 0, leaseUntil: 0, lastError: '', resultJson: '', createdAt: 1, updatedAt: 1,
};

// info 带专用模型的可写库
const baseWithDedicated: WritableBaseInternal = {
  baseId: 1, name: '项目规范', description: '部署约定', extractionInstructions: '只收长期约定',
  writeMode: 'direct', writebackPolicy: 'conservative',
  base: {
    id: 1, name: '项目规范', searchMode: 'keyword',
    writebackProvider: 'p2', writebackModel: 'm2',
  } as AIKnowledgeModel,
};

// info 跟随会话模型的可写库
const baseSessionOnly: WritableBaseInternal = {
  baseId: 2, name: '前端指南', description: '组件约定', extractionInstructions: '',
  writeMode: 'audit', writebackPolicy: 'proactive',
  base: { id: 2, name: '前端指南', searchMode: 'keyword' } as AIKnowledgeModel,
};

// info 合法候选 JSON
function validCandidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    baseId: 1, action: 'create', title: 'Docker 部署端口',
    markdown: '生产统一监听 3080 端口。', reason: '用户确认', confidence: 0.9, ...overrides,
  };
}

describe('extractCandidatesForJob', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    searchMock.mockResolvedValue([]);
    embeddingMock.mockResolvedValue([0.1, 0.2]);
  });

  it('无库直接返回空结果且不调用模型', async () => {
    const callModel = jest.fn();
    const result = await extractCandidatesForJob({
      job, bases: [], settings: { writebackPolicy: 'conservative', writebackModelMode: 'base-first' }, callModel,
    });
    expect(result).toEqual({ candidates: [], skipped: [], rejectedSensitive: 0 });
    expect(callModel).not.toHaveBeenCalled();
  });

  it('base-first 按路由分组（专用模型优先），并将关联片段注入提示', async () => {
    searchMock.mockResolvedValue([
      { itemId: 'i1', itemName: '已有文档', content: '已有片段内容', baseId: 1 },
    ]);
    const callModel = jest.fn()
      .mockResolvedValueOnce(JSON.stringify({ candidates: [validCandidate()] }))
      .mockResolvedValueOnce(JSON.stringify({ candidates: [validCandidate({ baseId: 2, action: 'create', title: '前端约定' })] }));
    const result = await extractCandidatesForJob({
      job, bases: [baseWithDedicated, baseSessionOnly],
      settings: { writebackPolicy: 'conservative', writebackModelMode: 'base-first' }, callModel,
    });
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(callModel.mock.calls[0]?.[0].route).toEqual({ provider: 'p2', modelId: 'm2' });
    expect(callModel.mock.calls[1]?.[0].route).toEqual({ provider: 'p1', modelId: 'm1' });
    expect(callModel.mock.calls[0]?.[0].prompt).toContain('"itemId":"i1"');
    expect(callModel.mock.calls[0]?.[0].prompt).toContain('只收长期约定');
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]?.routeKey).toBe('p2\u0000m2');
    expect(result.candidates[1]?.routeKey).toBe('p1\u0000m1');
  });

  it('session-only 一律使用会话模型路由', async () => {
    const callModel = jest.fn().mockResolvedValue(JSON.stringify({ candidates: [] }));
    await extractCandidatesForJob({
      job, bases: [baseWithDedicated, baseSessionOnly],
      settings: { writebackPolicy: 'conservative', writebackModelMode: 'session-only' }, callModel,
    });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(callModel.mock.calls[0]?.[0].route).toEqual({ provider: 'p1', modelId: 'm1' });
  });

  it('无效候选与敏感内容被丢弃并分类统计', async () => {
    const callModel = jest.fn().mockResolvedValue(JSON.stringify({
      candidates: [
        validCandidate(),
        validCandidate({ baseId: 9 }),
        validCandidate({ markdown: 'api_key = "abcdefghijklmnop"' }),
        validCandidate({ confidence: 2 }),
      ],
    }));
    const result = await extractCandidatesForJob({
      job, bases: [baseWithDedicated],
      settings: { writebackPolicy: 'conservative', writebackModelMode: 'base-first' }, callModel,
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.rejectedSensitive).toBe(1);
    expect(result.skipped).toHaveLength(3);
    expect(result.skipped.find((item) => item.reason.includes('敏感内容'))?.baseId).toBe(1);
    expect(result.skipped.find((item) => item.reason.includes('baseId 9'))?.baseId).toBe(9);
  });

  it('关联片段查询失败不影响提取；模型输出非法 JSON 时抛出错误', async () => {
    searchMock.mockRejectedValue(new Error('search down'));
    const callModel = jest.fn().mockResolvedValue('not json');
    await expect(extractCandidatesForJob({
      job, bases: [baseWithDedicated],
      settings: { writebackPolicy: 'conservative', writebackModelMode: 'base-first' }, callModel,
    })).rejects.toThrow(/回写提取输出解析失败/);
  });

  it('向量模式库生成查询向量失败时回退关键词且不阻断', async () => {
    embeddingMock.mockRejectedValue(new Error('embedding down'));
    searchMock.mockResolvedValue([]);
    const hybridBase: WritableBaseInternal = {
      ...baseWithDedicated,
      base: { ...baseWithDedicated.base, searchMode: 'hybrid', embeddingModelId: 'emb-1' } as AIKnowledgeModel,
    };
    const callModel = jest.fn().mockResolvedValue(JSON.stringify({ candidates: [] }));
    await extractCandidatesForJob({
      job, bases: [hybridBase],
      settings: { writebackPolicy: 'conservative', writebackModelMode: 'base-first' }, callModel,
    });
    expect(searchMock).toHaveBeenCalledWith(expect.objectContaining({ queryVector: undefined }));
  });
});
