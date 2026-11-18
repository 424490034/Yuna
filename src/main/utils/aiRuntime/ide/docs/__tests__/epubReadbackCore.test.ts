/**
 * EPUB 包回读校验单测（容器、清单、spine 与目录）
 *
 * @jest-environment node
 */

import { buildSessionEpub } from '../epubBuildCore';
import { readEpubPackage, readEpubText } from '../epubReadbackCore';
import { buildStoredZip } from '../zipStoreCore';

const messages = [
  { role: 'user', content: '第一段问题' },
  { role: 'assistant', content: '第一段回答' },
];

describe('readEpubPackage', () => {
  it('回读导出包并通过结构校验', () => {
    const buffer = buildSessionEpub(messages, '回读校验');
    const report = readEpubPackage(buffer);

    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.title).toBe('回读校验');
    expect(report.chapters.length).toBeGreaterThanOrEqual(1);
    expect(report.tocLinks.length).toBe(report.chapters.length);
    expect(report.tocLinks.every((link) => report.chapters.some((chapter) => chapter.href === link))).toBe(true);
  });

  it('mimetype 非首条时报错', () => {
    const buffer = buildStoredZip([
      { path: 'META-INF/container.xml', content: '<container/>' },
      { path: 'mimetype', content: 'application/epub+zip' },
    ]);
    const report = readEpubPackage(buffer);

    expect(report.ok).toBe(false);
    expect(report.errors.join('\n')).toContain('mimetype');
  });

  it('清单条目缺失时报错', () => {
    const buffer = buildStoredZip([
      { path: 'mimetype', content: 'application/epub+zip' },
      {
        path: 'META-INF/container.xml',
        content:
          '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
      },
      {
        path: 'OEBPS/content.opf',
        content:
          '<?xml version="1.0"?><package><metadata><dc:title>缺文件</dc:title></metadata>' +
          '<manifest><item id="chapter" href="text/chapter.xhtml" media-type="application/xhtml+xml"/></manifest>' +
          '<spine><itemref idref="chapter"/></spine></package>',
      },
    ]);
    const report = readEpubPackage(buffer);

    expect(report.ok).toBe(false);
    expect(report.errors.join('\n')).toContain('text/chapter.xhtml');
  });
});

describe('readEpubText', () => {
  it('按 spine 顺序拼接章节文本', () => {
    const buffer = buildSessionEpub(messages, '章节文本');
    const text = readEpubText(buffer);

    expect(text).toContain('第一段问题');
    expect(text).toContain('第一段回答');
  });
});
