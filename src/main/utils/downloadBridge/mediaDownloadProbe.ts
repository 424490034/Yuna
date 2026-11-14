import {
  MediaProbeError,
  probeMediaManifest,
  type MediaProbeResult,
} from '../mediaDownload/probe';
import type { MediaDownloadLimits } from '../mediaDownload/types';
import { BridgeError } from './errors';
import { assertSafeDownloadUrl } from './security';
import { buildProbeHeaders } from './mediaDownloadModel';
import type {
  MediaDownloadRequest,
  MediaDownloaderOptions,
} from './mediaDownloadTypes';
import type { BridgeFailureReason } from './types';

/**
 * 创建媒体清单探查器
 * @param options 下载器参数
 * @param limits 限制配置
 * @returns 探查器
 */
export const createProbeRunner = (
  options: Pick<
    MediaDownloaderOptions,
    'probeManifest' | 'resolveHost' | 'allowPrivateHosts'
  >,
  limits: MediaDownloadLimits,
): ((request: MediaDownloadRequest, kind: 'hls' | 'dash') => Promise<MediaProbeResult>) => {
  const probe =
    options.probeManifest ??
    ((request: MediaDownloadRequest, kind: 'hls' | 'dash') =>
      probeMediaManifest(request.url, kind, {
        headers: buildProbeHeaders(request),
        limits: {
          manifestBytes: limits.manifestBytes,
          maxSegments: limits.maxSegments,
          requestTimeoutMs: limits.requestTimeoutMs,
          redirects: limits.redirects,
        },
        guardUrl: async (candidate: string) => {
          await assertSafeDownloadUrl(candidate, {
            resolveHost: options.resolveHost,
            allowPrivateHosts: options.allowPrivateHosts,
          });
        },
      }));

  return async (request, kind) => {
    try {
      return await probe(request, kind);
    } catch (error) {
      if (error instanceof MediaProbeError) {
        throw new BridgeError(
          error.reason as BridgeFailureReason,
          error.message,
          400,
        );
      }
      throw new BridgeError('media-network', '媒体清单检查失败', 400);
    }
  };
};
