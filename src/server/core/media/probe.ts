import { resolveMediaPlan } from '../../../main/utils/mediaDownload/mediaPlan';
import { probeMediaManifest } from '../../../main/utils/mediaDownload/probe';
import type { MediaProbeFetcher } from '../../../main/utils/mediaDownload/probeTypes';
import { MediaProbeError } from '../../../main/utils/mediaDownload/probeTypes';
import {
  assertSafeDownloadUrl,
  isPrivateHostname,
} from '../../../main/utils/downloadBridge/urlPolicy';
import { MediaError } from './errors';
import type {
  MediaDownloadKind,
  MediaDownloadPlan,
  MediaLimits,
  MediaProbeSummary,
} from './types';

/** 探测上下文 */
export interface MediaProbeContext {
  /** 请求头 */
  headers: Record<string, string>;
  /** 下载限制 */
  limits: MediaLimits;
  /** 清单抓取器 */
  fetcher?: unknown;
  /** 是否允许私网地址 */
  allowPrivateHosts?: boolean;
}

/** 地址校验选项 */
export interface MediaUrlGuardOptions {
  /** 是否允许私网地址 */
  allowPrivateHosts?: boolean;
  /** 主机解析函数 */
  resolveHost?: (hostname: string) => Promise<string[]>;
}

/**
 * 提取探测所需的限制子集
 * @param limits 完整限制
 * @returns 探测限制
 */
const toProbeLimits = (limits: MediaLimits) => ({
  manifestBytes: limits.manifestBytes,
  maxSegments: limits.maxSegments,
  requestTimeoutMs: limits.requestTimeoutMs,
  redirects: limits.redirects,
});

/**
 * 创建清单地址安全校验
 * @param allowPrivateHosts 是否允许私网
 * @returns 校验函数
 */
export const createProbeGuard = (
  allowPrivateHosts = false,
): ((url: string) => Promise<void>) => async (url: string) => {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new MediaProbeError(
      'media-invalid-request',
      '媒体地址仅支持 HTTP/HTTPS',
    );
  }
  if (!allowPrivateHosts && isPrivateHostname(parsed.hostname)) {
    throw new MediaProbeError('media-invalid-request', '拒绝访问私网地址');
  }
};

/**
 * 将探测错误转为媒体业务错误
 * @param error 原始异常
 * @returns 媒体业务错误
 */
export const mapProbeError = (error: unknown): MediaError => {
  if (error instanceof MediaError) {
    return error;
  }
  if (error instanceof MediaProbeError) {
    if (error.reason === 'media-protected') {
      return new MediaError(400, 'MEDIA_DRM_PROTECTED', error.message, error.reason);
    }
    if (error.reason === 'media-unsupported') {
      return new MediaError(400, 'MEDIA_UNSUPPORTED', error.message, error.reason);
    }
    if (error.reason === 'media-limit') {
      return new MediaError(400, 'MEDIA_LIMIT', error.message, error.reason);
    }
    if (error.reason === 'media-invalid-request') {
      return new MediaError(400, 'MEDIA_INVALID_REQUEST', error.message, error.reason);
    }
    if (error.reason === 'media-parse') {
      return new MediaError(400, 'MEDIA_PARSE', error.message, error.reason);
    }
    return new MediaError(502, 'MEDIA_NETWORK', error.message, 'media-network');
  }
  return new MediaError(
    502,
    'MEDIA_NETWORK',
    error instanceof Error ? error.message : '媒体网络请求失败',
    'media-network',
  );
};

/**
 * 校验媒体入口地址
 * @param rawUrl 原始地址
 * @param options 校验选项
 * @returns 解析后的地址
 */
export const assertSafeMediaUrl = async (
  rawUrl: string,
  options: MediaUrlGuardOptions = {},
): Promise<URL> => {
  let preliminary: URL;
  try {
    preliminary = new URL(rawUrl);
  } catch {
    throw new MediaError(
      400,
      'MEDIA_INVALID_REQUEST',
      '媒体地址无法解析',
      'media-invalid-request',
    );
  }
  if (
    preliminary.protocol !== 'http:' &&
    preliminary.protocol !== 'https:'
  ) {
    throw new MediaError(
      400,
      'MEDIA_INVALID_REQUEST',
      '媒体地址仅支持 HTTP/HTTPS',
      'media-invalid-request',
    );
  }
  let url: URL;
  try {
    url = await assertSafeDownloadUrl(rawUrl, {
      resolveHost: options.resolveHost,
      allowPrivateHosts: options.allowPrivateHosts,
    });
  } catch (error) {
    const statusCode =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? Number((error as { statusCode: unknown }).statusCode)
        : 400;
    const message =
      error instanceof Error ? error.message : '媒体地址校验失败';
    if (statusCode === 403) {
      throw new MediaError(
        403,
        'MEDIA_PRIVATE_HOST',
        message,
        'media-invalid-request',
      );
    }
    throw new MediaError(
      400,
      'MEDIA_INVALID_REQUEST',
      message,
      'media-invalid-request',
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new MediaError(
      400,
      'MEDIA_INVALID_REQUEST',
      '媒体地址仅支持 HTTP/HTTPS',
      'media-invalid-request',
    );
  }
  return url;
};

/**
 * 探测媒体清单
 * @param url 清单地址
 * @param kind 媒体类型
 * @param context 探测上下文
 * @returns 探测摘要
 */
export const probeHeadlessMedia = async (
  url: string,
  kind: MediaDownloadKind,
  context: MediaProbeContext,
): Promise<MediaProbeSummary> => {
  try {
    const result = await probeMediaManifest(url, kind, {
      headers: context.headers,
      limits: toProbeLimits(context.limits),
      guardUrl: createProbeGuard(context.allowPrivateHosts),
      ...(context.fetcher
        ? { fetcher: context.fetcher as MediaProbeFetcher }
        : {}),
    });
    return {
      kind: result.kind,
      playlistType: result.playlistType,
      segmentCount: result.segmentCount,
      durationMs: result.durationMs,
      encrypted: result.encrypted,
      drm: result.drm,
      live: result.live,
      variantCount: result.variantCount,
      finalUrl: result.finalUrl,
    };
  } catch (error) {
    throw mapProbeError(error);
  }
};

/**
 * 解析媒体分片计划
 * @param url 清单地址
 * @param kind 媒体类型
 * @param context 探测上下文
 * @returns 分片计划
 */
export const resolveHeadlessPlan = async (
  url: string,
  kind: MediaDownloadKind,
  context: MediaProbeContext,
): Promise<MediaDownloadPlan> => {
  try {
    return await resolveMediaPlan(url, kind, {
      headers: context.headers,
      limits: toProbeLimits(context.limits),
      guardUrl: createProbeGuard(context.allowPrivateHosts),
      ...(context.fetcher
        ? { fetcher: context.fetcher as MediaProbeFetcher }
        : {}),
    });
  } catch (error) {
    throw mapProbeError(error);
  }
};
