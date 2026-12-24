/**
 * PDF 文本处理测试：页码范围、拼行、搜索、结果排版与附件截断。
 * @jest-environment node
 */
import {
  attachmentText,
  formatPageList,
  itemsToText,
  matchesOnPage,
  NO_TEXT_PAGE,
  parsePageRange,
  PdfProblem,
  renderPages,
  renderSearch,
} from '../pdfText';

describe('pdfText', () => {
  it('解析页码范围并格式化为短列表', () => {
    expect(parsePageRange('2-4,2', 5)).toEqual([2, 3, 4]);
    expect(parsePageRange('7-', 8)).toEqual([7, 8]);
    expect(parsePageRange(null, 3)).toEqual([1, 2, 3]);
    expect(() => parsePageRange('0', 3)).toThrow(PdfProblem);
    expect(() => parsePageRange('4-2', 5)).toThrow(/backwards/);
    expect(() => parsePageRange('9', 5)).toThrow(/does not exist/);
    expect(formatPageList([1, 2, 3, 7])).toBe('1-3,7');
  });

  it('按基线与间隙拼行', () => {
    const items = [
      { str: 'Hello', transform: [1, 0, 0, 1, 10, 100], width: 30, height: 10 },
      { str: 'world', transform: [1, 0, 0, 1, 60, 100], width: 30, height: 10 },
      { str: 'Next line', transform: [1, 0, 0, 1, 10, 90], width: 40, height: 10, hasEOL: true },
    ];
    expect(itemsToText(items)).toBe('Hello world\nNext line');
  });

  it('页内搜索与结果排版', () => {
    const hits = matchesOnPage(3, 'The cat sat. Cat again!', 'cat');
    expect(hits).toMatchObject({ page: 3, count: 2 });
    expect(matchesOnPage(1, 'abc', 'zzz')).toBeNull();
    const rendered = renderSearch(
      { name: 'a.pdf', pageCount: 5 },
      'cat',
      'all pages',
      [hits as never],
      5,
    );
    expect(rendered).toContain('2 matches');
    expect(rendered).toContain('Page 3');
  });

  it('按预算排版页并给出续读参数', () => {
    const pages = [
      { page: 1, text: 'x'.repeat(120) },
      { page: 2, text: 'y'.repeat(120) },
    ];
    const out = renderPages({ name: 'a.pdf', pageCount: 2 }, [1, 2], pages, { budget: 160 });
    expect(out.text).toContain('Page 1');
    expect(out.next?.pages).toBe('2');
    const allBlank = renderPages(
      { name: 'a.pdf', pageCount: 2 },
      [1, 2],
      [
        { page: 1, text: '' },
        { page: 2, text: '' },
      ],
    );
    expect(allBlank.text).toContain('scanned images');
    expect(allBlank.noText).toBe(true);
  });

  it('附件文本按字符上限截断', () => {
    const info = { name: 'a.pdf', pageCount: 3 };
    const pages = [
      { page: 1, text: 'aa' },
      { page: 2, text: 'bb' },
      { page: 3, text: 'cc' },
    ];
    const out = attachmentText(info, pages, 45);
    expect(out.pagesIncluded).toBe(2);
    expect(out.cut).toBe(true);
    const empty = attachmentText(info, [{ page: 1, text: '' }], 1000);
    expect(empty.noText).toBe(true);
    expect(NO_TEXT_PAGE).toContain('no readable text');
  });
});
