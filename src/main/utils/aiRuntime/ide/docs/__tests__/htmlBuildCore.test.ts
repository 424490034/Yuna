/**
 * 会话 HTML 导出单测（转义、锚点、折叠、体积上限与资源内联）
 *
 * @jest-environment node
 */

import { buildSessionHtml, HTML_MAX_BYTES } from '../htmlBuildCore';
import {
  escapeHtmlAttribute,
  escapeHtmlText,
  escapeScriptContent,
  escapeStyleContent,
} from '../htmlEscapeCore';
import { toHtmlSessionMessages } from '../sessionDocExportCore';

/** 基础会话样例 */
const messages = [
  { role: 'user', content: '你好\n请总结', at: 1_700_000_000_000 },
  { role: 'assistant', content: '第一点\n第二点\n第三点' },
];

describe('htmlEscapeCore', () => {
  it('文本上下文转义 & < > " 与单引号', () => {
    expect(escapeHtmlText(`<script>alert("x&y")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&amp;y&quot;)&lt;/script&gt;',
    );
    expect(escapeHtmlText(`'quoted'`)).toBe('&#39;quoted&#39;');
  });

  it('属性上下文额外转义反引号', () => {
    expect(escapeHtmlAttribute('a`b"c\'d')).toBe('a&#96;b&quot;c&#39;d');
  });

  it('脚本内容阻断标签闭合与行分隔符', () => {
    expect(escapeScriptContent('</script>`\u2028')).toBe(
      '\\u003c/script\\u003e\\u0060\\u2028',
    );
  });

  it('样式内容阻断标签闭合', () => {
    expect(escapeStyleContent('</style>')).toBe('\\3c /style\\3e ');
  });
});

describe('buildSessionHtml', () => {
  it('保留标题与消息分段', () => {
    const html = buildSessionHtml(messages, '会话导出');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('会话导出');
    expect(html).toContain('助手');
    expect(html).toContain('第二点');
    expect(html).toContain('class="message role-user"');
    expect(html).toContain('class="message role-assistant"');
  });

  it('锚点 id 唯一且目录链接均可解析', () => {
    const html = buildSessionHtml(messages, '锚点');
    const ids = [...html.matchAll(/id="(msg-\d+)"/g)].map((match) => match[1]);
    const hrefs = [...html.matchAll(/href="#(msg-\d+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(messages.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.every((href) => ids.includes(href))).toBe(true);
  });

  it('目录按轮次与角色跳转', () => {
    const html = buildSessionHtml(
      [
        { role: 'user', content: '第一轮提问' },
        { role: 'assistant', content: '第一轮回答' },
        { role: 'user', content: '第二轮提问' },
      ],
      '轮次',
    );
    expect(html).toContain('第 1 轮');
    expect(html).toContain('第 2 轮');
    expect(html).toContain('按角色跳转');
    expect(html).toContain('class="toc-item"');
  });

  it('工具调用与输出默认折叠并可展开全部', () => {
    const output = 'x'.repeat(5_000);
    const html = buildSessionHtml(
      [
        {
          role: 'assistant',
          content: '处理完成',
          toolCalls: [{ name: 'read_file', input: '{"path":"a.ts"}', output }],
        },
      ],
      '工具',
    );
    expect(html).toContain('<details class="tool">');
    expect(html).not.toContain('<details class="tool" open');
    expect(html).toContain('<pre class="tool-preview">');
    expect(html).toContain('展开全部（5000 字符）');
  });

  it('工具输出超出单字段上限时注明截断', () => {
    const output = 'y'.repeat(70_000);
    const html = buildSessionHtml(
      [{ role: 'assistant', content: '', toolCalls: [{ name: 'shell', output }] }],
      '截断',
    );
    expect(html).toContain('超出单字段上限 60000 字符');
    expect(html).toContain('展开全部（60000 字符');
    expect(html).not.toContain('y'.repeat(70_000));
  });

  it('工具角色消息整段折叠', () => {
    const html = buildSessionHtml([{ role: 'tool', content: 'tool output' }], '工具角色');
    expect(html).toContain('class="message role-tool"');
    expect(html).toContain('<span class="tool-name">工具输出</span>');
  });

  it('超过体积上限时截断并注明', () => {
    const large = Array.from({ length: 200 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: 'A'.repeat(50_000),
    }));
    const html = buildSessionHtml(large, '体积');
    expect(Buffer.byteLength(html, 'utf8')).toBeLessThanOrEqual(HTML_MAX_BYTES);
    expect(html).toContain('已达体积上限');
    expect(html).toMatch(/已省略 \d+ 条消息|末条消息已截断/);
  });

  it('不使用外部资源与内联事件处理器', () => {
    const html = buildSessionHtml(messages, '内联');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('<link');
    expect(html).not.toContain('@import');
    expect(html).not.toContain('url(');
    expect(html).not.toMatch(/\ssrc=/i);
    expect(html).not.toMatch(/<[^>]+\son[a-z]+\s*=/i);
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain('prefers-color-scheme: dark');
  });

  it('恶意内容被转义而不是注入标签', () => {
    const payload = `<img src=x onerror="alert(1)"><script>alert('x')</script>`;
    const html = buildSessionHtml(
      [
        {
          role: payload,
          content: payload,
          toolCalls: [{ name: payload, input: payload, output: payload }],
        },
      ],
      payload,
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('toHtmlSessionMessages', () => {
  it('结构化助手消息拆分为正文与工具调用', () => {
    const content = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '总结完成' },
        {
          type: 'tool',
          toolUseId: 't1',
          name: 'read_file',
          args: { path: 'a.ts' },
          result: 'file body',
          success: true,
        },
      ],
    });
    const converted = toHtmlSessionMessages([{ role: 'assistant', content }]);
    expect(converted).toHaveLength(1);
    expect(converted[0].content).toBe('总结完成');
    expect(converted[0].toolCalls).toHaveLength(1);
    expect(converted[0].toolCalls?.[0].name).toBe('read_file');
    const html = buildSessionHtml(converted, '结构化');
    expect(html).toContain('read_file');
    expect(html).toContain('file body');
    expect(html).toContain('<details class="tool">');
  });

  it('非结构化消息保持原正文', () => {
    const converted = toHtmlSessionMessages([{ role: 'user', content: '纯文本' }]);
    expect(converted).toEqual([{ role: 'user', content: '纯文本' }]);
  });
});
