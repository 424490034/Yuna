/**
 * 记忆巩固与召回单测（P-2）
 */
import {
  consolidateMemories,
  memorySimilarity,
  trustWeight,
  type MemoryCandidate,
} from '../memoryConsolidationCore';
import { recallScore, selectRecallItems } from '../recallGateCore';

/** 构造候选记忆 */
function makeCandidate(overrides: Partial<MemoryCandidate> & { id: string }): MemoryCandidate {
  return {
    text: '默认内容',
    source: 'user',
    createdAt: 1000,
    confidence: 0.9,
    ...overrides,
  };
}

describe('记忆巩固 · 相似度与可信度', () => {
  it('相似文本相似度高、无关文本为 0', () => {
    expect(memorySimilarity('使用 pnpm 安装依赖', '使用 pnpm 安装依赖包')).toBeGreaterThan(0.5);
    expect(memorySimilarity('abc', 'xyz')).toBe(0);
  });

  it('可信度随时间衰减且来源权重不同', () => {
    const user = makeCandidate({ id: 'u', source: 'user' });
    const session = makeCandidate({ id: 's', source: 'session' });
    expect(trustWeight(user, { now: 1000 })).toBeGreaterThan(trustWeight(session, { now: 1000 }));
    const later = trustWeight(user, { now: 1000 + 30 * 24 * 60 * 60 * 1000 });
    expect(later).toBeLessThan(trustWeight(user, { now: 1000 }));
  });
});

describe('记忆巩固 · 归并与去重', () => {
  it('相似条目归并为一条且保留标签并集', () => {
    const result = consolidateMemories(
      [
        makeCandidate({ id: 'a', text: '项目使用 pnpm 安装依赖', tags: ['tooling'] }),
        makeCandidate({ id: 'b', text: '项目使用 pnpm 安装依赖包', tags: ['build'] }),
      ],
      { now: 1000, mergeThreshold: 0.5 },
    );
    expect(result.kept).toHaveLength(1);
    expect(result.merged).toHaveLength(1);
    expect(result.kept[0].tags).toEqual(expect.arrayContaining(['tooling', 'build']));
  });

  it('完全重复时保留可信度高者并记录归并', () => {
    const result = consolidateMemories(
      [
        makeCandidate({ id: 'a', text: '同一段内容', confidence: 0.4 }),
        makeCandidate({ id: 'b', text: '同一段内容', confidence: 0.95 }),
      ],
      { now: 1000 },
    );
    expect(result.kept).toHaveLength(1);
    expect(result.kept[0].id).toBe('b');
    expect(result.kept[0].confidence).toBe(0.95);
    expect(result.merged).toHaveLength(1);
  });
});

describe('记忆巩固 · 可信度与配额', () => {
  it('低可信度与空文本被丢弃', () => {
    const result = consolidateMemories(
      [
        makeCandidate({ id: 'low', confidence: 0.01, createdAt: 0 }),
        makeCandidate({ id: 'empty', text: '   ' }),
        makeCandidate({ id: 'ok' }),
      ],
      { now: 1000 },
    );
    expect(result.kept.map((entry) => entry.id)).toEqual(['ok']);
    expect(result.dropped.filter((entry) => entry.reason === 'low-confidence')).toHaveLength(2);
  });

  it('超配额按可信度截断并记录原因', () => {
    const result = consolidateMemories(
      [
        makeCandidate({ id: 'a', text: '内容一', confidence: 0.9 }),
        makeCandidate({ id: 'b', text: '内容二', confidence: 0.5 }),
        makeCandidate({ id: 'c', text: '内容三', confidence: 0.7 }),
      ],
      { now: 1000, quota: 2 },
    );
    expect(result.kept).toHaveLength(2);
    expect(result.kept[0].id).toBe('a');
    expect(result.dropped.some((entry) => entry.reason === 'quota')).toBe(true);
  });
});

describe('记忆召回', () => {
  const items = [
    { id: 'a', text: '高相关高可信', relevance: 0.9, trust: 0.9, tokens: 100 },
    { id: 'b', text: '低可信', relevance: 0.9, trust: 0.05, tokens: 100 },
    { id: 'c', text: '中相关', relevance: 0.5, trust: 0.8, tokens: 100 },
    { id: 'd', text: '大块', relevance: 0.7, trust: 0.7, tokens: 5000 },
  ];

  it('综合分 = 相关度 × 可信度', () => {
    expect(recallScore(items[0])).toBeCloseTo(0.81);
  });

  it('低可信被过滤、按综合分排序', () => {
    const result = selectRecallItems(items, { maxItems: 3, maxTokens: 10_000 });
    expect(result.filteredByTrust).toEqual(['b']);
    expect(result.selected[0].id).toBe('a');
  });

  it('token 预算超限时截断', () => {
    const result = selectRecallItems(items, { maxItems: 10, maxTokens: 500 });
    expect(result.truncatedByBudget).toContain('d');
  });

  it('条数超限时截断', () => {
    const result = selectRecallItems(items, { maxItems: 1, maxTokens: 10_000 });
    expect(result.selected).toHaveLength(1);
    expect(result.truncatedByCount.length).toBeGreaterThan(0);
  });
});
