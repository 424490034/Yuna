/**
 * 图片解码探针单测：JPEG EOI 走查、截断/损坏拒绝与探针错误分类。
 */
import { describe, expect, it } from '@jest/globals';

import { isJpegStreamComplete } from '../imageJpegStreamCore';
import { probeImageDecode } from '../imageDecodeProbeService';

/** JPEG APP0 段（长度字段 0x0010，含 14 字节标识载荷） */
const APP0 = Buffer.from([
  0xff, 0xe0, 0x00, 0x10,
  0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
]);

/** 完整最小 JPEG（SOI + APP0 + EOI） */
const FULL_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), APP0, Buffer.from([0xff, 0xd9])]);

/** 截断 JPEG（缺 EOI） */
const SHORT_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), APP0]);

describe('isJpegStreamComplete', () => {
  it('抵达 EOI 视为完整', () => {
    expect(isJpegStreamComplete(FULL_JPEG)).toBe(true);
  });

  it('缺少 EOI 的截断码流被拒绝', () => {
    expect(isJpegStreamComplete(SHORT_JPEG)).toBe(false);
  });

  it('损坏标记结构被拒绝', () => {
    const corrupted = Buffer.from(FULL_JPEG);
    corrupted[2] = 0x00;
    expect(isJpegStreamComplete(corrupted)).toBe(false);
  });

  it('非 JPEG 字节被拒绝', () => {
    expect(isJpegStreamComplete(Buffer.from('not-a-jpeg'))).toBe(false);
  });
});

describe('probeImageDecode', () => {
  it('空载荷返回 empty', async () => {
    const result = await probeImageDecode({ bytes: Buffer.alloc(0) });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('空载荷不应通过');
    expect(result.kind).toBe('empty');
  });

  it('超过字节上限返回 too_large', async () => {
    const result = await probeImageDecode({ bytes: Buffer.alloc(64, 1), maxBytes: 16 });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('超限载荷不应通过');
    expect(result.kind).toBe('too_large');
  });

  it('无法识别文件头返回 unrecognized', async () => {
    const result = await probeImageDecode({ bytes: Buffer.from('plain text payload') });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('文本不应通过');
    expect(result.kind).toBe('unrecognized');
  });

  it('截断 JPEG 返回 SHORT_JPEG（不静默当成功）', async () => {
    const result = await probeImageDecode({
      bytes: SHORT_JPEG,
      declaredMimeType: 'image/jpeg',
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('截断 JPEG 不应通过');
    expect(result.kind).toBe('truncated_jpeg');
  });

  it('声明格式与文件头不一致返回 format_mismatch', async () => {
    const png = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
      'hex',
    );
    const result = await probeImageDecode({ bytes: png, declaredMimeType: 'image/jpeg' });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('格式不一致不应通过');
    expect(result.kind).toBe('format_mismatch');
  });
});
