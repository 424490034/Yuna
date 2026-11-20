/**
 * imageFormatCore — 图像/PDF 文件头识别纯核心（AG4）。
 *
 * 口径：只按文件头字节判定，不依赖扩展名；识别结果区分直接可内联位图、
 * 需要外部解码的 HEIF（HEIC/HEIF/AVIF）以及 PDF 文档。
 */

/** 可直接作为多模态内联的位图 MIME 集合 */
const INLINE_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

/** HEIF 容器内的静图 MIME 集合 */
const HEIF_IMAGE_MIME_TYPES = new Set(['image/heic', 'image/heif', 'image/avif']);

/** PDF 文档 MIME */
export const PDF_DOCUMENT_MIME = 'application/pdf';

/** 文件头识别出的来源类别 */
export type ImageSourceKind = 'raster' | 'heif' | 'pdf';

/** 文件头识别结果 */
export interface SniffedImageHeader {
  /** 来源类别 */
  kind: ImageSourceKind;
  /** 规范 MIME 类型 */
  mimeType: string;
}

/** HEIF 主品牌/兼容品牌 → MIME */
const HEIF_BRAND_MIME_TYPES: Readonly<Record<string, string>> = {
  heic: 'image/heic',
  heix: 'image/heic',
  heim: 'image/heic',
  heis: 'image/heic',
  hevc: 'image/heic',
  hevx: 'image/heic',
  avif: 'image/avif',
  avis: 'image/avif',
  mif1: 'image/heif',
  msf1: 'image/heif',
};

/** 读取 4 字节 ASCII 标识（长度不足返回空串） */
function asciiAt(header: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > header.length) {
    return '';
  }
  let text = '';
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(header[offset + index] ?? 0);
  }
  return text;
}

/** 判定前缀字节是否一致 */
function startsWithBytes(header: Uint8Array, bytes: readonly number[]): boolean {
  if (header.length < bytes.length) {
    return false;
  }
  return bytes.every((value, index) => header[index] === value);
}

/** 判定 PNG 签名 */
function isPng(header: Uint8Array): boolean {
  return startsWithBytes(header, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
}

/** 判定 JPEG 头部 */
function isJpeg(header: Uint8Array): boolean {
  return startsWithBytes(header, [0xff, 0xd8, 0xff]);
}

/** 判定 GIF87a/GIF89a 头 */
function isGif(header: Uint8Array): boolean {
  const signature = asciiAt(header, 0, 6);
  return signature === 'GIF87a' || signature === 'GIF89a';
}

/** 判定 WebP（RIFF 容器 + WEBP 标识） */
function isWebp(header: Uint8Array): boolean {
  return asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 4) === 'WEBP';
}

/** 判定 PDF 头（规范允许前导字节，扫描有界前缀） */
function isPdf(header: Uint8Array): boolean {
  const limit = Math.min(header.length, 1024) - 5;
  for (let index = 0; index <= limit; index += 1) {
    if (asciiAt(header, index, 5) === '%PDF-') {
      return true;
    }
  }
  return false;
}

/**
 * 从 ISO BMFF 的 ftyp 品牌解析 HEIF 静图 MIME。
 * @param header 文件头字节
 * @returns HEIF MIME；非 HEIF 返回 null
 */
export function parseHeifImageMimeType(header: Uint8Array): string | null {
  if (asciiAt(header, 4, 4) !== 'ftyp' || header.length < 16) {
    return null;
  }
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const boxEnd = Math.min(view.getUint32(0, false), header.length);
  let generic: string | null = null;
  // 主品牌在 8 字节处，兼容品牌从 16 字节起（跳过 minor version）
  for (let offset = 8; offset + 4 <= boxEnd; offset += offset === 8 ? 8 : 4) {
    const mimeType = HEIF_BRAND_MIME_TYPES[asciiAt(header, offset, 4)];
    if (mimeType === 'image/heif') {
      generic ??= mimeType;
    } else if (mimeType) {
      return mimeType;
    }
  }
  return generic;
}

/**
 * 按文件头识别图像/PDF 来源。
 * @param header 文件头字节（建议至少 1KB）
 * @returns 识别结果；未知字节返回 null
 */
export function sniffImageHeader(header: Uint8Array): SniffedImageHeader | null {
  if (!header || header.length === 0) {
    return null;
  }
  if (isPng(header)) {
    return { kind: 'raster', mimeType: 'image/png' };
  }
  if (isJpeg(header)) {
    return { kind: 'raster', mimeType: 'image/jpeg' };
  }
  if (isGif(header)) {
    return { kind: 'raster', mimeType: 'image/gif' };
  }
  if (isWebp(header)) {
    return { kind: 'raster', mimeType: 'image/webp' };
  }
  const heifMimeType = parseHeifImageMimeType(header);
  if (heifMimeType) {
    return { kind: 'heif', mimeType: heifMimeType };
  }
  if (isPdf(header)) {
    return { kind: 'pdf', mimeType: PDF_DOCUMENT_MIME };
  }
  return null;
}

/**
 * 判定 MIME 是否 HEIF 静图（需外部解码）。
 * @param mimeType MIME 类型
 */
export function isHeifImageMime(mimeType: string): boolean {
  return HEIF_IMAGE_MIME_TYPES.has(mimeType.toLowerCase());
}

/**
 * 判定 MIME 是否可直接内联的位图。
 * @param mimeType MIME 类型
 */
export function isDirectlyInlineableImageMime(mimeType: string): boolean {
  return INLINE_IMAGE_MIME_TYPES.has(mimeType.toLowerCase());
}
