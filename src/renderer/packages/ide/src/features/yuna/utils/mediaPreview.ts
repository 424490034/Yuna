/**
 * 编辑器媒体预览判定（渲染层）。
 * 扩展名映射与主进程共用 `src/shared/mediaPreview`，避免两侧格式支持漂移。
 */

import {
  mediaExtensionOf,
  mediaMimeForPath,
  mediaPreviewKindFromPath,
  type MediaPreviewKind,
} from '../../../../../../../shared/mediaPreview';

export { mediaPreviewKindFromPath, mediaMimeForPath };
export type { MediaPreviewKind };

/** 是否为 SVG（SVG 支持图片/文本互切） */
export function isSvgPreviewPath(filePath: string): boolean {
  return mediaExtensionOf(filePath) === 'svg';
}

/** 是否为媒体预览路径 */
export function isMediaPreviewPath(filePath: string): boolean {
  return mediaPreviewKindFromPath(filePath) != null;
}

/** 媒体 tab 当前是否走预览（仅 SVG 切到文本后视为普通文本 tab） */
export function isMediaPreviewActive(tab: { filePath: string; mediaAsText?: boolean }): boolean {
  if (!isMediaPreviewPath(tab.filePath)) {
    return false;
  }
  return !(isSvgPreviewPath(tab.filePath) && tab.mediaAsText === true);
}
