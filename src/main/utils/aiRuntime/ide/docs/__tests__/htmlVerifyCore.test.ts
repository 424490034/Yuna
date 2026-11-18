/**
 * 会话 HTML 回读校验单测（目录锚点、外部资源与体积）
 *
 * @jest-environment node
 */

import { buildSessionHtml } from '../htmlBuildCore';
import { verifySessionHtml } from '../htmlVerifyCore';

const messages = [
  { role: 'user', content: '第一轮问题' },
  { role: 'assistant', content: '第一轮回答' },
];

describe('verifySessionHtml', () => {
  it('合法导出通过校验并统计锚点', () => {
    const html = buildSessionHtml(messages, '回读校验');
    const report = verifySessionHtml(html);

    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.anchors).toHaveLength(messages.length);
    expect(report.tocLinks.length).toBeGreaterThan(0);
    expect(report.hasCsp).toBe(true);
  });

  it('目录锚点缺失时报错', () => {
    const html = buildSessionHtml(messages, '锚点缺失').replace('id="msg-2"', 'id="msg-x"');
    const report = verifySessionHtml(html);

    expect(report.ok).toBe(false);
    expect(report.errors.join('\n')).toContain('#msg-2');
  });

  it('出现外部脚本或资源时报错', () => {
    const html = buildSessionHtml(messages, '外部资源').replace(
      '</body>',
      '<script src="https://example.com/app.js"></script></body>',
    );
    const report = verifySessionHtml(html);

    expect(report.ok).toBe(false);
    expect(report.externalResources).toContain('https://example.com/app.js');
  });

  it('超出体积上限时报错', () => {
    const html = buildSessionHtml(messages, '体积');
    const report = verifySessionHtml(html, { maxBytes: 100 });

    expect(report.ok).toBe(false);
    expect(report.errors.join('\n')).toContain('体积');
  });
});
