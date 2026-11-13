/**
 * webCharsetCore 单测：Content-Type / meta / UTF-8 回退与 BOM
 * @jest-environment node
 */

import {
  charsetFromContentType,
  decodeResponseBody,
  resolveBodyCharset,
  sniffHtmlCharset,
} from '../webCharsetCore';

// GBK 编码的「中文」
const GBK_CHINESE = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);
// Shift_JIS 编码的「日本」
const SHIFT_JIS_JAPAN = Uint8Array.from([0x93, 0xfa, 0x96, 0x7b]);

describe('charsetFromContentType', () => {
  it('提取 charset 标签并小写', () => {
    expect(charsetFromContentType('text/html; charset=GBK')).toBe('gbk');
    expect(charsetFromContentType('text/html; charset="Shift_JIS"')).toBe('shift_jis');
    expect(charsetFromContentType('application/json')).toBeUndefined();
  });
});

describe('sniffHtmlCharset', () => {
  it('识别 meta charset', () => {
    const html = Buffer.from('<html><head><meta charset="gbk"></head></html>', 'latin1');
    expect(sniffHtmlCharset(html)).toBe('gbk');
  });

  it('识别 http-equiv content 声明', () => {
    const html = Buffer.from(
      '<meta http-equiv="Content-Type" content="text/html; charset=shift_jis">',
      'latin1',
    );
    expect(sniffHtmlCharset(html)).toBe('shift_jis');
  });
});

describe('resolveBodyCharset', () => {
  it('Content-Type 优先于 meta', () => {
    const html = Buffer.from('<meta charset="gbk">', 'latin1');
    expect(resolveBodyCharset(html, 'text/html; charset=utf-8')).toBe('utf-8');
  });

  it('JSON 正文不参与 meta 嗅探', () => {
    const json = Buffer.from('{"html":"<meta charset=gbk>"}', 'latin1');
    expect(resolveBodyCharset(json, 'application/json')).toBeUndefined();
  });
});

describe('decodeResponseBody', () => {
  it('按头部 charset 解码 GBK', () => {
    expect(decodeResponseBody(GBK_CHINESE, 'text/html; charset=gbk')).toBe('中文');
  });

  it('按 meta 嗅探解码 Shift_JIS', () => {
    const html = Buffer.concat([
      Buffer.from('<html><head><meta charset="shift_jis"></head><body>', 'latin1'),
      Buffer.from(SHIFT_JIS_JAPAN),
      Buffer.from('</body></html>', 'latin1'),
    ]);
    expect(decodeResponseBody(html, 'text/html')).toContain('日本');
  });

  it('未知 charset 回退 UTF-8 且不抛错', () => {
    const utf8 = Buffer.from('hello', 'utf-8');
    expect(decodeResponseBody(utf8, 'text/html; charset=x-unknown-charset')).toBe('hello');
  });

  it('剥离 UTF-8 BOM', () => {
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"a":1}')]);
    expect(decodeResponseBody(withBom, 'application/json')).toBe('{"a":1}');
  });
});
