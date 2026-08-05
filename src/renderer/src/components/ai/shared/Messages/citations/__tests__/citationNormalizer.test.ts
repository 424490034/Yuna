// info citationNormalizer 测试 — 引用数据规范化
import { normalizeCitations, deduplicateCitations } from '../citationNormalizer';
import type { CitationPart } from '../../../types/parts';
import type { NormalizedCitation } from '../types';

// info 构造 CitationPart 辅助函数（新格式：载荷嵌套在 data 字段）
function makeCitationPart(overrides: Partial<CitationPart> = {}): CitationPart {
  return {
    id: `cite-${Math.random()}`,
    type: 'data-citation',
    timestamp: Date.now(),
    data: {
      title: 'Default Title',
      url: 'https://default.com',
      content: 'Default content snippet',
    },
    ...overrides,
  };
}

describe('normalizeCitations', () => {
  it('将 CitationPart 数组规范化为 NormalizedCitation 数组', () => {
    const parts = [
      makeCitationPart({ data: { title: 'Source A', url: 'https://a.com', content: 'Content A' } }),
      makeCitationPart({ data: { title: 'Source B', url: 'https://b.com', content: 'Content B' } }),
    ];

    const result = normalizeCitations(parts);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      title: 'Source A',
      url: 'https://a.com',
      content: 'Content A',
      sourceType: 'conversation',
    });
    expect(result[1]).toMatchObject({
      title: 'Source B',
      url: 'https://b.com',
      content: 'Content B',
      sourceType: 'conversation',
    });
  });

  it('为每个引用分配唯一索引', () => {
    const parts = [
      makeCitationPart({ data: { title: 'First' } }),
      makeCitationPart({ data: { title: 'Second' } }),
      makeCitationPart({ data: { title: 'Third' } }),
    ];

    const result = normalizeCitations(parts);

    expect(result[0].index).toBe(1);
    expect(result[1].index).toBe(2);
    expect(result[2].index).toBe(3);
  });

  it('过滤空引用（无 title/url/content）', () => {
    const parts = [
      makeCitationPart({ data: { title: 'Valid', url: 'https://valid.com', content: 'ok' } }),
      makeCitationPart({ data: { title: '', url: '', content: '' } }),
      makeCitationPart({ data: { title: 'Also Valid', url: 'https://also.com' } }),
    ];

    const result = normalizeCitations(parts);

    expect(result).toHaveLength(2);
    expect(result[0].title).toBe('Valid');
    expect(result[1].title).toBe('Also Valid');
  });

  it('当 URL 为空时使用 title 作为后备标识', () => {
    const parts = [
      makeCitationPart({ data: { title: 'No URL Source', url: undefined, content: 'some content' } }),
    ];

    const result = normalizeCitations(parts);

    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('No URL Source');
  });

  it('处理空数组', () => {
    const result = normalizeCitations([]);
    expect(result).toEqual([]);
  });

  it('标记 sourceType 为 conversation', () => {
    const parts = [makeCitationPart()];
    const result = normalizeCitations(parts);
    expect(result[0].sourceType).toBe('conversation');
  });
});

describe('deduplicateCitations', () => {
  it('按 URL 去重', () => {
    const citations: NormalizedCitation[] = [
      { index: 1, title: 'Source A', url: 'https://a.com', content: 'Content A', sourceType: 'conversation' },
      { index: 2, title: 'Source A Dupe', url: 'https://a.com', content: 'Content A', sourceType: 'conversation' },
      { index: 3, title: 'Source B', url: 'https://b.com', content: 'Content B', sourceType: 'conversation' },
    ];

    const result = deduplicateCitations(citations);

    expect(result).toHaveLength(2);
    expect(result[0].title).toBe('Source A');
    expect(result[1].title).toBe('Source B');
  });

  it('无 URL 时按 title 去重', () => {
    const citations: NormalizedCitation[] = [
      { index: 1, title: 'Same Title', url: undefined, content: 'First', sourceType: 'conversation' },
      { index: 2, title: 'Same Title', url: undefined, content: 'Second', sourceType: 'conversation' },
    ];

    const result = deduplicateCitations(citations);

    expect(result).toHaveLength(1);
    expect(result[0].content).toBe('First');
  });

  it('URL 和 title 都不同时保留全部', () => {
    const citations: NormalizedCitation[] = [
      { index: 1, title: 'A', url: 'https://a.com', content: '', sourceType: 'conversation' },
      { index: 2, title: 'B', url: 'https://b.com', content: '', sourceType: 'conversation' },
      { index: 3, title: 'C', url: 'https://c.com', content: '', sourceType: 'conversation' },
    ];

    const result = deduplicateCitations(citations);

    expect(result).toHaveLength(3);
  });

  it('处理空数组', () => {
    const result = deduplicateCitations([]);
    expect(result).toEqual([]);
  });

  it('去重后重新分配连续索引', () => {
    const citations: NormalizedCitation[] = [
      { index: 1, title: 'Keep', url: 'https://keep.com', content: '', sourceType: 'conversation' },
      { index: 2, title: 'Dupe', url: 'https://dupe.com', content: '', sourceType: 'conversation' },
      { index: 3, title: 'Dupe', url: 'https://dupe.com', content: '', sourceType: 'conversation' },
    ];

    const result = deduplicateCitations(citations);

    expect(result).toHaveLength(2);
    expect(result[0].index).toBe(1);
    expect(result[1].index).toBe(2);
  });
});