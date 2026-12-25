/**
 * knowledgeMountService 单测：挂载保存/编辑/删除校验与有效挂载解析（mock 存储）。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeList: jest.fn(),
    getKnowledgeDetail: jest.fn(),
  },
}));
jest.mock('../../../../nodeServer/store/ai/knowledgeMountStore', () => ({
  KnowledgeMountStore: {
    getId: jest.fn(() => 'mount-new'),
    listKnowledgeMounts: jest.fn(),
    createKnowledgeMount: jest.fn(),
    updateKnowledgeMount: jest.fn(),
    deleteKnowledgeMount: jest.fn(),
  },
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeMountStore } from '../../../../nodeServer/store/ai/knowledgeMountStore';
import {
  deleteKnowledgeMount,
  listKnowledgeMounts,
  resolveEffectiveMounts,
  saveKnowledgeMount,
} from '../knowledgeMountService';
import type { AIKnowledgeMount } from '../../../../nodeServer/types/ai/knowledgeType';

const listMock = KnowledgeMountStore.listKnowledgeMounts as jest.Mock;
const createMock = KnowledgeMountStore.createKnowledgeMount as jest.Mock;
const updateMock = KnowledgeMountStore.updateKnowledgeMount as jest.Mock;
const deleteMock = KnowledgeMountStore.deleteKnowledgeMount as jest.Mock;
const getDetailMock = AIKnowledgeStore.getKnowledgeDetail as jest.Mock;
const getListMock = AIKnowledgeStore.getKnowledgeList as jest.Mock;

// info 构造挂载记录
function makeMount(overrides: Partial<AIKnowledgeMount> = {}): AIKnowledgeMount {
  return {
    id: 'm1',
    targetKind: 'project',
    targetId: 'D:/proj',
    knowledgeBaseId: 1,
    enabled: true,
    recallEnabled: true,
    writeMode: 'audit',
    extractionInstructions: '',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('knowledgeMountService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getDetailMock.mockResolvedValue({ id: 1, name: '库1', status: 'completed' });
    listMock.mockResolvedValue([]);
    createMock.mockResolvedValue(undefined);
    updateMock.mockResolvedValue(undefined);
    deleteMock.mockResolvedValue(undefined);
  });

  it('列出挂载', async () => {
    listMock.mockResolvedValue([makeMount()]);
    expect(await listKnowledgeMounts()).toHaveLength(1);
  });

  it('新增挂载校验知识库存在并落库', async () => {
    const saved = await saveKnowledgeMount({
      targetKind: 'project',
      targetId: 'D:/proj',
      knowledgeBaseId: 1,
      enabled: true,
      recallEnabled: true,
      writeMode: 'audit',
    });
    expect(saved.id).toBe('mount-new');
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'mount-new',
        targetKind: 'project',
        knowledgeBaseId: 1,
        enabled: true,
        recallEnabled: true,
        writeMode: 'audit',
      }),
    );
  });

  it('知识库不存在报错', async () => {
    getDetailMock.mockResolvedValue(undefined);
    await expect(
      saveKnowledgeMount({
        targetKind: 'session',
        targetId: 't1',
        knowledgeBaseId: 9,
        enabled: true,
        recallEnabled: true,
        writeMode: 'none',
      }),
    ).rejects.toThrow(/知识库不存在/);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('同目标同库重复挂载报错', async () => {
    listMock.mockResolvedValue([makeMount({ id: 'other' })]);
    await expect(
      saveKnowledgeMount({
        targetKind: 'project',
        targetId: 'D:/proj/',
        knowledgeBaseId: 1,
        enabled: true,
        recallEnabled: true,
        writeMode: 'audit',
      }),
    ).rejects.toThrow(/已存在相同知识库的挂载/);
  });

  it('编辑已有挂载并保留 createdAt', async () => {
    listMock.mockResolvedValue([makeMount({ id: 'm1', createdAt: 100 })]);
    const saved = await saveKnowledgeMount({
      id: 'm1',
      targetKind: 'project',
      targetId: 'D:/proj',
      knowledgeBaseId: 1,
      enabled: false,
      recallEnabled: false,
      writeMode: 'direct',
      extractionInstructions: '  规则  ',
    });
    expect(saved.createdAt).toBe(100);
    expect(saved.enabled).toBe(false);
    expect(saved.writeMode).toBe('direct');
    expect(updateMock).toHaveBeenCalledWith('m1', expect.objectContaining({
      enabled: false,
      recallEnabled: false,
      writeMode: 'direct',
      extractionInstructions: '规则',
    }));
  });

  it('编辑不存在的挂载报错', async () => {
    await expect(
      saveKnowledgeMount({
        id: 'missing',
        targetKind: 'session',
        targetId: 't1',
        knowledgeBaseId: 1,
        enabled: true,
        recallEnabled: true,
        writeMode: 'none',
      }),
    ).rejects.toThrow(/挂载不存在/);
  });

  it('删除挂载校验 ID 非空', async () => {
    await expect(deleteKnowledgeMount('  ')).rejects.toThrow(/挂载 ID/);
    await deleteKnowledgeMount('m1');
    expect(deleteMock).toHaveBeenCalledWith('m1');
  });

  it('解析有效挂载读取知识库与挂载列表', async () => {
    getListMock.mockResolvedValue({
      list: [
        { id: 1, name: '库1', description: '描述', status: 'completed' },
        { id: 2, name: '库2', description: '', status: 'completed' },
      ],
      total: 2,
    });
    listMock.mockResolvedValue([
      makeMount({ targetId: 'D:/proj', knowledgeBaseId: 1 }),
      makeMount({ targetKind: 'session', targetId: 't1', knowledgeBaseId: 2 }),
    ]);
    const effective = await resolveEffectiveMounts({
      threadId: 't1',
      workspaceRoot: 'D:/proj',
      explicitBaseIds: [3],
    });
    expect(effective.map((m) => [m.knowledgeBaseId, m.source])).toEqual([
      [1, 'project'],
      [2, 'session'],
    ]);
  });
});
