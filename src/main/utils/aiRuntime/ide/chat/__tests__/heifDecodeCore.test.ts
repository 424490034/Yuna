/**
 * heifDecodeCore 测试 — ffmpeg 版本探测与解码参数（TDD，AG4）。
 */
import { describe, expect, it } from '@jest/globals';

import {
  buildHeifDecodeArgs,
  HEIF_JPEG_QUALITIES,
  isHeifDecodeSupported,
  parseFfmpegRelease,
} from '../heifDecodeCore';

describe('parseFfmpegRelease', () => {
  it('解析常规发布版本', () => {
    expect(parseFfmpegRelease('ffmpeg version 8.1.2 Copyright (c) 2000-2025')).toEqual({
      major: 8,
      minor: 1,
    });
    expect(parseFfmpegRelease('ffmpeg version n6.1.1')).toEqual({ major: 6, minor: 1 });
  });

  it('无编号构建返回 null（版本未知不阻断解码）', () => {
    expect(parseFfmpegRelease('ffmpeg version N-112233-gabcdef')).toBeNull();
    expect(parseFfmpegRelease('not ffmpeg')).toBeNull();
  });
});

describe('isHeifDecodeSupported', () => {
  it('8.1 及以上支持分块 HEIF', () => {
    expect(isHeifDecodeSupported({ major: 8, minor: 1 })).toBe(true);
    expect(isHeifDecodeSupported({ major: 9, minor: 0 })).toBe(true);
  });

  it('低于 8.1 明确不支持', () => {
    expect(isHeifDecodeSupported({ major: 8, minor: 0 })).toBe(false);
    expect(isHeifDecodeSupported({ major: 6, minor: 1 })).toBe(false);
  });

  it('版本未知时放行（交由实际解码结果判定）', () => {
    expect(isHeifDecodeSupported(null)).toBe(true);
  });
});

describe('buildHeifDecodeArgs', () => {
  it('只取首帧且有界质量档', () => {
    const args = buildHeifDecodeArgs({
      inputPath: 'C:/tmp/a.heic',
      outputPath: 'C:/tmp/a.jpg',
      quality: HEIF_JPEG_QUALITIES[0],
    });
    expect(args).toEqual(
      expect.arrayContaining(['-i', 'C:/tmp/a.heic', '-frames:v', '1', '-q:v', '3']),
    );
    expect(args).toContain('C:/tmp/a.jpg');
    expect(HEIF_JPEG_QUALITIES).toEqual([3, 12]);
  });
});
