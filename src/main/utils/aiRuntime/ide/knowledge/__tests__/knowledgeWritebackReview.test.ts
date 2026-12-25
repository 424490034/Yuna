/**
 * knowledgeWritebackReview 单测：候选通过/编辑后通过/拒绝、冲突转追加、校验失败保持 pending。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: { getKnowledgeDetail: jest.fn(), getItemById: jest.fn() },
}));
jest.mock('../../../../nodeServer/store/ai/knowledgeWritebackCandidateStore', () => ({
  KnowledgeWritebackCandidateStore: {
    getWritebackCandidate: jest.fn(),
    updateWritebackCandidate: jest.fn(),
  },
}));
jest.mock('../knowledgeWritebackApply', () => ({
  createWritebackNoteItem: jest.fn(),
  inspectWritebackTarget: jest.fn(),
}));
jest.mock('../knowledgeWritebackApplyUpdate', () => ({ updateWritebackNoteItem: jest.fn() }));
jest.mock('../knowledgeWritebackEvents', () => ({ emitKnowledgeWritebackEvent: jest.fn() }));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeWritebackCandidateStore } from '../../../../nodeServer/store/ai/knowledgeWritebackCandidateStore';
import { createWritebackNoteItem, inspectWritebackTarget } from '../knowledgeWritebackApply';
import { updateWritebackNoteItem } from '../knowledgeWritebackApplyUpdate';
import { emitKnowledgeWritebackEvent } from '../knowledgeWritebackEvents';
import { reviewWritebackCandidate } from '../knowledgeWritebackReview';
import type { AIKnowledgeItem, AIKnowledgeWritebackCandidate } from '../../../../nodeServer/types/ai/knowledgeType';

const getCandidateMock = KnowledgeWritebackCandidateStore.getWritebackCandidate as jest.Mock;
const updateCandidateMock = KnowledgeWritebackCandidateStore.updateWritebackCandidate as jest.Mock;
const getBaseMock = AIKnowledgeStore.getKnowledgeDetail as jest.Mock;
const getItemMock = AIKnowledgeStore.getItemById as jest.Mock;
const createMock = createWritebackNoteItem as jest.Mock;
const inspectMock = inspectWritebackTarget as jest.Mock;
const updateMock = updateWritebackNoteItem as jest.Mock;
const emitMock = emitKnowledgeWritebackEvent as jest.Mock;

// info 候选夹具
function makeCandidate(overrides: Partial<AIKnowledgeWritebackCandidate> = {}): AIKnowledgeWritebackCandidate {
  return {
    id: 'cand-1', jobId: 'job-1', baseId: 1, targetItemId: null, action: 'create',
    title: 'Docker 部署端口', markdown: '生产统一 3080 端口。', oldText: null,
    reason: '用户确认', confidence: 0.9, status: 'pending', reviewNote: '',
    baseVersion: null, baseHash: null, sourceThreadId: 'thread-1',
    sourceAssistantMessageId: 'assistant-1', appliedItemId: null, dedupeKey: 'key-1',
    createdAt: 1, reviewedAt: 0, ...overrides,
  };
}

// info 目标知识项
const noteItem = {
  id: 'item-1', baseId: 1, type: 'note', source: 'note', path: 'note_1.md',
} as AIKnowledgeItem;

describe('reviewWritebackCandidate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    updateCandidateMock.mockResolvedValue(undefined);
    getBaseMock.mockResolvedValue({ id: 1, name: '项目规范' });
    getItemMock.mockResolvedValue(noteItem);
    createMock.mockResolvedValue({ ok: true, appliedItemId: 'new-1', version: 1 });
    inspectMock.mockResolvedValue({ isNote: true, version: 1, hash: 'h', content: '已有正文' });
    updateMock.mockResolvedValue({ ok: true, appliedItemId: 'item-1', version: 2 });
  });

  it('参数与候选状态校验', async () => {
    await expect(reviewWritebackCandidate({ id: '', decision: 'approve' })).rejects.toThrow(/候选 ID/);
    await expect(reviewWritebackCandidate({ id: 'c1', decision: 'maybe' as never })).rejects.toThrow(/approve 或 reject/);
    getCandidateMock.mockResolvedValue(undefined);
    await expect(reviewWritebackCandidate({ id: 'c1', decision: 'reject' })).rejects.toThrow(/回写候选不存在/);
    getCandidateMock.mockResolvedValue(makeCandidate({ status: 'approved' }));
    await expect(reviewWritebackCandidate({ id: 'cand-1', decision: 'reject' })).rejects.toThrow(/不能重复审核/);
  });

  it('拒绝只更新状态并推送事件', async () => {
    getCandidateMock.mockResolvedValue(makeCandidate());
    const result = await reviewWritebackCandidate({ id: 'cand-1', decision: 'reject' });
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-1', expect.objectContaining({ status: 'rejected' }));
    expect(result.status).toBe('rejected');
    expect(emitMock).toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('通过 create 写入并记录 appliedItemId；编辑后通过传入编辑内容', async () => {
    getCandidateMock.mockResolvedValue(makeCandidate());
    const result = await reviewWritebackCandidate({ id: 'cand-1', decision: 'approve' });
    expect(createMock).toHaveBeenCalledWith(expect.objectContaining({
      baseId: 1, title: 'Docker 部署端口', markdown: '生产统一 3080 端口。',
    }));
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-1', expect.objectContaining({
      status: 'approved', appliedItemId: 'new-1', reviewNote: '',
    }));
    expect(result.appliedItemId).toBe('new-1');

    getCandidateMock.mockResolvedValue(makeCandidate());
    await reviewWritebackCandidate({
      id: 'cand-1', decision: 'approve',
      edited: { title: '新标题', markdown: '编辑后的正文' },
    });
    expect(createMock).toHaveBeenLastCalledWith(expect.objectContaining({
      title: '新标题', markdown: '编辑后的正文',
    }));
  });

  it('校验失败（空正文/敏感内容）写入审核说明并抛错，不落库', async () => {
    getCandidateMock.mockResolvedValue(makeCandidate());
    await expect(reviewWritebackCandidate({
      id: 'cand-1', decision: 'approve', edited: { markdown: '  ' },
    })).rejects.toThrow(/markdown/);
    expect(createMock).not.toHaveBeenCalled();
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-1', { reviewNote: expect.stringContaining('markdown') });

    jest.clearAllMocks();
    getCandidateMock.mockResolvedValue(makeCandidate());
    await expect(reviewWritebackCandidate({
      id: 'cand-1', decision: 'approve', edited: { markdown: 'api_key = "abcdefghijklmnop"' },
    })).rejects.toThrow(/敏感内容/);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('append/revise 通过时按当前版本应用；冲突候选对 note 目标转追加、非 note 拒绝', async () => {
    getCandidateMock.mockResolvedValue(makeCandidate({ action: 'append', title: null, targetItemId: 'item-1' }));
    const appendResult = await reviewWritebackCandidate({ id: 'cand-1', decision: 'approve' });
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
      candidate: expect.objectContaining({ action: 'append', baseVersion: null, baseHash: null }),
      item: noteItem,
    }));
    expect(appendResult.appliedItemId).toBe('item-1');

    jest.clearAllMocks();
    updateCandidateMock.mockResolvedValue(undefined);
    getCandidateMock.mockResolvedValue(makeCandidate({
      action: 'conflict', title: null, targetItemId: 'item-1', markdown: '追加内容',
    }));
    await reviewWritebackCandidate({ id: 'cand-1', decision: 'approve' });
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
      candidate: expect.objectContaining({ action: 'append', oldText: null }),
    }));

    jest.clearAllMocks();
    updateCandidateMock.mockResolvedValue(undefined);
    getCandidateMock.mockResolvedValue(makeCandidate({ action: 'conflict', targetItemId: 'item-1' }));
    inspectMock.mockResolvedValue({ isNote: false, version: null, hash: null, content: null });
    await expect(reviewWritebackCandidate({ id: 'cand-1', decision: 'approve' }))
      .rejects.toThrow(/不是 AI 沉淀的 note/);
    expect(updateMock).not.toHaveBeenCalled();
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-1', { reviewNote: expect.stringContaining('note') });
  });

  it('应用返回冲突或错误时保持 pending 并写入 reviewNote', async () => {
    getCandidateMock.mockResolvedValue(makeCandidate({ action: 'revise', title: null, targetItemId: 'item-1', oldText: '旧', markdown: '新' }));
    updateMock.mockResolvedValue({ ok: false, conflict: true, reason: '修订锚点已失效' });
    await expect(reviewWritebackCandidate({ id: 'cand-1', decision: 'approve' }))
      .rejects.toThrow('修订锚点已失效');
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-1', { reviewNote: '修订锚点已失效' });
    expect(updateCandidateMock).not.toHaveBeenCalledWith('cand-1', expect.objectContaining({ status: 'approved' }));

    jest.clearAllMocks();
    updateCandidateMock.mockResolvedValue(undefined);
    getCandidateMock.mockResolvedValue(makeCandidate({ action: 'append', title: null, targetItemId: 'item-1' }));
    updateMock.mockResolvedValue({ ok: false, conflict: false, error: 'disk full' });
    await expect(reviewWritebackCandidate({ id: 'cand-1', decision: 'approve' }))
      .rejects.toThrow('应用失败: disk full');
    expect(updateCandidateMock).toHaveBeenCalledWith('cand-1', { reviewNote: '应用失败: disk full' });
  });
});
