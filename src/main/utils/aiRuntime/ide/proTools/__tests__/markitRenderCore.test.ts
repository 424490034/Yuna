/**
 * Markit 渲染核心测试：Markdown 变体、原始 HTML 安全、链接图片净化与大小上限。
 */

/** 将 marked 解析到真实发布文件（Jest 默认无法直接加载 ESM） */
jest.mock('marked', () => {
  const { loadMarkedModule } = jest.requireActual('./helpers/loadMarkedModule') as {
    loadMarkedModule: () => typeof import('marked');
  };
  return loadMarkedModule();
});

import { renderMarkitToHtml } from '../markitRenderCore';

describe('markitRenderCore Markdown 变体', () => {
  it('渲染标题、强调、列表与代码围栏', () => {
    const result = renderMarkitToHtml(
      [
        '# 标题',
        '',
        '正文 **加粗** 与 *斜体*。',
        '',
        '- 一',
        '- 二',
        '',
        '```ts',
        'const value = "<tag>";',
        '```',
      ].join('\n'),
    );
    expect(result.ok).toBe(true);
    expect(result.code).toBe('ok');
    expect(result.html).toContain('<h1>标题</h1>');
    expect(result.html).toContain('<strong>加粗</strong>');
    expect(result.html).toContain('<em>斜体</em>');
    expect(result.html).toContain('<li>一</li>');
    expect(result.html).toContain('<pre><code class="language-ts">');
    expect(result.html).toContain('&lt;tag&gt;');
  });

  it('渲染表格', () => {
    const result = renderMarkitToHtml(
      ['| 名称 | 数值 |', '| --- | --- |', '| 甲 | 1 |', '| 乙 | 2 |'].join('\n'),
    );
    expect(result.html).toContain('<table>');
    expect(result.html).toContain('<th>名称</th>');
    expect(result.html).toContain('<td>甲</td>');
    expect(result.html).toContain('<td>2</td>');
  });

  it('相同输入产生确定性输出并统一换行', () => {
    const first = renderMarkitToHtml('# 标题\r\n\r\n正文').html;
    const second = renderMarkitToHtml('# 标题\n\n正文').html;
    expect(first).toBe(second);
  });
});

describe('markitRenderCore 安全处理', () => {
  it('转义块级与行内原始 HTML', () => {
    const result = renderMarkitToHtml(
      ['<script>alert(1)</script>', '', '<img src=x onerror=alert(1)>'].join('\n'),
    );
    expect(result.html).not.toMatch(/<script/i);
    expect(result.html).not.toMatch(/<img[^>]*onerror/i);
    expect(result.html).toContain('&lt;script&gt;');
  });

  it('剥离原始 HTML 时保留纯文本', () => {
    const result = renderMarkitToHtml('<div>保留文字</div>', { rawHtmlMode: 'strip' });
    expect(result.html).not.toContain('<div>');
    expect(result.html).toContain('保留文字');
  });

  it('只保留安全链接协议并保留链接文本', () => {
    const result = renderMarkitToHtml(
      ['[安全](https://example.com/a?b=1)', '[危险](javascript:alert(1))', '[数据](data:text/html,hi)'].join(
        ' ',
      ),
    );
    expect(result.html).toContain('href="https://example.com/a?b=1"');
    expect(result.html).not.toContain('javascript:');
    expect(result.html).not.toContain('data:text/html');
    expect(result.html).toContain('危险');
    expect(result.html).toContain('数据');
  });

  it('拒绝危险图片地址并保留安全图片', () => {
    const result = renderMarkitToHtml(
      '![图](https://example.com/p.png "标题") ![坏](javascript:alert(1))',
    );
    expect(result.html).toContain('<img src="https://example.com/p.png" alt="图"');
    expect(result.html).toContain('title="标题"');
    expect(result.html).not.toMatch(/<img[^>]*javascript:/i);
  });
});

describe('markitRenderCore 大小上限', () => {
  it('输入超过上限时返回结构化错误', () => {
    const result = renderMarkitToHtml('# 长文本', { maxInputBytes: 4 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('input_too_large');
    expect(result.html).toBe('');
    expect(result.truncated).toBe(false);
  });

  it('输出超过上限时截断并标记', () => {
    const result = renderMarkitToHtml(`# 标题\n\n${'内容'.repeat(400)}`, { maxOutputBytes: 64 });
    expect(result.ok).toBe(true);
    expect(result.code).toBe('output_truncated');
    expect(result.truncated).toBe(true);
    expect(Buffer.byteLength(result.html, 'utf8')).toBeLessThanOrEqual(64);
  });

  it('默认上限足够渲染常规文档', () => {
    const result = renderMarkitToHtml('# 标题\n\n正文');
    expect(result.ok).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.outputBytes).toBeGreaterThan(0);
  });
});
