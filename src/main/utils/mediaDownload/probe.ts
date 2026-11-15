import { DEFAULT_MEDIA_LIMITS } from './constants';
import {
  inspectDashManifest,
  inspectHlsManifest,
} from './manifest';
import type {
  MediaManifestInspection,
  MediaManifestVariant,
} from './manifestTypes';
import {
  defaultFetcher,
  fetchManifest,
  getDefaultProbeGuard,
} from './probeFetch';
import {
  MediaProbeError,
  type MediaProbeOptions,
  type MediaProbeResult,
} from './probeTypes';
import type { MediaDownloadKind } from './types';

export { MediaProbeError } from './probeTypes';
export type {
  MediaProbeFetcher,
  MediaProbeOptions,
  MediaProbeResult,
} from './probeTypes';

/** 最大变体数量 */
const MAX_VARIANTS = 200;

/**
 * 选择码率最高的变体
 * @param variants 变体列表
 * @returns 变体
 */
const pickVariant = (
  variants: MediaManifestVariant[],
): MediaManifestVariant | null => {
  if (variants.length === 0) {
    return null;
  }
  return [...variants].sort(
    (left, right) => right.bandwidth - left.bandwidth,
  )[0];
};

/**
 * 合并主清单与媒体清单检查结果
 * @param master 主清单结果
 * @param media 媒体清单结果
 * @returns 合并结果
 */
const mergeHlsInspection = (
  master: MediaManifestInspection,
  media: MediaManifestInspection,
): MediaManifestInspection => ({
  ...master,
  segmentCount: media.segmentCount,
  durationMs: media.durationMs || master.durationMs,
  encrypted: master.encrypted || media.encrypted,
  drm: master.drm || media.drm,
  live: media.live,
  urls: [...master.urls, ...media.urls],
});

/**
 * 逐个校验清单地址的主机安全
 * @param urls 地址列表
 * @param baseUrl 基准地址
 * @param guardUrl 安全校验
 */
const guardManifestUrls = async (
  urls: string[],
  baseUrl: string,
  guardUrl: (url: string) => Promise<void>,
): Promise<void> => {
  const checkedHosts = new Map<string, Promise<void>>();
  for (const rawUrl of urls) {
    let absolute: string;
    try {
      absolute = new URL(rawUrl, baseUrl).toString();
    } catch {
      throw new MediaProbeError('media-invalid-request', '媒体分片地址不合法');
    }
    const hostname = new URL(absolute).hostname;
    if (!checkedHosts.has(hostname)) {
      checkedHosts.set(hostname, guardUrl(absolute));
    }
    await checkedHosts.get(hostname);
  }
};

/**
 * 探查媒体清单的安全性与规模
 * @param url 清单地址
 * @param kind 媒体类型
 * @param options 探查选项
 * @returns 探查结果
 */
export const probeMediaManifest = async (
  url: string,
  kind: MediaDownloadKind,
  options: MediaProbeOptions = {},
): Promise<MediaProbeResult> => {
  const limits = {
    ...DEFAULT_MEDIA_LIMITS,
    ...options.limits,
  };
  const context = {
    headers: options.headers ?? {},
    limits,
    guardUrl: options.guardUrl ?? getDefaultProbeGuard(),
    fetcher: options.fetcher ?? defaultFetcher,
  };

  const root = await fetchManifest(url, {
    headers: context.headers,
    limits: context.limits,
    guardUrl: context.guardUrl,
    fetcher: context.fetcher,
  });
  let inspection =
    kind === 'dash'
      ? inspectDashManifest(root.text)
      : inspectHlsManifest(root.text);
  if (inspection.playlistType === 'unknown') {
    throw new MediaProbeError('media-parse', '媒体清单格式无法识别');
  }
  if (inspection.variantCount > MAX_VARIANTS) {
    throw new MediaProbeError('media-limit', '媒体变体数量超出限制');
  }

  let finalUrl = root.finalUrl;
  if (kind === 'hls' && inspection.variantCount > 0) {
    const variant = pickVariant(inspection.variants);
    if (variant) {
      let variantUrl: string;
      try {
        variantUrl = new URL(variant.url, root.finalUrl).toString();
      } catch {
        throw new MediaProbeError('media-invalid-request', '媒体变体地址不合法');
      }
      const media = await fetchManifest(variantUrl, {
        headers: context.headers,
        limits: context.limits,
        guardUrl: context.guardUrl,
        fetcher: context.fetcher,
      });
      const mediaInspection = inspectHlsManifest(media.text);
      if (mediaInspection.playlistType === 'unknown') {
        throw new MediaProbeError('media-parse', '媒体子清单格式无法识别');
      }
      inspection = mergeHlsInspection(inspection, mediaInspection);
      finalUrl = media.finalUrl;
    }
  }

  if (inspection.drm) {
    throw new MediaProbeError('media-protected', '不支持 DRM 或加密媒体流');
  }
  if (inspection.live) {
    throw new MediaProbeError('media-unsupported', '暂不支持下载直播媒体清单');
  }
  if (
    inspection.segmentCount > limits.maxSegments ||
    inspection.variantCount > limits.maxSegments
  ) {
    throw new MediaProbeError('media-limit', '媒体分片数量超出限制');
  }
  await guardManifestUrls(inspection.urls, finalUrl, context.guardUrl);

  return { ...inspection, finalUrl };
};
