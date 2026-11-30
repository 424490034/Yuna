/**
 * imageEncodeCore — 图片编码叶子：目标尺寸收敛与多格式择优。
 *
 * 口径：
 * - 有损路径同时生成 JPEG/WebP/PNG 候选并取最小者，PNG 兜底保证总有产出；
 * - WebP 仅在探测可用时参与，单次编码失败即跳过并由调用方回退提示；
 * - 编码前按需保留 EXIF/ICC/XMP，避免压缩丢失色彩与元数据语义。
 */

import sharp, { type Sharp } from 'sharp';
import type { ResolvedImageOptions } from './imagePipelineTypes';

/** 单个编码候选（字节 + MIME） */
export interface EncodedCandidate {
  /** 编码后字节 */
  buffer: Buffer;
  /** 输出 MIME */
  mimeType: string;
}

/** 目标尺寸 */
export interface TargetSize {
  /** 宽度（px） */
  width: number;
  /** 高度（px） */
  height: number;
}

/** 多格式择优的候选集合 */
export interface EncodeLossyParams {
  /** 编码源字节（首轮为原图，阶梯为无损中间产物） */
  source: Buffer;
  /** 目标宽度（px） */
  width: number;
  /** 目标高度（px） */
  height: number;
  /** 有损编码质量（1-100） */
  quality: number;
  /** 生效选项 */
  options: ResolvedImageOptions;
  /** 是否允许 JPEG（透明图禁用，防丢失 alpha） */
  allowJpeg: boolean;
  /** WebP 是否可用（未探测到或已失败时为 false） */
  webpSupported: boolean;
}

/** 多格式择优结果 */
export interface EncodeLossyResult {
  /** 最小候选 */
  best: EncodedCandidate;
  /** 本次 WebP 是否编码失败 */
  webpFailed: boolean;
}

/** 从候选中取最小字节者（多格式并行的择优） */
export function pickSmallest(candidates: EncodedCandidate[]): EncodedCandidate {
  return candidates.reduce((best, candidate) =>
    candidate.buffer.length < best.buffer.length ? candidate : best,
  );
}

/**
 * 在边界内等比缩放目标尺寸（超限缩小，窄短边放大，永不变形）。
 * @param params 源尺寸、生效选项与短边下限
 * @returns 目标宽高
 */
export function resolveTargetSize(params: {
  originalWidth: number;
  originalHeight: number;
  options: ResolvedImageOptions;
  minDimension: number;
}): TargetSize {
  const { originalWidth, originalHeight, options, minDimension } = params;
  let width = originalWidth;
  let height = originalHeight;
  if (width > options.maxWidth) {
    height = Math.max(1, Math.round((height * options.maxWidth) / width));
    width = options.maxWidth;
  }
  if (height > options.maxHeight) {
    width = Math.max(1, Math.round((width * options.maxHeight) / height));
    height = options.maxHeight;
  }
  if (width < minDimension || height < minDimension) {
    const shortEdge = Math.min(width, height);
    const upscale = Math.min(
      minDimension / shortEdge,
      options.maxWidth / width,
      options.maxHeight / height,
    );
    if (upscale > 1) {
      width = Math.min(options.maxWidth, Math.round(width * upscale));
      height = Math.min(options.maxHeight, Math.round(height * upscale));
    }
  }
  return { width, height };
}

/**
 * 在指定尺寸以 JPEG/WebP/PNG 编码并取最小者（有损路径）。
 * @param params 编码源、目标尺寸、质量与格式开关
 * @returns 最小候选与 WebP 失败标记
 */
export async function encodeLossyCandidates(params: EncodeLossyParams): Promise<EncodeLossyResult> {
  const { source, width, height, quality, options, allowJpeg, webpSupported } = params;
  // info 每次编码重建管线，避免共享实例的副作用；按需保留元数据
  const build = (): Sharp => {
    const pipeline = sharp(source).resize(width, height, { fit: 'inside' });
    return options.preserveMetadata ? pipeline.keepMetadata() : pipeline;
  };
  const candidates: EncodedCandidate[] = [];
  if (allowJpeg) {
    candidates.push({
      buffer: await build().jpeg({ quality, mozjpeg: true }).toBuffer(),
      mimeType: 'image/jpeg',
    });
  }
  let webpFailed = false;
  if (webpSupported && !options.excludeWebP) {
    try {
      candidates.push({
        buffer: await build().webp({ quality }).toBuffer(),
        mimeType: 'image/webp',
      });
    } catch {
      // info 单次 WebP 编码失败不放大为整条管线失败，交由调用方回退提示
      webpFailed = true;
    }
  }
  candidates.push({
    buffer: await build().png({ compressionLevel: 9 }).toBuffer(),
    mimeType: 'image/png',
  });
  return { best: pickSmallest(candidates), webpFailed };
}
