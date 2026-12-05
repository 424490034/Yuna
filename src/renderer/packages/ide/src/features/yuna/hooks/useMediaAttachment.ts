/**
 * 消息媒体附件 hook：由媒体字段派生展示项，并按需签发图片预览地址。
 * 地址签发复用既有 token 端点（主进程二次校验，不可读时返回错误码而不抛错）。
 */

import { useMemo } from 'react';
import { useMediaPreviewToken, type MediaPreviewTokenState } from './useMediaPreviewToken';
import {
  buildMediaAttachmentItems,
  type MediaAttachmentItem,
  type MediaAttachmentSource,
} from '../utils/mediaAttachmentCore';

/** 由媒体字段派生的展示项（字段缺失为空数组，不产生空块） */
export function useMediaAttachmentItems(
  source: MediaAttachmentSource | undefined,
): MediaAttachmentItem[] {
  const mediaPath = source?.mediaPath;
  const displayTargets = source?.displayTargets;
  const width = source?.width;
  const height = source?.height;
  return useMemo(
    () => buildMediaAttachmentItems({ mediaPath, displayTargets, width, height }),
    [mediaPath, displayTargets, width, height],
  );
}

/** 附件预览状态：图片/音视频请求 token 以便内联或校验可读性，文件产物不发起请求 */
export function useMediaAttachmentPreview(item: MediaAttachmentItem): MediaPreviewTokenState {
  // info 文件产物仅以芯片 + 预览入口呈现，传空源使 hook 提前跳过请求
  const rel = item.kind === 'file' ? '' : item.path;
  return useMediaPreviewToken(rel, item.rootKey, 0);
}
