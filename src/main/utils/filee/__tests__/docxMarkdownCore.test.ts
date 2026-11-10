/**
 * docxMarkdownCore 单测 — Markdown 结构解析
 */

import { parseMarkdownBlocks } from '../docxMarkdownCore';

describe('parseMarkdownBlocks', () => {
  it('解析标题与段落', () => {
    const blocks = parseMarkdownBlocks('# 一级标题\n\n第一段\n第二行\n\n## 二级标题\n正文');
    expect(blocks[0]).toEqual({ kind: 'heading', level: 1, text: '一级标题' });
    expect(blocks[1]).toEqual({ kind: 'paragraph', text: '第一段 第二行' });
    expect(blocks[2]).toEqual({ kind: 'heading', level: 2, text: '二级标题' });
    expect(blocks[3]).toEqual({ kind: 'paragraph', text: '正文' });
  });

  it('解析无序与有序列表', () => {
    const blocks = parseMarkdownBlocks('- 甲\n- 乙\n\n1. 一\n2. 二');
    expect(blocks).toEqual([
      { kind: 'bullet', text: '甲' },
      { kind: 'bullet', text: '乙' },
      { kind: 'numbered', text: '1. 一' },
      { kind: 'numbered', text: '2. 二' },
    ]);
  });

  it('解析表格', () => {
    const blocks = parseMarkdownBlocks('| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |');
    expect(blocks).toEqual([
      {
        kind: 'table',
        rows: [
          ['A', 'B'],
          ['1', '2'],
          ['3', '4'],
        ],
      },
    ]);
  });

  it('解析代码块', () => {
    const blocks = parseMarkdownBlocks('```ts\nconst a = 1;\n```');
    expect(blocks).toEqual([{ kind: 'code', text: 'const a = 1;' }]);
  });

  it('空文本返回空数组', () => {
    expect(parseMarkdownBlocks('')).toEqual([]);
    expect(parseMarkdownBlocks('   \n\n')).toEqual([]);
  });
});
