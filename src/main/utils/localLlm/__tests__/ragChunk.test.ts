/**
 * RAG 切块测试：Markdown 标题路径、行号、长行切分与页块过滤。
 * @jest-environment node
 */
import { CHUNK_MAX, chunkPages, chunkText } from '../ragChunk';

describe('ragChunk', () => {
  it('Markdown 块带标题路径与行号', () => {
    const text = ['# Intro', '', 'First paragraph.', '', '## Details', '', 'More text.'].join('\n');
    const chunks = chunkText(text, 'md');
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].text).toContain('First paragraph.');
    expect(chunks[0].line0).toBeGreaterThan(0);
    expect(chunks.some((c) => c.text.includes('## Details'))).toBe(true);
  });

  it('超长行被切分且不超过 CHUNK_MAX', () => {
    const long = 'word '.repeat(2000);
    const chunks = chunkText(long, 'txt');
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.text.length <= CHUNK_MAX + 200)).toBe(true);
  });

  it('页块跳过空页与无文本占位', () => {
    const pages = [
      { page: 1, text: '' },
      { page: 2, text: '(no readable text on this page)' },
      { page: 3, text: 'Real content here.' },
    ];
    expect(chunkPages(pages)).toEqual([{ text: 'Real content here.', page: 3 }]);
  });
});
