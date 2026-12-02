import {
  chunkFileContent,
  cosineSimilarity,
  rankSemanticChunks,
} from '../semanticSearchCore';

describe('semanticSearchCore', () => {
  it('按 token 预算切片并记录起始行', () => {
    const content = Array.from(
      { length: 80 },
      (_, i) => `line ${i} ${'x'.repeat(20)}`,
    ).join('\n');
    const chunks = chunkFileContent('src/a.ts', content, 60, 10);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].path).toBe('src/a.ts');
    expect(chunks[0].startLine).toBe(1);
    expect(chunks[0].endLine).toBeGreaterThanOrEqual(1);
  });

  it('余弦相似度排序并过滤低分', () => {
    const ranked = rankSemanticChunks(
      [1, 0],
      [
        { path: 'a.ts', startLine: 1, endLine: 2, text: 'a', vector: [1, 0] },
        { path: 'b.ts', startLine: 3, endLine: 4, text: 'b', vector: [0, 1] },
      ],
      { limit: 8, minScore: 0.2 },
    );
    expect(ranked.map((item) => item.path)).toEqual(['a.ts']);
  });

  it('余弦相似度对零向量返回 0', () => {
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
  });
});
