/**
 * docxWriteCore 单测 — 文档块生成 zip/docx 结构
 */

import { buildDocxBuffer } from '../docxWriteCore';

describe('buildDocxBuffer', () => {
  it('生成非空 docx（zip 头 PK）', async () => {
    const buffer = await buildDocxBuffer([
      { kind: 'heading', level: 1, text: '标题' },
      { kind: 'paragraph', text: '正文' },
      { kind: 'bullet', text: '列表项' },
      { kind: 'table', rows: [['A', 'B'], ['1', '2']] },
    ]);
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 2).toString('utf8')).toBe('PK');
  });

  it('空块序列仍可生成', async () => {
    const buffer = await buildDocxBuffer([]);
    expect(buffer.subarray(0, 2).toString('utf8')).toBe('PK');
  });
});
