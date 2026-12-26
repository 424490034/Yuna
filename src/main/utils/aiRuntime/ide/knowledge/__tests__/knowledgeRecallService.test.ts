/**
 * knowledgeRecallService 单测：挂载库地图注入范围、自动召回编排与 fail-open（mock 存储/检索/设置）。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
  },
}));
jest.mock('../../../../ai/tools/repository/KnowledgeSearchService', () => ({
  KnowledgeSearchService: { search: jest.fn() },
}));
jest.mock('../../../../ai/tools/repository/EmbeddingService', () => ({
  EmbeddingService: { generateEmbedding: jest.fn() },
}));
jest.mock('../knowledgeMountService', () => ({
  resolveEffectiveMounts: jest.fn(),
}));
jest.mock('../knowledgeSettingsReader', () => ({
  readKnowledgeRecallSettings: jest.fn(),
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../../ai/tools/repository/EmbeddingService';
import { resolveEffectiveMounts } from '../knowledgeMountService';
import { readKnowledgeRecallSettings } from '../knowledgeSettingsReader';
import {
  buildAutoRecallForTurn,
  buildKnowledgeMountCatalogForTurn,
} from '../knowledgeRecallService';
import {
  KNOWLEDGE_RECALL_DEFAULTS,
  type KnowledgeRecallSettings,
} from '../knowledgeRecallSettingsCore';
import type { EffectiveKnowledgeMount } from '../knowledgeMountCore';

// info mock 引用
const resolveMock = resolveEffectiveMounts as jest.Mock;
const settingsMock = readKnowledgeRecallSettings as jest.Mock;
const searchMock = KnowledgeSearchService.search as jest.Mock;
const detailMock = AIKnowledgeStore.getKnowledgeDetail as jest.Mock;
const embeddingMock = EmbeddingService.generateEmbedding as jest.Mock;

// info 构造有效挂载
function makeMount(overrides: Partial<EffectiveKnowledgeMount>): EffectiveKnowledgeMount {
  return {
    knowledgeBaseId: 1,
    name: '部署规范',
    description: '部署相关',
    source: 'project',
    targetId: 'D:/proj',
    enabled: true,
    recallEnabled: true,
    writeMode: 'audit',
    extractionInstructions: '',
    ...overrides,
  };
}

// info 构造检索命中
function makeSearchItem(overrides: Record<string, unknown> = {}) {
  return {
    chunkId: 'chunk-1',
    content: '生产环境统一监听 3080 端口。',
    score: 0.9,
    scoreKind: 'relevance',
    rank: 1,
    itemName: 'docker.md',
    itemPath: 'ops/docker.md',
    knowledgeBaseName: '部署规范',
    baseId: 1,
    itemId: 'item-1',
    ...overrides,
  };
}

describe('buildKnowledgeMountCatalogForTurn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    settingsMock.mockReturnValue({ ...KNOWLEDGE_RECALL_DEFAULTS });
  });

  it('只注入持久可召回挂载，排除 recallEnabled=false 与显式临时库', async () => {
    resolveMock.mockResolvedValue([
      makeMount({ knowledgeBaseId: 1, name: '部署规范', recallEnabled: true }),
      makeMount({ knowledgeBaseId: 2, name: '不召回库', recallEnabled: false }),
      makeMount({ knowledgeBaseId: 3, name: '临时库', source: 'explicit' }),
    ]);
    const text = await buildKnowledgeMountCatalogForTurn({
      threadId: 't1',
      workspaceRoot: 'D:/proj',
    });
    expect(text).toContain('- 部署规范 [1] (recall): 部署相关');
    expect(text).not.toContain('不召回库');
    expect(text).not.toContain('临时库');
  });

  it('解析异常时 fail-open 返回空串', async () => {
    resolveMock.mockRejectedValue(new Error('db down'));
    expect(
      await buildKnowledgeMountCatalogForTurn({ threadId: 't1', workspaceRoot: 'D:/proj' }),
    ).toBe('');
  });
});

describe('buildAutoRecallForTurn', () => {
  const defaults: KnowledgeRecallSettings = {
    autoRecallLimit: 2,
    autoRecallMinScore: 0.2,
    recallMaxChars: 5000,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    settingsMock.mockReturnValue(defaults);
    detailMock.mockResolvedValue({
      id: 1,
      name: '部署规范',
      status: 'completed',
      searchMode: 'hybrid',
      embeddingModelId: 'emb-1',
    });
    embeddingMock.mockResolvedValue([0.1, 0.2]);
    resolveMock.mockResolvedValue([makeMount({})]);
  });

  it('关闭开关（limit=0）、问候语、空输入均跳过且不解析挂载', async () => {
    settingsMock.mockReturnValue({ ...defaults, autoRecallLimit: 0 });
    expect(
      await buildAutoRecallForTurn({ threadId: 't1', rawUserText: '部署端口是什么' }),
    ).toBe('');
    expect(resolveMock).not.toHaveBeenCalled();

    settingsMock.mockReturnValue(defaults);
    for (const rawUserText of ['你好', 'hi', '  ', '嗯']) {
      expect(await buildAutoRecallForTurn({ threadId: 't1', rawUserText })).toBe('');
    }
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it('无召回挂载返回空串', async () => {
    resolveMock.mockResolvedValue([makeMount({ recallEnabled: false })]);
    expect(
      await buildAutoRecallForTurn({ threadId: 't1', rawUserText: '部署端口是什么' }),
    ).toBe('');
    expect(searchMock).not.toHaveBeenCalled();
  });

  it('按挂载库检索、阈值过滤、截断条数并生成带句柄的摘要', async () => {
    searchMock.mockResolvedValue([
      makeSearchItem({ chunkId: 'c1', itemId: 'i1', score: 0.9 }),
      makeSearchItem({ chunkId: 'c2', itemId: 'i2', score: 0.6 }),
      makeSearchItem({ chunkId: 'c3', itemId: 'i3', score: 0.1 }),
    ]);
    const text = await buildAutoRecallForTurn({
      threadId: 't1',
      workspaceRoot: 'D:/proj',
      rawUserText: 'Docker 生产部署端口',
    });
    expect(searchMock).toHaveBeenCalledWith(
      expect.objectContaining({ knowledgeBaseId: 1, topK: 6, queryVector: [0.1, 0.2] }),
    );
    expect(text).toContain('Automatically retrieved knowledge for the current user request');
    expect(text).toContain('itemId=i1');
    expect(text).toContain('itemId=i2');
    expect(text).not.toContain('itemId=i3');
    expect(text).toContain('handle=k1.');
    expect(text.length).toBeLessThanOrEqual(5000);
  });

  it('单库检索异常隔离，其它库正常返回', async () => {
    resolveMock.mockResolvedValue([
      makeMount({ knowledgeBaseId: 1, name: '库1' }),
      makeMount({ knowledgeBaseId: 2, name: '库2' }),
    ]);
    detailMock.mockImplementation(async (id: number) => ({
      id,
      name: `库${id}`,
      status: 'completed',
      searchMode: 'keyword',
    }));
    searchMock.mockImplementation(async (params: { knowledgeBaseId: number }) => {
      if (params.knowledgeBaseId === 1) {
        throw new Error('index broken');
      }
      return [makeSearchItem({ baseId: 2, chunkId: 'c2', itemId: 'i2', score: 0.7, scoreKind: 'ranking' })];
    });
    const text = await buildAutoRecallForTurn({ threadId: 't1', rawUserText: '部署端口' });
    expect(text).toContain('库2');
    expect(text).toContain('itemId=i2');
  });

  it('整体异常 fail-open 返回空串', async () => {
    resolveMock.mockRejectedValue(new Error('mount fail'));
    expect(await buildAutoRecallForTurn({ threadId: 't1', rawUserText: '部署端口' })).toBe('');
  });

  it('排序类命中缺少标题关键词但含 P0 强锚点时放行自动召回', async () => {
    searchMock.mockResolvedValue([
      makeSearchItem({
        score: 1,
        scoreKind: 'ranking',
        content: '发现 P0 后必须在 5 分钟内通知 SRE 值班，并在 15 分钟内拉起应急会议桥。',
        itemName: 'oncall-handbook',
        itemPath: 'oncall-handbook.md',
      }),
    ]);
    const text = await buildAutoRecallForTurn({
      threadId: 't1',
      rawUserText: '对了，线上要是突然出了 P0 故障，该先联系谁？升级流程有什么硬性时限？',
    });
    expect(text).toContain('P0');
    expect(text).toContain('oncall-handbook');
  });

  it('排序类无关片段被词面覆盖闸门过滤，不注入自动召回块', async () => {
    searchMock.mockResolvedValue([
      makeSearchItem({
        score: 1,
        scoreKind: 'ranking',
        content: '今天天气很好，适合去公园散步，和算术、幂等都没有关系。',
        itemName: 'weather.md',
        itemPath: 'life/weather.md',
      }),
    ]);
    const text = await buildAutoRecallForTurn({
      threadId: 't1',
      rawUserText: '帮我算个小事：17 × 23 等于多少？另外用一句话解释什么是幂等。',
    });
    expect(text).toBe('');
  });
});
