import { DEFAULT_MEDIA_LIMITS } from './constants';
import { parseDashSegmentPlan } from './dashSegmentPlan';
import { parseHlsMediaPlan, selectHlsVariant } from './hlsSegmentPlan';
import {
  defaultFetcher,
  fetchManifest,
  getDefaultProbeGuard,
} from './probeFetch';
import type { MediaProbeFetcher } from './probeTypes';
import type { MediaDownloadKind, MediaDownloadPlan } from './types';

/** 媒体计划解析选项 */
export interface MediaPlanOptions {
  /** 附加请求头 */
  headers?: Record<string, string>;
  /** 限制配置 */
  limits?: Pick<
    typeof DEFAULT_MEDIA_LIMITS,
    'manifestBytes' | 'maxSegments' | 'requestTimeoutMs' | 'redirects'
  >;
  /** 地址安全校验 */
  guardUrl?: (url: string) => Promise<void>;
  /** 清单抓取器 */
  fetcher?: MediaProbeFetcher;
}

/**
 * 抓取并解析 HLS 计划
 * @param text 主清单文本
 * @param finalUrl 主清单最终地址
 * @param context 抓取上下文
 * @returns 下载计划
 */
const resolveHlsPlan = async (
  text: string,
  finalUrl: string,
  context: {
    headers: Record<string, string>;
    limits: typeof DEFAULT_MEDIA_LIMITS;
    guardUrl: (url: string) => Promise<void>;
    fetcher: MediaProbeFetcher;
  },
): Promise<MediaDownloadPlan> => {
  const variant = selectHlsVariant(text, finalUrl);
  if (!variant) {
    return parseHlsMediaPlan(text, finalUrl);
  }
  const videoManifest = await fetchManifest(variant.videoUrl, context);
  const plan = parseHlsMediaPlan(
    videoManifest.text,
    videoManifest.finalUrl,
    'video',
  );
  if (!variant.audioUrl) {
    return { ...plan, tracks: plan.tracks.map((track) => ({ ...track, role: 'combined' })) };
  }
  const audioManifest = await fetchManifest(variant.audioUrl, context);
  const audioPlan = parseHlsMediaPlan(
    audioManifest.text,
    audioManifest.finalUrl,
    'audio',
  );
  return {
    ...plan,
    durationMs: plan.durationMs || audioPlan.durationMs,
    tracks: [...plan.tracks, ...audioPlan.tracks],
  };
};

/**
 * 抓取媒体清单并解析分段计划
 * @param url 清单地址
 * @param kind 媒体类型
 * @param options 解析选项
 * @returns 分段下载计划
 */
export const resolveMediaPlan = async (
  url: string,
  kind: MediaDownloadKind,
  options: MediaPlanOptions = {},
): Promise<MediaDownloadPlan> => {
  const limits = { ...DEFAULT_MEDIA_LIMITS, ...options.limits };
  const context = {
    headers: options.headers ?? {},
    limits,
    guardUrl: options.guardUrl ?? getDefaultProbeGuard(),
    fetcher: options.fetcher ?? defaultFetcher,
  };
  const root = await fetchManifest(url, context);
  if (kind === 'dash') {
    return parseDashSegmentPlan(root.text, root.finalUrl);
  }
  return resolveHlsPlan(root.text, root.finalUrl, context);
};
