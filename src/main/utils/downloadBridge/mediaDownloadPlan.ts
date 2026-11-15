import { MediaProbeError } from '../mediaDownload/probeTypes';
import { resolveMediaPlan } from '../mediaDownload/mediaPlan';
import type { MediaDownloadLimits, MediaDownloadPlan } from '../mediaDownload/types';
import { BridgeError } from './errors';
import { assertSafeDownloadUrl } from './security';
import { buildProbeHeaders } from './mediaDownloadModel';
import type {
  MediaDownloadRequest,
  MediaDownloaderOptions,
} from './mediaDownloadTypes';
import type { BridgeFailureReason } from './types';

/**
 * 创建媒体分段计划解析器
 * @param options 下载器参数
 * @param limits 限制配置
 * @returns 计划解析器
 */
export const createPlanRunner = (
  options: Pick<
    MediaDownloaderOptions,
    'resolvePlan' | 'resolveHost' | 'allowPrivateHosts'
  >,
  limits: MediaDownloadLimits,
): ((
  request: MediaDownloadRequest,
  kind: 'hls' | 'dash',
) => Promise<MediaDownloadPlan>) => {
  const resolve =
    options.resolvePlan ??
    ((request: MediaDownloadRequest, kind: 'hls' | 'dash') =>
      resolveMediaPlan(request.url, kind, {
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
      return await resolve(request, kind);
    } catch (error) {
      if (error instanceof MediaProbeError) {
        throw new BridgeError(
          error.reason as BridgeFailureReason,
          error.message,
          400,
        );
      }
      throw new BridgeError('media-network', '媒体分段计划解析失败', 400);
    }
  };
};
