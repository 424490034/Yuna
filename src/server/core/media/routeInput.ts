import { MediaError } from './errors';
import type { MediaDownloadKind, MediaTaskStatus } from './types';

/** 合法任务状态 */
const MEDIA_STATUSES: readonly MediaTaskStatus[] = [
  'queued',
  'downloading',
  'paused',
  'merging',
  'completed',
  'failed',
  'cancelled',
];

/**
 * 读取媒体类型
 * @param value 原始值
 * @returns 媒体类型或 undefined
 */
export const readMediaKind = (
  value: unknown,
): MediaDownloadKind | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (value === 'hls' || value === 'dash') {
    return value;
  }
  throw new MediaError(400, 'MEDIA_INVALID_REQUEST', 'kind 仅支持 hls/dash');
};

/**
 * 读取任务标识
 * @param value 原始值
 * @returns 任务标识
 */
export const readMediaTaskId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[0-9a-zA-Z-]{1,64}$/.test(value)) {
    throw new MediaError(400, 'INVALID_MEDIA_ID', '媒体任务标识非法');
  }
  return value;
};

/**
 * 读取请求头对象
 * @param value 原始值
 * @returns 请求头或 undefined
 */
export const readMediaHeaders = (
  value: unknown,
): Record<string, string> | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new MediaError(400, 'MEDIA_INVALID_REQUEST', 'headers 必须为对象');
  }
  const headers: Record<string, string> = {};
  for (const [name, headerValue] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (typeof headerValue !== 'string') {
      throw new MediaError(
        400,
        'MEDIA_INVALID_REQUEST',
        'headers 的值必须为字符串',
      );
    }
    headers[name] = headerValue;
  }
  return headers;
};

/**
 * 读取 Cookie 列表
 * @param value 原始值
 * @returns Cookie 列表或 undefined
 */
export const readMediaCookies = (
  value: unknown,
): Array<{ name: string; value: string }> | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new MediaError(400, 'MEDIA_INVALID_REQUEST', 'cookies 必须为数组');
  }
  return value.map((item) => {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as { name?: unknown }).name !== 'string' ||
      typeof (item as { value?: unknown }).value !== 'string'
    ) {
      throw new MediaError(
        400,
        'MEDIA_INVALID_REQUEST',
        'cookies 元素必须包含字符串 name/value',
      );
    }
    return {
      name: (item as { name: string }).name,
      value: (item as { value: string }).value,
    };
  });
};

/**
 * 读取手动合并分片列表
 * @param value 原始值
 * @returns 分片列表
 */
export const readMediaMergeSegments = (value: unknown): string[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new MediaError(
      400,
      'MEDIA_MERGE_EMPTY',
      '请选择需要合并的分片',
    );
  }
  if (value.length > 1000) {
    throw new MediaError(400, 'MEDIA_MERGE_LIMIT', '分片数量超出限制');
  }
  return value.map((item) => {
    if (
      typeof item !== 'string' ||
      !item.trim() ||
      item.length > 1024 ||
      item.includes('\0')
    ) {
      throw new MediaError(
        400,
        'MEDIA_INVALID_REQUEST',
        '分片路径非法',
      );
    }
    return item.trim();
  });
};

/**
 * 读取手动合并输出文件名
 * @param value 原始值
 * @returns 输出文件名或 undefined
 */
export const readMediaMergeFilename = (
  value: unknown,
): string | undefined => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string' || value.length > 255) {
    throw new MediaError(400, 'MEDIA_INVALID_REQUEST', '输出文件名非法');
  }
  return value.trim();
};

/**
 * 读取查询整数
 * @param value 原始值
 * @param fallback 默认值
 * @param min 最小值
 * @param max 最大值
 * @returns 合法整数
 */
export const readMediaQueryInt = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number => {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new MediaError(400, 'MEDIA_INVALID_REQUEST', '查询参数非法');
  }
  return parsed;
};

/**
 * 读取状态筛选
 * @param value 原始值
 * @returns 状态筛选
 */
export const readMediaStatus = (
  value: unknown,
): MediaTaskStatus | 'all' => {
  if (value === undefined || value === 'all') {
    return 'all';
  }
  if (
    typeof value === 'string' &&
    MEDIA_STATUSES.includes(value as MediaTaskStatus)
  ) {
    return value as MediaTaskStatus;
  }
  throw new MediaError(400, 'MEDIA_INVALID_REQUEST', 'status 非法');
};
