/**
 * 生成图片落盘核心单测（按文件头识别格式，不依赖扩展名）
 *
 * @jest-environment node
 */

import {
  buildGeneratedImageFileName,
  parseGeneratedImageSource,
} from '../generatedImageStoreCore';

/** 1x1 PNG 字节 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('parseGeneratedImageSource', () => {
  it('data URL 按文件头识别为 PNG', () => {
    const result = parseGeneratedImageSource(`data:image/jpeg;base64,${TINY_PNG.toString('base64')}`);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/png');
      expect(result.data.equals(TINY_PNG)).toBe(true);
    }
  });

  it('裸 base64 同样按文件头识别', () => {
    const result = parseGeneratedImageSource(TINY_PNG.toString('base64'));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/png');
    }
  });

  it('未知字节返回明确错误', () => {
    const result = parseGeneratedImageSource(Buffer.from('plain text').toString('base64'));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('unsupported-format');
      expect(result.detail).toContain('格式');
    }
  });

  it('AVIF 文件头识别为 image/avif 并保留 avif 扩展名', () => {
    const avif = Buffer.alloc(24);
    avif.writeUInt32BE(24, 0);
    avif.write('ftyp', 4, 'ascii');
    avif.write('avif', 8, 'ascii');
    avif.write('mif1', 16, 'ascii');
    const result = parseGeneratedImageSource(avif.toString('base64'));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/avif');
      expect(buildGeneratedImageFileName('x.gif', result.mimeType).endsWith('.avif')).toBe(true);
    }
  });

  it('超过体积上限返回错误', () => {
    const result = parseGeneratedImageSource(TINY_PNG.toString('base64'), { maxBytes: 10 });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('too-large');
    }
  });
});

describe('buildGeneratedImageFileName', () => {
  it('扩展名取文件头识别结果而非原文件名', () => {
    const name = buildGeneratedImageFileName('shot.jpg', 'image/png');
    expect(name.endsWith('.png')).toBe(true);
    expect(name).not.toContain('.jpg.png');
  });

  it('清洗路径分隔符等非法字符', () => {
    const name = buildGeneratedImageFileName('../a b/c', 'image/webp');
    expect(name).not.toContain('/');
    expect(name).not.toContain('\\');
    expect(name.endsWith('.webp')).toBe(true);
  });
});
