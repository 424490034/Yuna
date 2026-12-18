/**
 * imagePreprocessCore — 发送前图片预处理（洋葱圈 Core 层）
 * imagePreprocess 定义：长边 2000 内缩放 + 1MiB 目标体积 + JPEG 质量阶梯，
 * 防止超大图/截图以 base64 直发触发 provider 限制（Anthropic base64 5MB / 8000px 直接 400）。
 * sharp 内存变换与文件 IO；GIF 直接穿透（保留动画帧）。
 */

import sharp, { type Metadata } from 'sharp';
import {
  resolveInlineImageByteBudget,
  type ProviderImageBudgetIdentity,
} from '../../core/providerImageBudgetCore';

/** 预处理失败类型（分类，io_error 由文件层承担） */
export type ImagePreprocessErrorKind =
  | 'unsupported_format'
  | 'decode_failed'
  | 'too_large_after_downscale';

/** 预处理结果（字段语义由渲染占位文案消费） */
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

/** 预处理预算入参（格式分解预算，provider 依据择优取值） */
export interface PreprocessImageBudgetOptions {
  /** 显式目标体积（缺省走全局值） */
  imageTargetBytes?: number;
  /** 本轮 provider 依据（已知宿主按各自预算收紧图片预处理终点） */
  providerIdentity?: ProviderImageBudgetIdentity;
}

/** sharp 管线最小形状（主进程与 worker 共用同一算法签名） */
export interface SharpPipelineLike {
  /** 读取元数据 */
  metadata(): Promise<Metadata>;
  /** 缩放 */
  resize(options: {
    width: number;
    height: number;
    fit: 'inside';
    withoutEnlargement: boolean;
  }): SharpPipelineLike;
  /** 输出 PNG */
  png(options?: { compressionLevel?: number }): SharpPipelineLike;
  /** 输出 JPEG */
  jpeg(options?: { quality?: number; mozjpeg?: boolean }): SharpPipelineLike;
  /** 输出 WebP（透明图保留 alpha 通道） */
  webp(options?: { quality?: number }): SharpPipelineLike;
  /** 读取像素统计（判断 alpha 通道是否实际透明） */
  stats(): Promise<{ isOpaque?: boolean }>;
  /** 输出到内存 */
  toBuffer(): Promise<Buffer>;
}

/** sharp 工厂（worker 内通过 createRequire 解析后注入） */
export type SharpFactory = (input: Buffer) => SharpPipelineLike;

/** 全局目标体积上限（字节；单图默认 1MiB 硬上限） */
export const IMAGE_TARGET_BYTES = 1024 * 1024;

/** 取正数预算（含 undefined 判定） */
function positiveBudget(value?: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

/**
 * 解析生效目标体积：显式预算、provider 预算与全局 1MiB 取最小。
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
 * 图片预处理核心算法（可序列化进 worker：仅依赖注入的 sharp 工厂与入参）。
 * @param sharpFactory sharp 工厂
 * @param raw 原始图片字节
 * @param targetBytes 目标字节上限
 * @returns 预处理结果
 */
export async function preprocessImageBuffer(
  sharpFactory: SharpFactory,
  raw: Buffer,
  targetBytes: number,
): Promise<ImagePreprocessResult> {
  // info 算法内常量随函数序列化进 worker，保证主进程与 worker 口径一致
  const longEdgeCap = 2000;
  const resizeShrinkFactor = 0.75;
  const minLongEdge = 512;
  const maxCompressRounds = 6;
  const supportedFormats = new Set(['png', 'jpeg', 'jpg', 'webp', 'gif']);
  const qualities: number[] = [];
  for (let q = 85; q >= 40; q -= 15) {
    qualities.push(q);
  }

  if (!raw || raw.length === 0) {
    return { ok: false, kind: 'decode_failed', detail: 'empty buffer' };
  }
  let meta: Metadata;
  try {
    meta = await sharpFactory(raw).metadata();
  } catch (err) {
    return {
      ok: false,
      kind: 'decode_failed',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  const format = (meta.format ?? '').toLowerCase();
  if (!supportedFormats.has(format)) {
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

  const hasAlphaChannel = meta.hasAlpha === true;
  // info 元数据仅声明存在 alpha 通道，不代表像素实际透明：统计确认全不透明时按不透明走 JPEG，
  // info 仅真实含透明像素的图片走 WebP 保 alpha；全不透明图片走 JPEG 编码以压低体积
  let hasAlpha = hasAlphaChannel;
  if (hasAlphaChannel) {
    try {
      const stats = await sharpFactory(raw).stats();
      if (stats && stats.isOpaque === true) {
        hasAlpha = false;
      }
    } catch {
      // info 统计失败保留 alpha 编码路径，避免透明图被错误压成不透明图
    }
  }
  // info 长边超限先等比缩放（inside 不放大小图）
  const longEdge = Math.max(srcWidth, srcHeight);
  const scaleDown = longEdge > longEdgeCap ? longEdgeCap / longEdge : 1;
  let curWidth = Math.max(1, Math.round(srcWidth * scaleDown));
  let curHeight = Math.max(1, Math.round(srcHeight * scaleDown));

  // info 六轮压缩循环：先降 JPEG 质量，到地板后按 0.75 缩尺寸
  let round = 0;
  let current = raw;
  while (round < maxCompressRounds) {
    let out: Buffer;
    try {
      const pipeline = sharpFactory(current).resize({
        width: curWidth,
        height: curHeight,
        fit: 'inside',
        withoutEnlargement: true,
      });
      // info 有实际透明像素保 alpha 走 WebP，不透明走 JPEG（质量阶梯共用）
      const quality = qualities[Math.min(round, qualities.length - 1)];
      out = hasAlpha
        ? await pipeline.webp({ quality }).toBuffer()
        : await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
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
        mimeType: hasAlpha ? 'image/webp' : 'image/jpeg',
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
      const nextLong = Math.round(Math.max(curWidth, curHeight) * resizeShrinkFactor);
      if (nextLong < minLongEdge) {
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
    detail: `${maxCompressRounds} rounds exhausted (${current.length} bytes)`,
  };
}

/**
 * 图片预处理：长边缩放到 2000 内 → GIF 直通 / 真实透明走 WebP 保 alpha、不透明走 JPEG →
 * 最多六轮降质与尺寸缩低压到目标体积内（外部预算更严时按预算收紧，机制不回退）
 * @param raw 原始图片字节
 * @param options 预算入参（显式预算/provider 身份；缺省走全局 1MiB）
 */
export async function preprocessImageForSend(
  raw: Buffer,
  options?: PreprocessImageBudgetOptions,
): Promise<ImagePreprocessResult> {
  const targetBytes = resolvePreprocessTargetBytes(
    options?.imageTargetBytes,
    options?.providerIdentity,
  );
  return preprocessImageBuffer(sharp as unknown as SharpFactory, raw, targetBytes);
}
