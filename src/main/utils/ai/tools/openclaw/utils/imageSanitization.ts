/**
 * 图片压缩/优化工具
 * 统一收敛到 aiRuntime 图片管线（A12 双阶梯管线 + 尽力交付占位语义）
 * 用于自动压缩过大的图片，避免 API 请求失败
 */

import { dynamicLogCreate } from '../../../../logger';
import { resizeImageToSide } from '../../../../aiRuntime/core/imagePipelineCore';

const log = dynamicLogCreate('ai-image-sanitize');

/**
 * 默认图片最大尺寸（像素）
 * Anthropic API 限制：超过 2000px 的图片可能失败
 */
export const DEFAULT_IMAGE_MAX_DIMENSION_PX = 2000;

/**
 * 默认图片最大字节数
 * Anthropic API 限制：超过 5MB 的图片会被拒绝
 */
export const DEFAULT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/**
 * 图片压缩质量步进
 */
export const IMAGE_REDUCE_QUALITY_STEPS = [90, 80, 70, 60, 50, 40, 30] as const;

/**
 * 图片压缩配置
 */
export interface ImageSanitizationLimits {
  maxDimensionPx?: number;
  maxBytes?: number;
}

/**
 * 图片元数据
 */
export interface ImageMetadata {
  width: number;
  height: number;
  format?: string;
}

/**
 * 从 base64 推断 MIME 类型
 */
export function inferMimeTypeFromBase64(base64: string): string | undefined {
  const trimmed = base64.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('/9j/')) {
    return 'image/jpeg';
  }
  if (trimmed.startsWith('iVBOR')) {
    return 'image/png';
  }
  if (trimmed.startsWith('R0lGOD')) {
    return 'image/gif';
  }
  if (trimmed.startsWith('UklGR')) {
    return 'image/webp';
  }
  return undefined;
}

/**
 * 格式化字节数
 */
export function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    return `${Math.max(0, Math.round(bytes))}B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)}KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
}

/**
 * 规范化 base64 字符串
 * 移除 data URL 前缀，处理空白字符
 */
export function canonicalizeBase64(base64: string): string | null {
  const trimmed = base64.trim();
  if (!trimmed) {
    return null;
  }

  // 移除 data URL 前缀
  const commaIndex = trimmed.indexOf(',');
  if (commaIndex !== -1) {
    return trimmed.slice(commaIndex + 1).replace(/\s/g, '');
  }

  // 移除空白字符
  return trimmed.replace(/\s/g, '');
}

/**
 * 构建图片压缩尺寸网格
 * 从最大尺寸开始，逐步减小
 */
export function buildImageResizeSideGrid(
  maxSide: number,
  startSide: number,
): number[] {
  const grid: number[] = [];
  let current = startSide;

  while (current >= 256) {
    grid.push(current);
    current = Math.floor(current * 0.8);
  }

  // 确保包含最小尺寸
  if (grid[grid.length - 1] !== 256) {
    grid.push(256);
  }

  return grid;
}

/**
 * 简单的图片尺寸检测（基于文件头）
 * 注意：这是一个简化实现，实际项目应考虑使用 sharp 等库
 */
export async function getImageMetadata(
  buffer: Buffer,
): Promise<ImageMetadata | null> {
  try {
    // PNG
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      return { width, height, format: 'png' };
    }

    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset < buffer.length - 4) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        if (marker === 0xc0 || marker === 0xc2) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          return { width, height, format: 'jpeg' };
        }
        const length = buffer.readUInt16BE(offset + 2);
        offset += 2 + length;
      }
    }

    // GIF
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
      const width = buffer.readUInt16LE(6);
      const height = buffer.readUInt16LE(8);
      return { width, height, format: 'gif' };
    }

    // WebP
    if (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      const width = buffer.readUInt16LE(26);
      const height = buffer.readUInt16LE(28);
      return { width, height, format: 'webp' };
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * 检查图片是否需要压缩
 */
export function needsImageResize(params: {
  buffer: Buffer;
  maxDimensionPx: number;
  maxBytes: number;
}): {
  overBytes: boolean;
  overDimensions: boolean;
  metadata: ImageMetadata | null;
} {
  const { buffer, maxDimensionPx, maxBytes } = params;
  const metadata = getImageMetadataSync(buffer);
  const overBytes = buffer.byteLength > maxBytes;

  let overDimensions = false;
  if (metadata) {
    overDimensions =
      metadata.width > maxDimensionPx || metadata.height > maxDimensionPx;
  }

  return { overBytes, overDimensions, metadata };
}

/**
 * 同步获取图片元数据
 */
function getImageMetadataSync(buffer: Buffer): ImageMetadata | null {
  try {
    // PNG
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      return { width, height, format: 'png' };
    }

    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset < buffer.length - 4) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        if (marker === 0xc0 || marker === 0xc2) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          return { width, height, format: 'jpeg' };
        }
        const length = buffer.readUInt16BE(offset + 2);
        offset += 2 + length;
      }
    }

    // GIF
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
      const width = buffer.readUInt16LE(6);
      const height = buffer.readUInt16LE(8);
      return { width, height, format: 'gif' };
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * 图片压缩结果
 */
export interface ImageResizeResult {
  buffer: Buffer;
  resized: boolean;
  width?: number;
  height?: number;
  originalWidth?: number;
  originalHeight?: number;
  originalBytes: number;
  outputBytes: number;
  outputFormat: string;
}

/**
 * 图片压缩函数（统一图片管线叶子编码面）：
 * 经 aiRuntime 统一图片管线的等比缩放 + JPEG 编码；解码/编码失败时
 * 保留原图原样返回（尽力交付，调用方按输出字节判定是否继续阶梯）。
 */
export async function resizeImageBuffer(params: {
  buffer: Buffer;
  maxSide: number;
  quality: number;
  withoutEnlargement?: boolean;
}): Promise<Buffer> {
  const { buffer, maxSide, quality, withoutEnlargement } = params;
  try {
    return await resizeImageToSide({ buffer, maxSide, quality, withoutEnlargement });
  } catch (err) {
    // info 解码失败保留原图（管线 decodeFailed 同语义），由调用方阶梯判定交付
    log.warn(
      `Image resize failed; keeping original bytes. maxSide=${maxSide}, quality=${quality}, error=${err instanceof Error ? err.message : String(err)}`,
    );
    return buffer;
  }
}

/**
 * 检查并压缩图片（如果需要）
 */
export async function sanitizeImageBuffer(params: {
  buffer: Buffer;
  maxDimensionPx?: number;
  maxBytes?: number;
  label?: string;
  fileName?: string;
}): Promise<ImageResizeResult> {
  const {
    buffer,
    maxDimensionPx = DEFAULT_IMAGE_MAX_DIMENSION_PX,
    maxBytes = DEFAULT_IMAGE_MAX_BYTES,
    label,
    fileName,
  } = params;

  const metadata = getImageMetadataSync(buffer);
  const originalBytes = buffer.byteLength;
  const overBytes = originalBytes > maxBytes;

  let overDimensions = false;
  if (metadata) {
    overDimensions =
      metadata.width > maxDimensionPx || metadata.height > maxDimensionPx;
  }

  // 不需要压缩
  if (!overBytes && !overDimensions) {
    return {
      buffer,
      resized: false,
      width: metadata?.width,
      height: metadata?.height,
      originalWidth: metadata?.width,
      originalHeight: metadata?.height,
      originalBytes,
      outputBytes: originalBytes,
      outputFormat: metadata?.format || 'unknown',
    };
  }

  // 需要压缩
  log.info(
    `Image needs resize: ${fileName || 'unknown'} ${formatBytesShort(originalBytes)} (${metadata?.width}x${metadata?.height})`,
    {
      label,
      fileName,
      overBytes,
      overDimensions,
      maxBytes,
      maxDimensionPx,
    },
  );

  // 尝试压缩
  const maxDim = metadata
    ? Math.max(metadata.width, metadata.height)
    : maxDimensionPx;
  const sideStart =
    maxDim > 0 ? Math.min(maxDimensionPx, maxDim) : maxDimensionPx;
  const sideGrid = buildImageResizeSideGrid(maxDimensionPx, sideStart);

  let smallest: { buffer: Buffer; size: number } | null = null;

  for (const side of sideGrid) {
    for (const quality of IMAGE_REDUCE_QUALITY_STEPS) {
      try {
        const out = await resizeImageBuffer({
          buffer,
          maxSide: side,
          quality,
          withoutEnlargement: true,
        });

        if (!smallest || out.byteLength < smallest.size) {
          smallest = { buffer: out, size: out.byteLength };
        }

        if (out.byteLength <= maxBytes) {
          const outMetadata = getImageMetadataSync(out);
          const byteReductionPct =
            originalBytes > 0
              ? Number(
                  (
                    ((originalBytes - out.byteLength) / originalBytes) *
                    100
                  ).toFixed(1),
                )
              : 0;

          log.info(
            `Image resized: ${fileName || 'unknown'} ${formatBytesShort(originalBytes)} -> ${formatBytesShort(out.byteLength)} (-${byteReductionPct}%)`,
            {
              label,
              fileName,
              sourceBytes: originalBytes,
              outputBytes: out.byteLength,
              outputQuality: quality,
              outputMaxSide: side,
              byteReductionPct,
            },
          );

          return {
            buffer: out,
            resized: true,
            width: outMetadata?.width,
            height: outMetadata?.height,
            originalWidth: metadata?.width,
            originalHeight: metadata?.height,
            originalBytes,
            outputBytes: out.byteLength,
            outputFormat: 'jpeg',
          };
        }
      } catch (err) {
        log.debug(`Resize attempt failed: side=${side}, quality=${quality}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // 无法压缩到目标大小
  const best = smallest?.buffer ?? buffer;

  log.warn(
    `Image resize failed to fit limits: ${fileName || 'unknown'} best=${formatBytesShort(best.byteLength)} limit=${formatBytesShort(maxBytes)}`,
    {
      label,
      fileName,
      sourceBytes: originalBytes,
      maxBytes,
      smallestCandidateBytes: best.byteLength,
    },
  );

  return {
    buffer: best,
    resized: smallest !== null,
    width: metadata?.width,
    height: metadata?.height,
    originalWidth: metadata?.width,
    originalHeight: metadata?.height,
    originalBytes,
    outputBytes: best.byteLength,
    outputFormat: metadata?.format || 'unknown',
  };
}

/**
 * 图片内容块类型
 */
export type ImageContentBlock = {
  type: 'image';
  data: string;
  mimeType: string;
};

/**
 * 文本内容块类型
 */
export type TextContentBlock = {
  type: 'text';
  text: string;
};

/**
 * 工具内容块类型
 */
export type ToolContentBlock = ImageContentBlock | TextContentBlock;

/**
 * 检查是否为图片块
 */
export function isImageBlock(block: unknown): block is ImageContentBlock {
  if (!block || typeof block !== 'object') {
    return false;
  }
  const rec = block as Record<string, unknown>;
  return (
    rec.type === 'image' &&
    typeof rec.data === 'string' &&
    typeof rec.mimeType === 'string'
  );
}

/**
 * 检查是否为文本块
 */
export function isTextBlock(block: unknown): block is TextContentBlock {
  if (!block || typeof block !== 'object') {
    return false;
  }
  const rec = block as Record<string, unknown>;
  return rec.type === 'text' && typeof rec.text === 'string';
}

/**
 * 清理并压缩内容块中的图片
 */
export async function sanitizeContentBlocksImages(
  blocks: ToolContentBlock[],
  label: string,
  opts: ImageSanitizationLimits = {},
): Promise<ToolContentBlock[]> {
  const maxDimensionPx = Math.max(
    opts.maxDimensionPx ?? DEFAULT_IMAGE_MAX_DIMENSION_PX,
    1,
  );
  const maxBytes = Math.max(opts.maxBytes ?? DEFAULT_IMAGE_MAX_BYTES, 1);
  const out: ToolContentBlock[] = [];

  for (const block of blocks) {
    if (!isImageBlock(block)) {
      out.push(block);
      continue;
    }

    const data = block.data.trim();
    if (!data) {
      out.push({
        type: 'text',
        text: `[${label}] omitted empty image payload`,
      });
      continue;
    }

    const canonicalData = canonicalizeBase64(data);
    if (!canonicalData) {
      out.push({
        type: 'text',
        text: `[${label}] omitted image payload: invalid base64`,
      });
      continue;
    }

    try {
      const buffer = Buffer.from(canonicalData, 'base64');
      const result = await sanitizeImageBuffer({
        buffer,
        maxDimensionPx,
        maxBytes,
        label,
      });

      out.push({
        ...block,
        data: result.buffer.toString('base64'),
        mimeType: result.resized ? 'image/jpeg' : block.mimeType,
      });
    } catch (err) {
      out.push({
        type: 'text',
        text: `[${label}] omitted image payload: ${String(err)}`,
      });
    }
  }

  return out;
}
