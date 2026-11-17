/**
 * imageFormatCore 测试 — 图像/PDF 文件头识别（TDD，AG4）。
 *
 * 覆盖：PNG/JPEG/GIF/WebP 位图、HEIC/HEIF/AVIF 品牌、PDF 头，
 * 以及扩展名无关的识别口径。
 */
import { describe, expect, it } from '@jest/globals';

import {
  isDirectlyInlineableImageMime,
  isHeifImageMime,
  parseHeifImageMimeType,
  sniffImageHeader,
} from '../imageFormatCore';

/** 构造 ISO BMFF ftyp 头（大品牌 + 兼容品牌） */
function ftypHeader(majorBrand: string, compatible: readonly string[] = []): Buffer {
  const size = 16 + compatible.length * 4;
  const buffer = Buffer.alloc(size);
  buffer.writeUInt32BE(size, 0);
  buffer.write('ftyp', 4, 'ascii');
  buffer.write(majorBrand, 8, 'ascii');
  buffer.writeUInt32BE(0, 12);
  compatible.forEach((brand, index) => {
    buffer.write(brand, 16 + index * 4, 'ascii');
  });
  return buffer;
}

describe('sniffImageHeader 格式识别', () => {
  it('识别 PNG/JPEG/GIF/WebP 位图', () => {
    expect(sniffImageHeader(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))).toMatchObject({
      kind: 'raster',
      mimeType: 'image/png',
    });
    expect(sniffImageHeader(Buffer.from('ffd8ffe000104a464946', 'hex'))).toMatchObject({
      kind: 'raster',
      mimeType: 'image/jpeg',
    });
    expect(sniffImageHeader(Buffer.from('GIF89a000000', 'ascii'))).toMatchObject({
      kind: 'raster',
      mimeType: 'image/gif',
    });
    const webp = Buffer.concat([
      Buffer.from('RIFF', 'ascii'),
      Buffer.from([0x20, 0, 0, 0]),
      Buffer.from('WEBPVP8 ', 'ascii'),
    ]);
    expect(sniffImageHeader(webp)).toMatchObject({ kind: 'raster', mimeType: 'image/webp' });
  });

  it('识别 HEIC/HEIF/AVIF 品牌', () => {
    expect(sniffImageHeader(ftypHeader('heic'))).toMatchObject({
      kind: 'heif',
      mimeType: 'image/heic',
    });
    expect(sniffImageHeader(ftypHeader('mif1'))).toMatchObject({
      kind: 'heif',
      mimeType: 'image/heif',
    });
    expect(sniffImageHeader(ftypHeader('avif'))).toMatchObject({
      kind: 'heif',
      mimeType: 'image/avif',
    });
  });

  it('主品牌未知时按兼容品牌判定 HEIF', () => {
    expect(sniffImageHeader(ftypHeader('abcd', ['avif']))).toMatchObject({
      kind: 'heif',
      mimeType: 'image/avif',
    });
  });

  it('识别 PDF 文件头（允许前导空白的常规头定位）', () => {
    expect(sniffImageHeader(Buffer.from('%PDF-1.7\n', 'ascii'))).toMatchObject({
      kind: 'pdf',
      mimeType: 'application/pdf',
    });
  });

  it('未知字节返回 null', () => {
    expect(sniffImageHeader(Buffer.from('hello world', 'utf8'))).toBeNull();
    expect(sniffImageHeader(Buffer.alloc(0))).toBeNull();
  });
});

describe('HEIF/内联类型判定', () => {
  it('parseHeifImageMimeType 仅对 ftyp 头生效', () => {
    expect(parseHeifImageMimeType(ftypHeader('heix'))).toBe('image/heic');
    expect(parseHeifImageMimeType(Buffer.from('not-a-heif', 'utf8'))).toBeNull();
  });

  it('HEIF 类型不可直接内联，位图类型可直接内联', () => {
    expect(isHeifImageMime('image/avif')).toBe(true);
    expect(isDirectlyInlineableImageMime('image/avif')).toBe(false);
    expect(isDirectlyInlineableImageMime('image/png')).toBe(true);
    expect(isDirectlyInlineableImageMime('image/webp')).toBe(true);
    expect(isDirectlyInlineableImageMime('application/pdf')).toBe(false);
  });
});
