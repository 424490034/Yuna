/**
 * imagePreprocessCore — 发送前图片预处理纯核心（洋葱圈 Core 层）
 * imagePreprocess 语义：长边 2048 上限缩放 + 4MB 目标体积 + JPEG 六轮降质，
 * 防止超大截图/照片以 base64 直发触发 provider 限制（Anthropic base64 5MB / 8000px 直接 400）。
 * sharp 内存变换无文件 IO；GIF 不重编码（保动画帧）。
 */

import sharp, { type Metadata } from 'sharp';
import {
  resolveInlineImageByteBudget,
  type ProviderImageBudgetIdentity,
} from '../../core/providerImageBudgetCore';

/** 长边上限（px） */
const IMAGE_LONG_EDGE_CAP = 2048;

/** 目标体积上限（字节） */
const IMAGE_TARGET_BYTES = 4 * 1024 * 1024;

/** JPEG 质量起始值 / 地板值（每轮 -15） */
const JPEG_QUALITY_START = 85;
const JPEG_QUALITY_FLOOR = 40;

/** 最大压缩轮次（质量降档 + 尺寸缩减合计；六轮上限） */
const MAX_COMPRESS_ROUNDS = 6;

/** 尺寸缩减系数（质量到地板后每轮 ×0.75） */
const RESIZE_SHRINK_FACTOR = 0.75;

/** 停止缩微的最小长边（避免无意义缩微） */
const MIN_LONG_EDGE = 512;

/** 支持预处理的输入格式（与 provider 可接受集一致；GIF 直通另行处理） */
const SUPPORTED_FORMATS = new Set(['png', 'jpeg', 'jpg', 'webp']);

/** 预处理失败类型（四类，io_error 由读文件层承担） */
export type ImagePreprocessErrorKind =
  | 'unsupported_format'
  | 'decode_failed'
  | 'too_large_after_downscale';

/** 预处理失败（kind 可区分，调用方按需渲染占位文案） */
export type ImagePreprocessResult =
  | {
      ok: true;
      mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      buffer: Buffer;
      width: number;
      height: number;
      /** 是否经过重编码（GIF 直通 / 原图已达标时为 false） */
      reencoded: boolean;
    }
  | { ok: false; kind: ImagePreprocessErrorKind; detail: string };

/** 质量降档序列（85 → 40，步长 15） */
function jpegQualitySequence(): number[] {
  const seq: number[] = [];
  for (let q = JPEG_QUALITY_START; q >= JPEG_QUALITY_FLOOR; q -= 15) {
    seq.push(q);
  }
  return seq;
}

/** 预处理预算入参（显式字节预算与 provider 身份二选一，取更严者） */
export interface PreprocessImageBudgetOptions {
  /** 显式目标体积（缺省走全局值） */
  imageTargetBytes?: number;
  /** 本轮 provider 身份（已知宿主按各自内联图片预算收紧） */
  providerIdentity?: ProviderImageBudgetIdentity;
}

/** 归一化正预算（非法返回 undefined） */
function positiveBudget(value?: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

/**
 * 解析生效目标体积：显式预算、provider 预算与全局 4MB 取最小。
 * @param requested 显式目标体积
 * @param identity provider 身份（缺省不参与收紧）
 * @returns 目标字节数
 */
export function resolvePreprocessTargetBytes(
  requested?: number,
  identity?: ProviderImageBudgetIdentity,
): number {
  const budgets = [IMAGE_TARGET_BYTES];
  const explicit = positiveBudget(requested);
  if (explicit !== undefined) {
    budgets.push(explicit);
  }
  if (identity) {
    const provider = positiveBudget(resolveInlineImageByteBudget(identity));
    if (provider !== undefined) {
      budgets.push(provider);
    }
  }
  return Math.min(...budgets);
}

/**
 * 图片预处理：长边缩放到 2048 内 → GIF 直通 / alpha 通道走 PNG、其余 JPEG →
 * 最多六轮降质与尺寸缩低压到目标体积内（外部预算更严时按预算收紧，机制不回退）
 * @param raw 原始图片字节
 * @param options 预算入参（显式预算/provider 身份；缺省走全局 4MB）
 */
export async function preprocessImageForSend(
  raw: Buffer,
  options?: PreprocessImageBudgetOptions,
): Promise<ImagePreprocessResult> {
  const targetBytes = resolvePreprocessTargetBytes(
    options?.imageTargetBytes,
    options?.providerIdentity,
  );
  if (!raw || raw.length === 0) {
    return { ok: false, kind: 'decode_failed', detail: 'empty buffer' };
  }
  let meta: sharp.Metadata;
  try {
    meta = await sharp(raw).metadata();
  } catch (err) {
    return {
      ok: false,
      kind: 'decode_failed',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  const format = (meta.format ?? '').toLowerCase();
  if (!SUPPORTED_FORMATS.has(format)) {
    return {
      ok: false,
      kind: 'unsupported_format',
      detail: `format ${format || 'unknown'}`,
    };
  }
  const srcWidth = meta.width ?? 0;
  const srcHeight = meta.height ?? 0;
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { ok: false, kind: 'decode_failed', detail: 'missing dimensions' };
  }

  // info GIF 直通：不重编码保动画帧；超预算显式报错
  if (format === 'gif') {
    if (raw.length > targetBytes) {
      return {
        ok: false,
        kind: 'too_large_after_downscale',
        detail: `gif passthrough ${raw.length} bytes`,
      };
    }
    return {
      ok: true,
      mimeType: 'image/gif',
      buffer: raw,
      width: srcWidth,
      height: srcHeight,
      reencoded: false,
    };
  }

  const hasAlpha = meta.hasAlpha === true;
  // info 长边超限先等比缩放（inside 不放大小图）
  const longEdge = Math.max(srcWidth, srcHeight);
  const scaleDown = longEdge > IMAGE_LONG_EDGE_CAP
    ? IMAGE_LONG_EDGE_CAP / longEdge
    : 1;
  let curWidth = Math.max(1, Math.round(srcWidth * scaleDown));
  let curHeight = Math.max(1, Math.round(srcHeight * scaleDown));

  // info 六轮压缩循环：先降 JPEG 质量，到地板后按 0.75 缩尺寸
  const qualities = jpegQualitySequence();
  let round = 0;
  let current = raw;
  while (round < MAX_COMPRESS_ROUNDS) {
    let out: Buffer;
    try {
      const pipeline = sharp(current).resize({
        width: curWidth,
        height: curHeight,
        fit: 'inside',
        withoutEnlargement: true,
      });
      // info 有透明通道保 PNG，不透明统一转 JPEG（输出策略）
      out = hasAlpha
        ? await pipeline.png({ compressionLevel: 9 }).toBuffer()
        : await pipeline
            .jpeg({
              quality: qualities[Math.min(round, qualities.length - 1)],
              mozjpeg: true,
            })
            .toBuffer();
    } catch (err) {
      return {
        ok: false,
        kind: 'decode_failed',
        detail: err instanceof Error ? err.message : String(err),
      };
    }
    if (out.length <= targetBytes) {
      return {
        ok: true,
        mimeType: hasAlpha ? 'image/png' : 'image/jpeg',
        buffer: out,
        width: curWidth,
        height: curHeight,
        reencoded: true,
      };
    }
    current = out;
    round += 1;
    // info 质量档用尽后开始缩尺寸；长边到下限停止缩微
    if (round >= qualities.length) {
      const nextLong = Math.round(Math.max(curWidth, curHeight) * RESIZE_SHRINK_FACTOR);
      if (nextLong < MIN_LONG_EDGE) {
        break;
      }
      const shrink = nextLong / Math.max(curWidth, curHeight);
      curWidth = Math.max(1, Math.round(curWidth * shrink));
      curHeight = Math.max(1, Math.round(curHeight * shrink));
    }
  }
  return {
    ok: false,
    kind: 'too_large_after_downscale',
    detail: `${MAX_COMPRESS_ROUNDS} rounds exhausted (${current.length} bytes)`,
  };
}
