/**
 * knowledgeRecallCore 单测：设置归一、查询门槛、库匹配打分、分数归一与命中筛选。
 */
import {
  KNOWLEDGE_RECALL_DEFAULTS,
  resolveKnowledgeRecallSettings,
  shouldAutoRecall,
} from '../knowledgeRecallSettingsCore';
import {
  normalizeRecallScores,
  scoreMountedBases,
  selectAutoRecallHits,
} from '../knowledgeRecallCore';
import type { AutoRecallCandidate } from '../knowledgeRecallSettingsCore';

// info 构造候选
function makeCandidate(overrides: Partial<AutoRecallCandidate>): AutoRecallCandidate {
  return {
    baseId: 1,
    itemId: 'item-1',
    chunkId: 'chunk-1',
    score: 0.5,
    scoreKind: 'relevance',
    ...overrides,
  };
}

describe('resolveKnowledgeRecallSettings', () => {
  it('缺省返回默认值', () => {
    expect(resolveKnowledgeRecallSettings()).toEqual(KNOWLEDGE_RECALL_DEFAULTS);
    expect(resolveKnowledgeRecallSettings({})).toEqual(KNOWLEDGE_RECALL_DEFAULTS);
  });

  it('读取平铺点分键并钳制边界与取整', () => {
    const settings = resolveKnowledgeRecallSettings({
      'knowledge.autoRecallLimit': 99,
      'knowledge.autoRecallMinScore': -0.5,
      'knowledge.recallMaxChars': 100,
    });
    expect(settings).toEqual({ autoRecallLimit: 10, autoRecallMinScore: 0, recallMaxChars: 500 });
    const lower = resolveKnowledgeRecallSettings({
      'knowledge.autoRecallLimit': -2.7,
      'knowledge.autoRecallMinScore': 1.5,
      'knowledge.recallMaxChars': 999999,
    });
    expect(lower).toEqual({ autoRecallLimit: 0, autoRecallMinScore: 1, recallMaxChars: 20000 });
    const fractional = resolveKnowledgeRecallSettings({
      'knowledge.autoRecallLimit': 3.9,
      'knowledge.autoRecallMinScore': 0.45,
      'knowledge.recallMaxChars': 5000.8,
    });
    expect(fractional).toEqual({ autoRecallLimit: 3, autoRecallMinScore: 0.45, recallMaxChars: 5000 });
  });

  it('非法类型回退默认值', () => {
    expect(
      resolveKnowledgeRecallSettings({
        'knowledge.autoRecallLimit': '8',
        'knowledge.autoRecallMinScore': Number.NaN,
        'knowledge.recallMaxChars': null,
      }),
    ).toEqual(KNOWLEDGE_RECALL_DEFAULTS);
  });
});

describe('shouldAutoRecall', () => {
  it('问候、空白、单字符跳过', () => {
    for (const value of ['你好', '您好！', 'hello', 'Hi', '谢谢', '好的', 'ok', '在吗？', '  ', 'a', '嗯']) {
      expect(shouldAutoRecall(value)).toBe(false);
    }
  });

  it('正常信息需求触发', () => {
    for (const value of ['部署流程是什么', 'Docker 端口', '如何上线', 'hello world']) {
      expect(shouldAutoRecall(value)).toBe(true);
    }
  });
});

describe('scoreMountedBases', () => {
  const mounts = [
    { knowledgeBaseId: 1, name: '部署规范', description: '生产环境 Docker 部署端口与发布流程' },
    { knowledgeBaseId: 2, name: '前端指南', description: 'React 组件与样式约定' },
    { knowledgeBaseId: 3, name: '通用库', description: '' },
    { knowledgeBaseId: 4, name: '部署问答', description: '常见部署问题' },
  ];

  it('按名称/描述命中并稳定排序', () => {
    const matches = scoreMountedBases('Docker 部署端口', mounts, 5);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]?.mount.knowledgeBaseId).toBe(1);
    expect(matches[0]?.matchedBy).toEqual(expect.arrayContaining(['description']));
  });

  it('空描述库按通用低分兜底且排在相关命中之后', () => {
    const matches = scoreMountedBases('部署', mounts, 10);
    expect(matches.map((m) => m.mount.knowledgeBaseId)).toEqual([1, 4, 3]);
    expect(matches.find((m) => m.mount.knowledgeBaseId === 3)).toMatchObject({
      score: 0.15,
      matchedBy: ['general-purpose'],
    });
    const all = scoreMountedBases('完全无关查询', mounts, 10);
    expect(all.map((m) => m.mount.knowledgeBaseId)).toEqual([3]);
  });

  it('限制返回条数', () => {
    const matches = scoreMountedBases('部署', mounts, 1);
    expect(matches).toHaveLength(1);
  });
});

describe('normalizeRecallScores 与 selectAutoRecallHits', () => {
  it('relevance 直接 clamp，ranking 按批内最大分归一', () => {
    const normalized = normalizeRecallScores([
      makeCandidate({ chunkId: 'a', score: 0.8, scoreKind: 'relevance' }),
      makeCandidate({ chunkId: 'b', score: 1.4, scoreKind: 'relevance' }),
      makeCandidate({ chunkId: 'c', score: 0.03, scoreKind: 'ranking' }),
      makeCandidate({ chunkId: 'd', score: 0.015, scoreKind: 'ranking' }),
    ]);
    expect(normalized.map((item) => item.normalizedScore)).toEqual([0.8, 1, 1, 0.5]);
  });

  it('阈值过滤、去重保留最高分、稳定排序与截断', () => {
    const hits = [
      makeCandidate({ baseId: 2, itemId: 'i2', chunkId: 'c1', score: 0.9 }),
      makeCandidate({ baseId: 1, itemId: 'i1', chunkId: 'c1', score: 0.9 }),
      makeCandidate({ baseId: 1, itemId: 'i1', chunkId: 'c1', score: 0.4 }),
      makeCandidate({ baseId: 1, itemId: 'i1', chunkId: 'c2', score: 0.1 }),
      makeCandidate({ baseId: 3, itemId: 'i3', chunkId: 'c1', score: Number.NaN }),
    ];
    const selected = selectAutoRecallHits(hits, 2, 0.2);
    expect(selected).toHaveLength(2);
    expect(selected.map((s) => [s.hit.baseId, s.hit.itemId, s.hit.chunkId, s.normalizedScore])).toEqual([
      [1, 'i1', 'c1', 0.9],
      [2, 'i2', 'c1', 0.9],
    ]);
    expect(selectAutoRecallHits(hits, 0, 0.2)).toEqual([]);
    expect(selectAutoRecallHits(hits, 5, 0.95)).toEqual([]);
  });
});
