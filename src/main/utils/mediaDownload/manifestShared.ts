import { MEDIA_DRM_KEYWORDS } from './constants';
import type {
  MediaDownloadKind,
} from './types';
import type { MediaManifestInspection } from './manifestTypes';

/**
 * 判断文本是否包含 DRM 关键字
 * @param text 清单文本
 * @returns 是否包含
 */
export const containsDrmKeyword = (text: string): boolean => {
  const lower = text.toLowerCase();
  return MEDIA_DRM_KEYWORDS.some((keyword) => lower.includes(keyword));
};

/**
 * 读取标签属性
 * @param line 标签行
 * @param name 属性名
 * @returns 属性值
 */
export const readAttribute = (line: string, name: string): string => {
  const quoted = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i').exec(line);
  if (quoted) {
    return quoted[1].trim();
  }
  const plain = new RegExp(`${name}\\s*=\\s*([^,\\s]+)`, 'i').exec(line);
  return plain ? plain[1].trim() : '';
};

/**
 * 创建空检查结果
 * @param kind 媒体类型
 * @returns 检查结果
 */
export const createInspection = (
  kind: MediaDownloadKind,
): MediaManifestInspection => ({
  kind,
  playlistType: 'unknown',
  segmentCount: 0,
  durationMs: 0,
  encrypted: false,
  drm: false,
  live: false,
  variantCount: 0,
  variants: [],
  urls: [],
});
