import type { MediaDownloadKind } from './types';

/** 清单变体信息 */
export interface MediaManifestVariant {
  /** 变体地址 */
  url: string;
  /** 码率 */
  bandwidth: number;
  /** 分辨率 */
  resolution: string;
}

/** 清单检查结果 */
export interface MediaManifestInspection {
  /** 媒体类型 */
  kind: MediaDownloadKind;
  /** 清单类型 */
  playlistType: 'master' | 'media' | 'unknown';
  /** 分片总数 */
  segmentCount: number;
  /** 预计时长（毫秒） */
  durationMs: number;
  /** 是否加密 */
  encrypted: boolean;
  /** 是否包含不可处理的 DRM */
  drm: boolean;
  /** 是否为直播清单 */
  live: boolean;
  /** 变体数量 */
  variantCount: number;
  /** 变体列表 */
  variants: MediaManifestVariant[];
  /** 待校验的绝对或相对地址 */
  urls: string[];
}
