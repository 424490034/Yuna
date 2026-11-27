/**
 * imageDecodeProbeService — 图片解码完整性探针
 * 先按文件头核对声明格式与 JPEG EOI，再做一次有界全量解码；
 * 任何失败都返回可分类原因，供读取链路给出明确错误而非静默内联损坏图片。
 */

import sharp from 'sharp';

import { sniffImageHeader } from './imageFormatCore';
import { isJpegStreamComplete } from './imageJpegStreamCore';

/** 探针默认字节上限（解码前拦截异常大载荷） */
const PROBE_MAX_BYTES = 64 * 1024 * 1024;

/** 探针默认解码超时 */
const PROBE_TIMEOUT_MS = 10_000;

/** 全量解码的输出边长（只用于触发解码，不保留像素数据） */
const PROBE_EDGE_PX = 1;

/** 探针失败类别 */
export type ImageDecodeFailureKind =
  | 'empty'
  | 'too_large'
  | 'unrecognized'
  | 'format_mismatch'
  | 'truncated_jpeg'
  | 'timeout'
  | 'decode_failed';

/** 探针入参 */
export interface ImageDecodeProbeOptions {
  /** 原始图片字节 */
  bytes: Buffer;
  /** 调用方声明的 MIME（可选；给出时与文件头不一致即拒绝） */
  declaredMimeType?: string;
  /** 解码超时（毫秒） */
  timeoutMs?: number;
  /** 字节上限（字节） */
  maxBytes?: number;
}

/** 探针结果 */
export type ImageDecodeProbeResult =
  | {
      ok: true;
      /** 文件头识别出的规范 MIME */
      mimeType: string;
      /** 解码器给出的格式名 */
      format: string;
      /** 像素宽 */
      width: number;
      /** 像素高 */
      height: number;
    }
  | {
      ok: false;
      /** 失败类别 */
      kind: ImageDecodeFailureKind;
      /** 可读失败原因 */
      reason: string;
    };

/** 解码超时错误（与普通解码错误区分） */
class DecodeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`解码超时（>${timeoutMs}ms）`);
    this.name = 'DecodeTimeoutError';
  }
}

/** 归一 MIME：去掉参数并统一 jpg 别名 */
function normalizeMimeType(value: string): string {
  const base = value.split(';')[0]?.trim().toLowerCase() ?? '';
  return base === 'image/jpg' ? 'image/jpeg' : base;
}

/**
 * 给解码操作加超时上限（耗时操作超时后调用方立即收尾）。
 * @param operation 解码 Promise
 * @param timeoutMs 超时毫秒
 * @returns 解码结果
 */
async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DecodeTimeoutError(timeoutMs)), timeoutMs);
    (timer as { unref?: () => void }).unref?.();
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/** 错误转可读原因 */
function errorReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 解码完整性探针：格式核对 → JPEG EOI → 元数据 → 有界全量解码。
 * @param options 探针入参
 * @returns 探针结果
 */
export async function probeImageDecode(
  options: ImageDecodeProbeOptions,
): Promise<ImageDecodeProbeResult> {
  const bytes = options.bytes;
  const maxBytes = options.maxBytes ?? PROBE_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  if (bytes.length === 0) {
    return { ok: false, kind: 'empty', reason: '空文件（0 字节）' };
  }
  if (bytes.length > maxBytes) {
    return { ok: false, kind: 'too_large', reason: `载荷过大（${bytes.length} 字节 > ${maxBytes}）` };
  }
  const sniffed = sniffImageHeader(bytes);
  if (!sniffed) {
    return { ok: false, kind: 'unrecognized', reason: '无法识别的图片文件头' };
  }
  const declared = options.declaredMimeType ? normalizeMimeType(options.declaredMimeType) : '';
  if (declared && declared !== normalizeMimeType(sniffed.mimeType)) {
    return {
      ok: false,
      kind: 'format_mismatch',
      reason: `声明格式 ${declared} 与文件头 ${sniffed.mimeType} 不一致`,
    };
  }
  // info 截断 JPEG 可能被宽松解码器补行渲染，必须按 EOI 结构单独拒绝
  if (normalizeMimeType(sniffed.mimeType) === 'image/jpeg' && !isJpegStreamComplete(bytes)) {
    return { ok: false, kind: 'truncated_jpeg', reason: 'JPEG 码流未抵达 EOI 标记（文件截断）' };
  }
  try {
    const meta = await withTimeout(sharp(bytes).metadata(), timeoutMs);
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (width <= 0 || height <= 0) {
      return { ok: false, kind: 'decode_failed', reason: '解码器未给出有效尺寸' };
    }
    // info 缩放 1x1 强制走完整解码，捕获码流中部空洞；不保留像素输出
    await withTimeout(
      sharp(bytes).resize(PROBE_EDGE_PX, PROBE_EDGE_PX).raw().toBuffer(),
      timeoutMs,
    );
    return {
      ok: true,
      mimeType: sniffed.mimeType,
      format: (meta.format ?? '').toLowerCase(),
      width,
      height,
    };
  } catch (error) {
    if (error instanceof DecodeTimeoutError) {
      return { ok: false, kind: 'timeout', reason: error.message };
    }
    return { ok: false, kind: 'decode_failed', reason: errorReason(error) };
  }
}
