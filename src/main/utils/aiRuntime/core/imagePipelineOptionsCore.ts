/**
 * imagePipelineOptionsCore — 管线选项归一与解码探针。
 *
 * 口径：所有数值选项夹紧到有界区间，非法值回退默认；解码探针以全量解码成功为通过。
 */

import sharp from 'sharp';
import {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_HEIGHT,
  DEFAULT_MAX_WIDTH,
  DEFAULT_MIN_DIMENSION,
  MAX_EDGE_PX,
  MAX_MAX_BYTES,
  MIN_MAX_BYTES,
  type ImagePipelineOptions,
  type ResolvedImageOptions,
} from './imagePipelineTypes';

/** 将数值夹紧到整数区间（非法值回退默认） */
function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const raw = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

/**
 * 归一选项并夹紧到有界区间。
 * @param options 原始可选项
 * @returns 生效选项
 */
export function resolveOptions(options?: ImagePipelineOptions): ResolvedImageOptions {
  const maxWidth = clampInt(options?.maxWidth, DEFAULT_MAX_WIDTH, 1, MAX_EDGE_PX);
  const maxHeight = clampInt(options?.maxHeight, DEFAULT_MAX_HEIGHT, 1, MAX_EDGE_PX);
  return {
    maxWidth,
    maxHeight,
    maxBytes: clampInt(options?.maxBytes, DEFAULT_MAX_BYTES, MIN_MAX_BYTES, MAX_MAX_BYTES),
    jpegQuality: clampInt(options?.jpegQuality, DEFAULT_JPEG_QUALITY, 1, 100),
    minDimension: clampInt(
      options?.minDimension,
      DEFAULT_MIN_DIMENSION,
      1,
      Math.max(maxWidth, maxHeight),
    ),
    excludeWebP: options?.excludeWebP === true,
    preserveMetadata: options?.preserveMetadata !== false,
    sourceMimeType: options?.sourceMimeType,
  };
}

/**
 * 输出解码探针：全量解码成功且存在通道即视为可解码。
 * @param buffer 待校验字节
 * @returns 是否可解码
 */
export async function isDecodableWithSharp(buffer: Buffer): Promise<boolean> {
  try {
    const stats = await sharp(buffer).stats();
    return Array.isArray(stats.channels) && stats.channels.length > 0;
  } catch {
    return false;
  }
}
