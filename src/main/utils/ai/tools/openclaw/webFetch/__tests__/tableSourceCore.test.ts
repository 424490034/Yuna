/**
 * 表格语义还原：管道表、跨列保留与布局表摊平
 * @jest-environment node
 */
import { tableToMarkdown } from '../tableSourceCore';

// 解析表格元素
async function parseTable(html: string): Promise<Element> {
  const { parseHTML } = await import('linkedom');
  const { document } = parseHTML(html) as unknown as { document: Document };
  return document.querySelector('table') as Element;
}

describe('tableToMarkdown', () => {
  it('矩形带表头输出 GFM 管道表', async () => {
    const table = await parseTable(
      '<table><thead><tr><th>A</th><th>B</th></tr></thead>' +
        '<tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
    );
    expect(tableToMarkdown(table)).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
  });

  it('单元格竖线转义', async () => {
    const table = await parseTable(
      '<table><tr><th>A</th><th>B</th></tr><tr><td>a|b</td><td>c</td></tr></table>',
    );
    expect(tableToMarkdown(table)).toContain('a\\|b');
  });

  it('跨列表格保留原始结构', async () => {
    const table = await parseTable(
      '<table><tr><th colspan="2">X</th></tr><tr><td>1</td><td>2</td></tr></table>',
    );
    const markdown = tableToMarkdown(table);
    expect(markdown).toContain('<table>');
    expect(markdown).toContain('colspan="2"');
  });

  it('布局表返回 null 交由上层摊平', async () => {
    const table = await parseTable('<table><tr><td>only</td></tr></table>');
    expect(tableToMarkdown(table)).toBeNull();
  });
});
