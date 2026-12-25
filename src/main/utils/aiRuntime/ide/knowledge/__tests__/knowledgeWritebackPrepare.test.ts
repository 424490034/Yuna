/**
 * knowledgeWritebackPrepare 单测：同标题冲突、非 note 目标、重复追加、锚点失效与去重。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: { getItemsByBaseId: jest.fn() },
}));
jest.mock('../knowledgeWritebackApply', () => ({
  inspectWritebackTarget: jest.fn(),
  createWritebackNoteItem: jest.fn(),
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { inspectWritebackTarget } from '../knowledgeWritebackApply';
import { prepareWritebackCandidates } from '../knowledgeWritebackPrepare';
import type { ExtractedCandidate, WritableBaseInternal } from '../knowledgeWritebackExtract';
import type { AIKnowledgeItem, AIKnowledgeModel } from '../../../../nodeServer/types/ai/knowledgeType';

const getItemsMock = AIKnowledgeStore.getItemsByBaseId as jest.Mock;
const inspectMock = inspectWritebackTarget as jest.Mock;

// info 构造可写库上下文
const baseInternal: WritableBaseInternal = {
  baseId: 1,
  name: '项目规范',
  description: '部署约定',
  extractionInstructions: '',
  writeMode: 'direct',
  writebackPolicy: 'conservative',
  base: { id: 1, name: '项目规范' } as AIKnowledgeModel,
};

// info 构造知识项
function makeItem(overrides: Partial<AIKnowledgeItem>): AIKnowledgeItem {
  return {
    id: 'item-1',
    baseId: 1,
    type: 'note',
    path: 'note_1.md',
    name: 'note',
    status: 'completed',
    source: 'note',
    chunkCount: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

// info 构造提取候选
function makeCandidate(overrides: Record<string, unknown> = {}): ExtractedCandidate {
  return {
    routeKey: 'p\u0000m',
    candidate: {
      baseId: 1,
      action: 'append',
      targetItemId: 'item-1',
      title: null,
      markdown: '新内容',
      oldText: null,
      reason: '用户确认',
      confidence: 0.9,
      ...overrides,
    } as ExtractedCandidate['candidate'],
  };
}

describe('prepareWritebackCandidates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getItemsMock.mockResolvedValue([makeItem({})]);
    inspectMock.mockResolvedValue({
      isNote: true,
      version: 2,
      hash: 'hash-2',
      content: '已有内容',
    });
  });

  it('append 命中 note 项时记录版本/哈希并可直写', async () => {
    const result = await prepareWritebackCandidates({
      extracted: [makeCandidate({ action: 'append', markdown: '追加内容' })],
      bases: [baseInternal],
    });
    expect(result.skipped).toEqual([]);
    expect(result.prepared).toHaveLength(1);
    expect(result.prepared[0]).toMatchObject({
      baseVersion: 2,
      baseHash: 'hash-2',
      conflictReason: '',
    });
  });

  it('create 遇到同标题 note 项转 conflict 并指向已有项', async () => {
    getItemsMock.mockResolvedValue([makeItem({ id: 'existing-1', name: 'Docker 部署端口' })]);
    const result = await prepareWritebackCandidates({
      extracted: [makeCandidate({ action: 'create', title: 'Docker 部署端口', targetItemId: null })],
      bases: [baseInternal],
    });
    expect(result.prepared[0]?.candidate.action).toBe('conflict');
    expect(result.prepared[0]?.candidate.targetItemId).toBe('existing-1');
    expect(result.prepared[0]?.conflictReason).toContain('同标题');
    expect(result.prepared[0]?.baseVersion).toBe(2);
  });

  it('append 内容已存在时跳过（重复）', async () => {
    inspectMock.mockResolvedValue({
      isNote: true, version: 1, hash: 'h', content: '已有内容 新内容',
    });
    const result = await prepareWritebackCandidates({
      extracted: [makeCandidate({ action: 'append', markdown: '新内容' })],
      bases: [baseInternal],
    });
    expect(result.prepared).toEqual([]);
    expect(result.skipped[0]?.reason).toContain('重复');
  });

  it('目标非 note 项或正文不可读转 conflict；目标缺失跳过', async () => {
    getItemsMock.mockResolvedValue([makeItem({ id: 'item-1', source: 'file', type: 'file' })]);
    inspectMock.mockResolvedValue({ isNote: false, version: null, hash: null, content: null });
    const nonNote = await prepareWritebackCandidates({
      extracted: [makeCandidate({ action: 'revise', oldText: '旧', markdown: '新' })],
      bases: [baseInternal],
    });
    expect(nonNote.prepared[0]?.candidate.action).toBe('conflict');
    expect(nonNote.prepared[0]?.conflictReason).toContain('不是 AI 沉淀的 note');

    getItemsMock.mockResolvedValue([]);
    const missing = await prepareWritebackCandidates({
      extracted: [makeCandidate({ action: 'append', targetItemId: 'missing' })],
      bases: [baseInternal],
    });
    expect(missing.prepared).toEqual([]);
    expect(missing.skipped[0]?.reason).toContain('目标知识项不存在');
  });

  it('revise 锚点未找到/多次出现转 conflict', async () => {
    inspectMock.mockResolvedValue({
      isNote: true, version: 1, hash: 'h', content: '旧端口 3000 和 3000',
    });
    const result = await prepareWritebackCandidates({
      extracted: [makeCandidate({ action: 'revise', oldText: '3000', markdown: '3080' })],
      bases: [baseInternal],
    });
    expect(result.prepared[0]?.candidate.action).toBe('conflict');
    expect(result.prepared[0]?.conflictReason).toContain('锚点失效');
  });

  it('同任务内相同候选去重保留更高置信度', async () => {
    const result = await prepareWritebackCandidates({
      extracted: [
        makeCandidate({ action: 'append', markdown: '新内容', confidence: 0.6 }),
        makeCandidate({ action: 'append', markdown: '新内容', confidence: 0.95 }),
      ],
      bases: [baseInternal],
    });
    expect(result.prepared).toHaveLength(1);
    expect(result.prepared[0]?.candidate.confidence).toBe(0.95);
  });
});
