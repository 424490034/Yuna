/**
 * RAG 共享逻辑测试：扩展名判断、来源标签、预算与提示块、嵌入前缀。
 */
import {
  embedPrefixes,
  isRagFile,
  ragBlock,
  ragExtension,
  sourceLabel,
  withinBudget,
  type RagHit,
} from '../rag';

// 构造命中
function hit(text: string, file = 'a.md'): RagHit {
  return { folderId: 'f', folder: 'notes', file, lines: [1, 2], score: 0.9, text };
}

describe('rag shared', () => {
  it('扩展名与可索引文件判断', () => {
    expect(ragExtension('notes\\A.MD')).toBe('md');
    expect(isRagFile('notes/a.md')).toBe(true);
    expect(isRagFile('book.pdf')).toBe(true);
    expect(isRagFile('image.png')).toBe(false);
  });

  it('来源标签、预算与提示块', () => {
    expect(sourceLabel({ file: 'a.md', lines: [3, 3] })).toBe('a.md, line 3');
    expect(sourceLabel({ file: 'a.md', lines: [3, 8] })).toBe('a.md, lines 3-8');
    expect(sourceLabel({ file: 'b.pdf', page: 2 })).toBe('b.pdf, page 2');
    const hits = [hit('x'.repeat(100)), hit('y'.repeat(100))];
    expect(withinBudget(hits, 30)).toHaveLength(1);
    expect(withinBudget(hits, 10000)).toHaveLength(2);
    expect(ragBlock(hits)).toContain('<documents>');
    expect(ragBlock(hits)).toContain('[1] notes/a.md, lines 1-2');
  });

  it('嵌入模型前缀', () => {
    expect(embedPrefixes('nomic-embed-text').query).toBe('search_query: ');
    expect(embedPrefixes('bge-m3').query).toBe('');
    expect(embedPrefixes('bge-large-en').query).toContain('Represent this sentence');
    expect(embedPrefixes('e5-small').doc).toBe('passage: ');
    expect(embedPrefixes('plain-model')).toEqual({ doc: '', query: '' });
  });
});
