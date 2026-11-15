import { MediaProbeError } from './probeTypes';
import {
  normalizeIvHex,
  readPlanAttribute,
  resolvePlanUri,
} from './segmentPlanShared';
import type { MediaKeyInfo } from './types';

/**
 * 从地址推导计划标题
 * @param url 清单地址
 * @returns 标题
 */
export const deriveHlsTitle = (url: string): string => {
  try {
    const name = new URL(url).pathname.split('/').pop() ?? '';
    return name.replace(/\.(m3u8|mpd)$/i, '') || 'media';
  } catch {
    return 'media';
  }
};

/**
 * 解析当前生效的密钥标签
 * @param line 标签行
 * @param url 清单地址
 * @returns 密钥，METHOD=NONE 时返回 null
 */
export const resolveHlsKey = (
  line: string,
  url: string,
): MediaKeyInfo | null => {
  const method = readPlanAttribute(line, 'METHOD').toUpperCase();
  if (!method || method === 'NONE') {
    return null;
  }
  if (method !== 'AES-128') {
    throw new MediaProbeError(
      'media-protected',
      '不支持 SAMPLE-AES 或 DRM 加密媒体流',
    );
  }
  const uri = readPlanAttribute(line, 'URI');
  if (!uri) {
    throw new MediaProbeError('media-parse', 'AES-128 密钥地址缺失');
  }
  const ivText = readPlanAttribute(line, 'IV');
  const iv = ivText ? normalizeIvHex(ivText) : undefined;
  if (ivText && !iv) {
    throw new MediaProbeError('media-parse', 'AES-128 初始向量不合法');
  }
  return iv
    ? { method: 'AES-128', uri: resolvePlanUri(url, uri), iv }
    : { method: 'AES-128', uri: resolvePlanUri(url, uri) };
};
