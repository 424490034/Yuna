/**
 * imageWebpSupportCore — WebP 编码能力探测与回退提示。
 *
 * 口径：
 * - 运行环境是否可编码 WebP 由 sharp/libvips 的输出能力判定（buffer/file/stream 任一可用）；
 * - 不支持或单次编码失败时不产出 WebP，回退到 JPEG/PNG 原格式并给出可见提示；
 * - 探测只读格式能力，不做图像解码，避免副作用。
 */

import { createLazyRequire } from '@deepseek-ai/dsh-lazy-require';
import type sharp from 'sharp';
import type { WebpFallbackReason, WebpFormatProbe } from './imagePipelineTypes';

/** 延迟加载 sharp：能力探测前不初始化原生图像模块 */
const loadSharp = createLazyRequire<typeof sharp>('sharp', __filename);

/**
 * 判定探测结果是否具备 WebP 编码能力。
 * @param probe 格式能力探测（对应 sharp.format.webp）
 * @returns 是否可编码 WebP
 */
export function isWebpEncodingSupported(probe?: WebpFormatProbe): boolean {
  const output = probe?.output;
  return output?.buffer === true || output?.file === true || output?.stream === true;
}

/**
 * 读取当前运行环境的 WebP 编码能力。
 * @returns 是否可编码 WebP
 */
export function detectWebpEncodingSupport(): boolean {
  const format = (loadSharp() as unknown as { format?: { webp?: WebpFormatProbe } }).format;
  return isWebpEncodingSupported(format?.webp);
}

/**
 * 构造 WebP 回退提示文案。
 * @param reason 回退原因
 * @param fallbackMimeType 实际回退输出的 MIME
 * @returns 面向调用方的中文提示
 */
export function webpFallbackNotice(reason: WebpFallbackReason, fallbackMimeType: string): string {
  return reason === 'unsupported'
    ? `当前运行环境未启用 WebP 编码器，已回退 ${fallbackMimeType} 原格式输出`
    : `WebP 编码失败，已回退 ${fallbackMimeType} 原格式输出`;
}
