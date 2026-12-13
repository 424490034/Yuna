/**
 * 代码块还原：保留源码与语言，剔除行号等装饰
 * @jest-environment node
 */
import { codeBlockToMarkdown } from '../codeSourceCore';

// 解析代码块元素
async function parsePre(html: string): Promise<Element> {
  const { parseHTML } = await import('linkedom');
  const { document } = parseHTML(html) as unknown as { document: Document };
  return document.querySelector('pre') as Element;
}

describe('codeBlockToMarkdown', () => {
  it('保留语言标注并输出围栏块', async () => {
    const pre = await parsePre('<pre><code class="language-ts">const a = 1;</code></pre>');
    expect(codeBlockToMarkdown(pre)).toBe('```ts\nconst a = 1;\n```');
  });

  it('剔除行号装饰', async () => {
    const pre = await parsePre(
      '<pre><code><span class="lineno">1</span><span class="lineno">2</span>line</code></pre>',
    );
    expect(codeBlockToMarkdown(pre)).toBe('```\nline\n```');
  });

  it('空代码返回 null', async () => {
    const pre = await parsePre('<pre><code>   </code></pre>');
    expect(codeBlockToMarkdown(pre)).toBeNull();
  });
});
