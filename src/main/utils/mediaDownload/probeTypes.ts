import type { MediaManifestInspection } from './manifestTypes';
import type { MediaDownloadLimits } from './types';

/** 探查失败原因 */
export type MediaProbeFailureReason =
  | 'media-protected'
  | 'media-unsupported'
  | 'media-limit'
  | 'media-invalid-request'
  | 'media-network'
  | 'media-parse';

/** 媒体探查错误 */
export class MediaProbeError extends Error {
  /** 失败原因 */
  readonly reason: MediaProbeFailureReason;

  constructor(reason: MediaProbeFailureReason, message: string) {
    super(message);
    this.name = 'MediaProbeError';
    this.reason = reason;
  }
}

/** 清单抓取结果 */
export interface MediaProbeText {
  /** 清单文本 */
  text: string;
  /** 最终地址 */
  finalUrl: string;
}

/** 清单抓取器 */
export type MediaProbeFetcher = (
  url: string,
  options: {
    headers: Record<string, string>;
    timeoutMs: number;
    maxBytes: number;
    redirects: number;
    guardUrl: (url: string) => Promise<void>;
  },
) => Promise<MediaProbeText>;

/** 探查选项 */
export interface MediaProbeOptions {
  /** 附加请求头 */
  headers?: Record<string, string>;
  /** 限制配置 */
  limits?: Pick<
    MediaDownloadLimits,
    'manifestBytes' | 'maxSegments' | 'requestTimeoutMs' | 'redirects'
  >;
  /** 地址安全校验 */
  guardUrl?: (url: string) => Promise<void>;
  /** 自定义抓取器 */
  fetcher?: MediaProbeFetcher;
}

/** 探查结果 */
export interface MediaProbeResult extends MediaManifestInspection {
  /** 最终清单地址 */
  finalUrl: string;
}
