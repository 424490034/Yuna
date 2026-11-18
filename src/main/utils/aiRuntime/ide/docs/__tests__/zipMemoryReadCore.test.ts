/**
 * 内存 ZIP 回读核心单测（仅存储方式）
 *
 * @jest-environment node
 */

import { buildStoredZip } from '../zipStoreCore';
import { readStoredZip } from '../zipMemoryReadCore';

describe('readStoredZip', () => {
  it('回读存储方式条目并保持条目顺序', () => {
    const buffer = buildStoredZip([
      { path: 'mimetype', content: 'application/epub+zip' },
      { path: 'OEBPS/content.opf', content: '<package/>' },
      { path: 'OEBPS/text/chapter.xhtml', content: Buffer.from('章节正文', 'utf8') },
    ]);

    const zip = readStoredZip(buffer);

    expect(zip.order).toEqual([
      'mimetype',
      'OEBPS/content.opf',
      'OEBPS/text/chapter.xhtml',
    ]);
    expect(zip.entries.get('mimetype')?.toString('utf8')).toBe('application/epub+zip');
    expect(zip.entries.get('OEBPS/text/chapter.xhtml')?.toString('utf8')).toBe('章节正文');
  });

  it('缺失目录尾时明确报错', () => {
    expect(() => readStoredZip(Buffer.from('not a zip'))).toThrow(/ZIP/);
  });

  it('截断的中央目录条目明确报错', () => {
    const buffer = buildStoredZip([{ path: 'a.txt', content: 'x' }]);
    expect(() => readStoredZip(buffer.subarray(0, buffer.length - 5))).toThrow(/ZIP/);
  });
});
