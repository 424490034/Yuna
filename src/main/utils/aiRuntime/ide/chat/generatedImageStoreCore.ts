/**
 * generatedImageStoreCore — 生成图片落盘纯核心。
 *
 * 口径：
 * - base64 / data URL 直接解码；格式只按文件头识别，不信任声明 MIME 与文件名；
 * - 落盘扩展名由识别结果决定，避免把 PNG 存成 .jpg；
 * - 单张图片有字节上限，超限或未知格式返回可读错误。
 */

import { sniffImageHeader, type ImageSourceKind } from './imageFormatCore';

/** 单张生成图片上限（字节） */
export const GENERATED_IMAGE_MAX_BYTES = 35 * 1024 * 1024;

/** 文件头读取长度 */
const SNIFF_BYTES = 1024;

/** 解析选项 */
export interface ParseGeneratedImageOptions {
  /** 字节上限 */
  maxBytes?: number;
}

/** 解析成功 */
export interface ParsedGeneratedImage {
  /** 是否成功 */
  ok: true;
  /** 图片字节 */
  data: Buffer;
  /** 文件头识别出的 MIME */
  mimeType: string;
  /** 来源类别 */
  kind: ImageSourceKind;
}

/** 解析失败类别 */
export type GeneratedImageParseErrorKind = 'empty' | 'unsupported-format' | 'too-large';

/** 解析失败 */
export interface GeneratedImageParseError {
  /** 是否成功 */
  ok: false;
  /** 失败类别 */
  kind: GeneratedImageParseErrorKind;
  /** 可读说明 */
  detail: string;
}

/** 解析结果 */
export type GeneratedImageParseResult = ParsedGeneratedImage | GeneratedImageParseError;

/** 已知图片扩展名（用于清理文件名里的旧扩展名） */
const KNOWN_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|heic|heif|bin)$/i;

/** 解析 data URL */
function decodeDataUrl(source: string): Buffer | null {
  const matched = /^data:[^;]+;base64,(.*)$/s.exec(source.trim());
  if (!matched) {
    return null;
  }
  return Buffer.from(matched[1], 'base64');
}

/** 判定是否为裸 base64 */
function isBase64Text(source: string): boolean {
  return /^[A-Za-z0-9+/=\s]+$/.test(source);
}

/**
 * 解析生成图片来源（data URL / 裸 base64）
 *
 * @param source 图片来源
 * @param options 解析选项
 * @returns 解析结果
 */
export function parseGeneratedImageSource(
  source: string,
  options: ParseGeneratedImageOptions = {},
): GeneratedImageParseResult {
  const trimmed = source.trim();
  if (!trimmed) {
    return { ok: false, kind: 'empty', detail: '生成图片数据为空' };
  }
  const data = decodeDataUrl(trimmed) ?? (isBase64Text(trimmed) ? Buffer.from(trimmed, 'base64') : null);
  if (!data) {
    return {
      ok: false,
      kind: 'unsupported-format',
      detail: '无法识别生成图片来源（需 base64、data URL 或可下载地址）',
    };
  }
  return sniffGeneratedImageBytes(data, options);
}

/**
 * 按文件头校验并识别图片字节
 *
 * @param data 图片字节
 * @param options 解析选项
 * @returns 解析结果
 */
export function sniffGeneratedImageBytes(
  data: Buffer,
  options: ParseGeneratedImageOptions = {},
): GeneratedImageParseResult {
  const maxBytes = options.maxBytes ?? GENERATED_IMAGE_MAX_BYTES;
  if (data.length === 0) {
    return { ok: false, kind: 'empty', detail: '生成图片数据为空' };
  }
  if (data.length > maxBytes) {
    return {
      ok: false,
      kind: 'too-large',
      detail: `生成图片 ${data.length} 字节超过上限 ${maxBytes} 字节`,
    };
  }
  const sniffed = sniffImageHeader(data.subarray(0, Math.min(SNIFF_BYTES, data.length)));
  if (!sniffed || sniffed.kind === 'pdf') {
    return {
      ok: false,
      kind: 'unsupported-format',
      detail: '生成图片格式无法识别（仅支持 PNG/JPEG/GIF/WebP/HEIC/HEIF/AVIF）',
    };
  }
  return { ok: true, data, mimeType: sniffed.mimeType, kind: sniffed.kind };
}

/**
 * MIME 转文件扩展名
 *
 * @param mimeType MIME
 * @returns 扩展名
 */
export function extensionForGeneratedImageMime(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('gif')) return 'gif';
  if (normalized.includes('avif')) return 'avif';
  if (normalized.includes('heic')) return 'heic';
  if (normalized.includes('heif')) return 'heif';
  return 'bin';
}

/**
 * 生成落盘文件名（扩展名按识别出的 MIME 决定）
 *
 * @param seed 名称种子
 * @param mimeType 文件头识别的 MIME
 * @returns 安全文件名
 */
export function buildGeneratedImageFileName(seed: string, mimeType: string): string {
  const printable = [...seed]
    .filter((char) => (char.codePointAt(0) ?? 0) >= 0x20)
    .join('');
  const base = printable
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(KNOWN_EXTENSION, '')
    .slice(0, 64);
  const safeBase = base || 'generated-image';
  return `${safeBase}.${extensionForGeneratedImageMime(mimeType)}`;
}
