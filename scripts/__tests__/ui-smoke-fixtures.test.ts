// UI 冒烟夹具单测：大文本内容满足体量、标题唯一与可渲染要求
import { buildLargePreviewMarkdown } from '../ui-smoke/fixtures';

describe('ui-smoke-fixtures', () => {
  it('生成的大文本内容具有足够体量', () => {
    const markdown = buildLargePreviewMarkdown();
    expect(markdown.length).toBeGreaterThan(50_000);
    expect(markdown.split('\n').length).toBeGreaterThan(1_000);
  });

  it('标题唯一且首行声明文档标题', () => {
    const markdown = buildLargePreviewMarkdown(50);
    const headings = markdown
      .split('\n')
      .filter((line) => line.startsWith('#'))
      .map((line) => line.trim());
    expect(headings[0]).toBe('# 大文本预览夹具');
    expect(new Set(headings).size).toBe(headings.length);
  });

  it('允许通过参数裁剪区段数量', () => {
    const markdown = buildLargePreviewMarkdown(3);
    expect(markdown).toContain('## 区段 3');
    expect(markdown).not.toContain('## 区段 4');
  });
});
