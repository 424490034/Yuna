/**
 * 会话 EPUB 构建单测（分章目录、资源内联与体积上限）
 *
 * @jest-environment node
 */

import { buildSessionEpub, EPUB_MAX_BYTES } from '../epubBuildCore';
import { readEpubPackage } from '../epubReadbackCore';

/** 1x1 PNG 字节 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('buildSessionEpub', () => {
  it('按消息数分章并生成可跳转目录', () => {
    const messages = Array.from({ length: 130 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `第 ${index + 1} 条消息`,
    }));
    const buffer = buildSessionEpub(messages, '分章导出', { messagesPerChapter: 50 });
    const report = readEpubPackage(buffer);

    expect(report.ok).toBe(true);
    expect(report.chapters).toHaveLength(3);
    expect(report.tocLinks).toHaveLength(3);
  });

  it('附件图片作为包内资源内联并被章节引用', () => {
    const buffer = buildSessionEpub([{ role: 'user', content: '看图' }], '资源内联', {
      attachments: [{ name: 'diagram.png', mimeType: 'image/png', data: TINY_PNG }],
    });
    const report = readEpubPackage(buffer);

    expect(report.ok).toBe(true);
    expect(report.resources).toHaveLength(1);
    expect(report.resources[0].href).toBe('images/1.png');
    expect(report.resources[0].bytes).toBe(TINY_PNG.length);
  });

  it('大文档受体积上限约束且有省略说明', () => {
    const messages = Array.from({ length: 60 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: 'A'.repeat(50_000),
    }));
    const buffer = buildSessionEpub(messages, '大文档', { maxBytes: 120_000 });
    const report = readEpubPackage(buffer);

    expect(buffer.length).toBeLessThanOrEqual(120_000);
    expect(report.ok).toBe(true);
    expect(readEpubPackage(buffer).errors).toEqual([]);
    expect(buffer.toString('utf8')).toContain('体积上限');
  });

  it('单条超长消息在上限内截断而非报错', () => {
    const buffer = buildSessionEpub([{ role: 'user', content: 'B'.repeat(200_000) }], '单条超长', {
      maxBytes: 8_000,
    });
    const report = readEpubPackage(buffer);

    expect(buffer.length).toBeLessThanOrEqual(8_000);
    expect(report.ok).toBe(true);
    expect(buffer.toString('utf8')).toContain('首条消息已截断');
  });

  it('默认体积上限为 2 MiB', () => {
    expect(EPUB_MAX_BYTES).toBe(2 * 1024 * 1024);
  });
});
