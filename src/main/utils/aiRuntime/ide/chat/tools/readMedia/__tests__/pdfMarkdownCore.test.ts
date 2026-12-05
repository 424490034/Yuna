/**
 * pdfMarkdownCore 测试 — 段落、标题/列表、页分隔、空页、截断与失败回退。
 */
import {
  isPdfHeadingLine,
  isPdfPageNumberLine,
  parsePdfListLine,
  renderPdfMarkdown,
  renderPdfPageLinesToMarkdown,
  type PdfMarkdownInput,
} from '../pdfMarkdownCore';
import { normalizePdfPageLines, type PdfPageText, type PdfTextValue } from '../pdfTextCore';

/** 构造测试用 PDF 文本值 */
function createValue(pages: PdfPageText[], text?: string): PdfTextValue {
  return {
    pages,
    totalPages: pages.length,
    truncatedPages: false,
    text: text ?? pages.map((page) => page.text).join('\n'),
    truncatedChars: false,
  };
}

/** 渲染入口入参 */
function createInput(value: PdfTextValue, maxChars?: number): PdfMarkdownInput {
  return { sourceName: 'sample.pdf', value, maxChars };
}

describe('normalizePdfPageLines', () => {
  it('按纵坐标与换行标记拆分视觉行', () => {
    const lines = normalizePdfPageLines([
      { str: '第一章', transform: [1, 0, 0, 1, 0, 700] },
      { str: '概述', transform: [1, 0, 0, 1, 100, 700] },
      { str: '正文一', transform: [1, 0, 0, 1, 0, 680], hasEOL: true },
      { str: '正文二', transform: [1, 0, 0, 1, 0, 660] },
    ]);
    expect(lines).toEqual(['第一章 概述', '正文一', '正文二']);
  });

  it('缺少坐标信息时归并为单行', () => {
    expect(normalizePdfPageLines([{ str: '纯文本' }, { str: '内容' }])).toEqual([
      '纯文本 内容',
    ]);
  });
});

describe('行模式识别', () => {
  it('识别页码行', () => {
    expect(isPdfPageNumberLine('12')).toBe(true);
    expect(isPdfPageNumberLine('- 3 -')).toBe(true);
    expect(isPdfPageNumberLine('Page 8')).toBe(true);
    expect(isPdfPageNumberLine('第 9 页')).toBe(true);
    expect(isPdfPageNumberLine('10 / 20')).toBe(true);
    expect(isPdfPageNumberLine('正文 12')).toBe(false);
  });

  it('识别标题行', () => {
    expect(isPdfHeadingLine('# 已有标题')).toBe(true);
    expect(isPdfHeadingLine('第一章 概述')).toBe(true);
    expect(isPdfHeadingLine('1.2 设计目标')).toBe(true);
    expect(isPdfHeadingLine('INTRODUCTION')).toBe(true);
    expect(isPdfHeadingLine('这是一句普通正文。')).toBe(false);
  });

  it('解析列表行', () => {
    expect(parsePdfListLine('- 要点')).toEqual({ marker: '-', content: '要点' });
    expect(parsePdfListLine('2. 第二步')).toEqual({ marker: '2.', content: '第二步' });
    expect(parsePdfListLine('（3）子项')).toEqual({ marker: '-', content: '子项' });
    expect(parsePdfListLine('普通段落')).toBeNull();
  });
});

describe('renderPdfPageLinesToMarkdown', () => {
  it('简单段落原样输出，不附加标题前缀', () => {
    const markdown = renderPdfPageLinesToMarkdown(['这是一段普通正文，包含标点。']);
    expect(markdown).toBe('这是一段普通正文，包含标点。');
    expect(markdown).not.toContain('## ');
  });

  it('识别标题与列表', () => {
    const markdown = renderPdfPageLinesToMarkdown([
      '# 已有标题',
      '第一章 概述',
      '1. 第一步',
      '- 要点',
      '正文段落',
    ]);
    expect(markdown).toContain('# 已有标题');
    expect(markdown).toContain('## 第一章 概述');
    expect(markdown).toContain('1. 第一步');
    expect(markdown).toContain('- 要点');
    expect(markdown).toContain('正文段落');
  });

  it('剔除首末页的页码行而保留正文数字', () => {
    const markdown = renderPdfPageLinesToMarkdown(['42', '正文内容', '43']);
    expect(markdown).toBe('正文内容');
  });
});

describe('renderPdfMarkdown', () => {
  it('多页输出带页分隔的 Markdown', () => {
    const value = createValue([
      { pageNumber: 1, text: '第一页正文', lines: ['第一页正文'] },
      { pageNumber: 2, text: '第二页正文', lines: ['第二页正文'] },
    ]);
    const markdown = renderPdfMarkdown(createInput(value));
    expect(markdown).toContain('<!-- page 1 -->');
    expect(markdown).toContain('<!-- page 2 -->');
    expect(markdown).toContain('---');
    expect(markdown).toContain('第一页正文');
    expect(markdown).toContain('第二页正文');
  });

  it('空页保留页标记且不影响相邻页', () => {
    const value = createValue([
      { pageNumber: 1, text: '第一页正文', lines: ['第一页正文'] },
      { pageNumber: 2, text: '   ', lines: ['   '] },
    ]);
    const markdown = renderPdfMarkdown(createInput(value));
    expect(markdown).toContain('<!-- page 1 -->');
    expect(markdown).toContain('第一页正文');
    expect(markdown).toContain('<!-- page 2 -->');
    expect(markdown).toContain('---');
  });

  it('超长正文按字符预算截断并提示', () => {
    const value = createValue([
      { pageNumber: 1, text: '超长内容', lines: ['超长内容'.repeat(200)] },
    ]);
    const markdown = renderPdfMarkdown(createInput(value, 20));
    expect(markdown).toContain('[文本已截断');
  });

  it('结构化结果为空时回退到原始文本', () => {
    const value = createValue(
      [{ pageNumber: 1, text: '42', lines: ['42'] }],
      '保留下来的原始文本',
    );
    const markdown = renderPdfMarkdown(createInput(value));
    expect(markdown).toContain('保留下来的原始文本');
    expect(markdown).not.toContain('<!-- page');
  });
});
