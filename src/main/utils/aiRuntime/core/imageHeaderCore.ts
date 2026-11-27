/**
 * imageHeaderCore — 图像头部尺寸与 WebP 魔数识别（不解码像素）。
 *
 * 口径：仅按容器头解析 PNG/JPEG 尺寸，供快路径判定与 decodeFailed 兜底使用；
 * 不识别的字节返回 undefined，由调用方按 MIME 提示处理。
 */

import type { ImageHeaderDimensions } from './imagePipelineTypes';

/** WebP 容器 RIFF 标识 */
const WEBP_MAGIC = 'RIFF';

/** 读取大端 16 位整数 */
function readUint16BE(buffer: Buffer, offset: number): number {
  return (buffer[offset] << 8) | buffer[offset + 1];
}

/** 读取大端 32 位整数（无符号） */
function readUint32BE(buffer: Buffer, offset: number): number {
  return (
    ((buffer[offset] << 24) | (buffer[offset + 1] << 16) | (buffer[offset + 2] << 8) | buffer[offset + 3]) >>> 0
  );
}

/** 解析 PNG 头尺寸（IHDR 块；魔数与块类型校验失败返回 undefined） */
function readPngHeaderDimensions(buffer: Buffer): ImageHeaderDimensions | undefined {
  if (buffer.length < 24) return undefined;
  if (
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47 ||
    buffer[4] !== 0x0d ||
    buffer[5] !== 0x0a ||
    buffer[6] !== 0x1a ||
    buffer[7] !== 0x0a
  ) {
    return undefined;
  }
  if (readUint32BE(buffer, 8) !== 13) return undefined;
  if (buffer[12] !== 0x49 || buffer[13] !== 0x48 || buffer[14] !== 0x44 || buffer[15] !== 0x52) return undefined;
  const width = readUint32BE(buffer, 16);
  const height = readUint32BE(buffer, 20);
  if (width === 0 || height === 0) return undefined;
  return { width, height, mimeType: 'image/png' };
}

/** JPEG SOF 标记判定（帧头段携带尺寸信息） */
function isJpegStartOfFrame(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

/** 解析 JPEG 头尺寸（扫描段队列直到 SOF；SOS/EOI 前未命中返回 undefined） */
function readJpegHeaderDimensions(buffer: Buffer): ImageHeaderDimensions | undefined {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
    if (offset >= buffer.length) return undefined;
    const marker = buffer[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) return undefined;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= buffer.length) return undefined;
    const segmentLength = readUint16BE(buffer, offset);
    if (segmentLength < 2) return undefined;
    if (isJpegStartOfFrame(marker)) {
      if (offset + 7 >= buffer.length) return undefined;
      const height = readUint16BE(buffer, offset + 3);
      const width = readUint16BE(buffer, offset + 5);
      if (width === 0 || height === 0) return undefined;
      return { width, height, mimeType: 'image/jpeg' };
    }
    offset += segmentLength;
  }
  return undefined;
}

/**
 * 不解码取头部声明的尺寸与格式（PNG/JPEG；其余字节返回 undefined）。
 * @param buffer 原始图片字节
 */
export function readImageHeaderDimensions(buffer: Buffer): ImageHeaderDimensions | undefined {
  return readPngHeaderDimensions(buffer) ?? readJpegHeaderDimensions(buffer);
}

/** 判定字节是否为 WebP（RIFF 容器 + WEBP 标识；供 excludeWebP 契约校验） */
export function isWebPBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === WEBP_MAGIC &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  );
}
