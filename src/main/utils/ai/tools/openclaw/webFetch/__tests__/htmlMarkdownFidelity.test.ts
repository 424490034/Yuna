/**
 * 保真 Markdown 渲染集成：公式/表格/代码块与视觉副本去重
 * @jest-environment node
 */
import { htmlToMarkdownFidelity } from '../htmlMarkdownFidelity';

describe('htmlToMarkdownFidelity', () => {
  it('同时保留公式源码、管道表与代码语言', async () => {
    const html =
      '<html><head><title>Doc</title></head><body>' +
      '<h1>Title</h1>' +
      '<span class="katex"><span class="katex-mathml"><math><semantics>' +
      '<annotation encoding="application/x-tex">x^2</annotation></semantics></math></span>' +
      '<span class="katex-html">x2</span></span>' +
      '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>' +
      '<pre><code class="language-ts">const a = 1;</code></pre>' +
      '</body></html>';
    const { text, title } = await htmlToMarkdownFidelity(html);
    expect(title).toBe('Doc');
    expect(text).toContain('# Title');
    expect(text).toContain('$x^2$');
    expect(text).toContain('| A | B |');
    expect(text).toContain('```ts');
  });

  it('展示公式独立成段且去除视觉副本', async () => {
    const html =
      '<html><body><p>before</p>' +
      '<span class="katex-display"><span class="katex-mathml"><math><semantics>' +
      '<annotation encoding="application/x-tex">\\sum_i x_i</annotation></semantics></math></span>' +
      '<span class="katex-html">sum visual</span></span>' +
      '<p>after</p></body></html>';
    const { text } = await htmlToMarkdownFidelity(html);
    expect(text).toContain('$$\n\\sum_i x_i\n$$');
    expect(text).not.toContain('sum visual');
  });
});
