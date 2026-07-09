import type { FaviconFetchResult } from '../../../types/edge/faviconCache';

import {
  FAVICON_ALLOWED_MIME_TYPES,
  FAVICON_MAX_BYTE_SIZE,
} from './faviconConstants';

import { sanitizeSvg } from './svgSanitizer';

// info 兜底 MIME 类型
export const FALLBACK_MIME = 'image/png';

// info 判断是否为允许的 MIME 类型
export const isAllowedMime = (mimeType: string): boolean => {
  return (FAVICON_ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType);
};

// info 处理 data URL(直接拆分 + MIME 白名单校验)
export const processDataUrl = (dataUrl: string): FaviconFetchResult => {
  // info data URL 格式:data:[<mediatype>][;base64],<data>
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.+)$/);
  if (!match) {
    return {
      success: false,
      error: 'EDGE_FAVICON_PROCESS_FAILED: invalid data URL',
    };
  }

  const mimeType = match[1] || FALLBACK_MIME;
  const isBase64 = match[2] === ';base64';
  const encodedData = match[3];

  // info MIME 白名单校验(拒绝 text/html、application/javascript 等)
  if (!isAllowedMime(mimeType)) {
    return {
      success: false,
      error: 'EDGE_FAVICON_INVALID_CONTENT_TYPE',
    };
  }

  if (!isBase64) {
    // info URL 编码的 data,转 base64
    try {
      const decoded = decodeURIComponent(encodedData);
      const buffer = Buffer.from(decoded, 'utf8');

      if (buffer.length > FAVICON_MAX_BYTE_SIZE) {
        return { success: false, error: 'EDGE_FAVICON_OVERSIZE' };
      }

      // info SVG 类型需要净化
      if (mimeType === 'image/svg+xml') {
        const cleaned = sanitizeSvg(decoded);
        if (!cleaned) {
          return { success: false, error: 'EDGE_FAVICON_INVALID_CONTENT' };
        }
        const cleanedBuffer = Buffer.from(cleaned, 'utf8');
        return {
          success: true,
          mimeType,
          data: cleanedBuffer.toString('base64'),
          byteSize: cleanedBuffer.length,
        };
      }

      return {
        success: true,
        mimeType,
        data: buffer.toString('base64'),
        byteSize: buffer.length,
      };
    } catch {
      return { success: false, error: 'EDGE_FAVICON_PROCESS_FAILED: decode failed' };
    }
  }

  const buffer = Buffer.from(encodedData, 'base64');

  if (buffer.length > FAVICON_MAX_BYTE_SIZE) {
    return { success: false, error: 'EDGE_FAVICON_OVERSIZE' };
  }

  // info SVG 类型需要净化
  if (mimeType === 'image/svg+xml') {
    const svgText = buffer.toString('utf8');
    const cleaned = sanitizeSvg(svgText);
    if (!cleaned) {
      return { success: false, error: 'EDGE_FAVICON_INVALID_CONTENT' };
    }
    const cleanedBuffer = Buffer.from(cleaned, 'utf8');
    if (cleanedBuffer.length > FAVICON_MAX_BYTE_SIZE) {
      return { success: false, error: 'EDGE_FAVICON_OVERSIZE' };
    }
    return {
      success: true,
      mimeType,
      data: cleanedBuffer.toString('base64'),
      byteSize: cleanedBuffer.length,
    };
  }

  return {
    success: true,
    mimeType,
    data: encodedData,
    byteSize: buffer.length,
  };
};
