import sharp from 'sharp';
import type { FaviconFetchResult } from '../../../types/edge/faviconCache';
import { FAVICON_MAX_BYTE_SIZE } from './faviconConstants';
import { FALLBACK_MIME, isAllowedMime } from './faviconDataUrlProcessor';
import { sanitizeSvg } from './svgSanitizer';

// info SVG 文件最大字节数(不压缩,仅校验大小)
const SVG_MAX_BYTES = 64 * 1024;

// info 压缩目标尺寸(超大图标的统一缩放尺寸)
const COMPRESS_TARGET_SIZE = 128;

// info JPEG 压缩质量
const JPEG_QUALITY = 80;

// info 根据 MIME 类型或 buffer 头推断实际格式
const detectMimeType = (buffer: Buffer, hintMimeType?: string): string => {
  // info 优先使用提示的 MIME 类型(若在白名单内)
  if (hintMimeType && isAllowedMime(hintMimeType)) {
    return hintMimeType;
  }

  // info 基于 buffer 魔数判断
  if (buffer.length >= 4) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return 'image/png';
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
      return 'image/gif';
    }
    if (
      buffer.length >= 12 &&
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return 'image/webp';
    }
    if (buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
      return 'image/x-icon';
    }
    if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
      return 'image/bmp';
    }
  }

  // info 检测 SVG 文本特征(扩大检测窗口到 4KB 提高命中率)
  const textPreview = buffer.slice(0, Math.min(4096, buffer.length)).toString('utf8');
  if (textPreview.includes('<svg') || textPreview.includes('<?xml')) {
    return 'image/svg+xml';
  }

  // info 兜底
  return hintMimeType || FALLBACK_MIME;
};

// info 判断是否为 SVG
const isSvg = (mimeType: string, buffer: Buffer): boolean => {
  if (mimeType === 'image/svg+xml') {
    return true;
  }

  const textPreview = buffer.slice(0, Math.min(4096, buffer.length)).toString('utf8');

  return textPreview.includes('<svg') || textPreview.includes('<?xml');
};

// info 处理 SVG(净化后存 base64)
const processSvg = (buffer: Buffer): FaviconFetchResult => {
  if (buffer.length > SVG_MAX_BYTES) {
    return {
      success: false,
      error: 'EDGE_FAVICON_OVERSIZE',
    };
  }

  // info 净化 SVG(移除脚本/事件/外部引用)
  const svgText = buffer.toString('utf8');
  const cleaned = sanitizeSvg(svgText);

  if (!cleaned) {
    return {
      success: false,
      error: 'EDGE_FAVICON_INVALID_CONTENT',
    };
  }

  const cleanedBuffer = Buffer.from(cleaned, 'utf8');

  // info 净化后再次校验大小
  if (cleanedBuffer.length > SVG_MAX_BYTES) {
    return {
      success: false,
      error: 'EDGE_FAVICON_OVERSIZE',
    };
  }

  return {
    success: true,
    mimeType: 'image/svg+xml',
    data: cleanedBuffer.toString('base64'),
    byteSize: cleanedBuffer.length,
  };
};

// info 处理位图(使用 sharp 解析、按需压缩)
const processBitmap = async (buffer: Buffer): Promise<FaviconFetchResult> => {
  try {
    const image = sharp(buffer, { animated: false });
    const metadata = await image.metadata();
    const width = metadata.width || 0;
    const height = metadata.height || 0;

    // info 若已小于上限且尺寸合理,直接编码 base64(不复用 image 实例)
    if (buffer.length <= FAVICON_MAX_BYTE_SIZE && width <= COMPRESS_TARGET_SIZE) {
      const mimeType = metadata.format === 'jpeg' ? 'image/jpeg' : `image/${metadata.format || 'png'}`;

      return {
        success: true,
        mimeType,
        data: buffer.toString('base64'),
        byteSize: buffer.length,
        width,
        height,
      };
    }

    // info 否则进行压缩处理(新建 sharp 实例避免流式污染)
    const resizedBuffer = await sharp(buffer, { animated: false })
      .resize({
        width: COMPRESS_TARGET_SIZE,
        height: COMPRESS_TARGET_SIZE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 9 })
      .toBuffer();

    // info 压缩后仍超限,二次压缩为 JPEG
    if (resizedBuffer.length > FAVICON_MAX_BYTE_SIZE) {
      const jpegBuffer = await sharp(buffer, { animated: false })
        .resize({
          width: COMPRESS_TARGET_SIZE,
          height: COMPRESS_TARGET_SIZE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: JPEG_QUALITY, progressive: true, mozjpeg: true })
        .toBuffer();

      if (jpegBuffer.length > FAVICON_MAX_BYTE_SIZE) {
        return {
          success: false,
          error: 'EDGE_FAVICON_OVERSIZE',
        };
      }

      return {
        success: true,
        mimeType: 'image/jpeg',
        data: jpegBuffer.toString('base64'),
        byteSize: jpegBuffer.length,
        width: COMPRESS_TARGET_SIZE,
        height: COMPRESS_TARGET_SIZE,
      };
    }

    return {
      success: true,
      mimeType: 'image/png',
      data: resizedBuffer.toString('base64'),
      byteSize: resizedBuffer.length,
      width: COMPRESS_TARGET_SIZE,
      height: COMPRESS_TARGET_SIZE,
    };
  } catch (error) {
    return {
      success: false,
      error: `EDGE_FAVICON_PROCESS_FAILED: ${(error as Error).message}`,
    };
  }
};

// info 处理 favicon buffer(主入口)
export const processFaviconBuffer = (params: {
  buffer: Buffer;
  mimeType?: string;
}): Promise<FaviconFetchResult> => {
  const { buffer, mimeType } = params;

  if (!buffer || buffer.length === 0) {
    return Promise.resolve({
      success: false,
      error: 'EDGE_FAVICON_PROCESS_FAILED: empty buffer',
    });
  }

  // info 拒绝明显超大的 buffer(>2MB,sharp 处理前兜底)
  if (buffer.length > 2 * 1024 * 1024) {
    return Promise.resolve({
      success: false,
      error: 'EDGE_FAVICON_OVERSIZE',
    });
  }

  const detectedMime = detectMimeType(buffer, mimeType);

  // info SVG 走单独净化路径
  if (isSvg(detectedMime, buffer)) {
    return Promise.resolve(processSvg(buffer));
  }

  return processBitmap(buffer);
};
