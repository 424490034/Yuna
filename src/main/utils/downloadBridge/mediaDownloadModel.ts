import fs from 'node:fs';
import path from 'node:path';
import { sanitizeFilename } from './security';
import type { DownloadMediaInfo } from './types';
import type {
  MediaDownloadRequest,
  MediaDownloadStatus,
  MediaDownloadTask,
} from './mediaDownloadTypes';

/** 合法的媒体类型 */
const MEDIA_EXTENSIONS: Record<'hls' | 'dash', string> = {
  hls: '.m3u8',
  dash: '.mpd',
};

/** 输出扩展名 */
const OUTPUT_EXTENSION = '.mp4';

/** 请求头最大数量 */
const MAX_HEADERS = 8;

/** 默认可透传请求头 */
const SAFE_HEADER_PATTERN = /^(accept|accept-language|origin|range|cookie)$/;

/** 默认完成任务保留时长 */
export const DEFAULT_TASK_TTL_MS = 60 * 60 * 1000;

/** 默认最多保留完成任务数 */
export const DEFAULT_MAX_FINISHED_TASKS = 30;

/** 需要音频转码回退的输出错误 */
const AUDIO_FALLBACK_PATTERN =
  /codec not currently supported in container|could not find tag for codec|audio codec .* not supported/i;

/**
 * 判断任务是否已结束
 * @param status 状态
 * @returns 是否结束
 */
export const isTerminal = (status: MediaDownloadStatus): boolean =>
  status === 'completed' || status === 'failed' || status === 'cancelled';

/**
 * 推断媒体类型
 * @param url 清单地址
 * @param media 媒体信息
 * @returns 媒体类型
 */
export const resolveMediaKind = (
  url: URL,
  media: DownloadMediaInfo | undefined,
): 'hls' | 'dash' => {
  if (media?.kind === 'hls' || media?.kind === 'dash') {
    return media.kind;
  }
  return url.pathname.toLowerCase().endsWith(MEDIA_EXTENSIONS.dash)
    ? 'dash'
    : 'hls';
};

/**
 * 构造输出文件名
 * @param filename 建议文件名
 * @param url 清单地址
 * @returns 输出文件名
 */
export const resolveOutputFilename = (
  filename: string | undefined,
  url: URL,
): string => {
  const sanitized = sanitizeFilename(filename);
  const fallback = path.basename(url.pathname) || 'media';
  const base = (sanitized || fallback)
    .replace(/\.(m3u8|mpd)$/i, '')
    .replace(/\.(mp4|mkv|ts)$/i, '');
  return `${base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 180) || 'media'}${OUTPUT_EXTENSION}`;
};

/**
 * 选择不冲突的输出路径
 * @param dir 输出目录
 * @param filename 文件名
 * @param reserved 预留路径
 * @returns 输出路径
 */
export const resolveOutputPath = (
  dir: string,
  filename: string,
  reserved: Set<string>,
): string => {
  const extension = path.extname(filename);
  const base = filename.slice(0, filename.length - extension.length);
  let candidate = path.join(dir, filename);
  let index = 1;
  while (fs.existsSync(candidate) || reserved.has(candidate)) {
    candidate = path.join(dir, `${base} (${index})${extension}`);
    index += 1;
  }
  return candidate;
};

/**
 * 收集可透传请求头
 * @param request 请求
 * @returns 请求头对象
 */
export const collectSafeHeaders = (
  request: MediaDownloadRequest,
): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    const normalized = name.toLowerCase();
    if (!SAFE_HEADER_PATTERN.test(normalized) || !value) {
      continue;
    }
    if (value.length > 1024 || /[\r\n]/.test(value)) {
      continue;
    }
    if (Object.keys(result).length >= MAX_HEADERS) {
      break;
    }
    result[normalized] = value;
  }
  return result;
};

/**
 * 构造清单探查请求头
 * @param request 请求
 * @returns 请求头
 */
export const buildProbeHeaders = (
  request: MediaDownloadRequest,
): Record<string, string> => {
  const headers = collectSafeHeaders(request);
  if (request.referrer) {
    headers.referer = request.referrer;
  }
  if (request.userAgent) {
    headers['user-agent'] = request.userAgent;
  }
  return headers;
};

/**
 * 构造媒体下载参数
 * @param request 请求
 * @param outputPath 临时输出路径
 * @param audioFallback 是否仅回退音频编码
 * @param kind 媒体类型
 * @returns FFmpeg 参数
 */
export const buildMediaFfmpegArgs = (
  request: MediaDownloadRequest,
  outputPath: string,
  audioFallback = false,
  kind?: 'hls' | 'dash',
): string[] => {
  const args = [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-loglevel',
    'error',
    '-progress',
    'pipe:1',
    '-nostats',
  ];
  if (request.referrer) {
    args.push('-referer', request.referrer);
  }
  if (request.userAgent) {
    args.push('-user_agent', request.userAgent);
  }
  const entries = Object.entries(collectSafeHeaders(request));
  if (entries.length > 0) {
    args.push(
      '-headers',
      `${entries.map(([name, value]) => `${name}: ${value}`).join('\r\n')}\r\n`,
    );
  }
  args.push('-i', request.url, '-map', '0:v?', '-map', '0:a?');
  if (audioFallback) {
    args.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
  } else {
    args.push('-c', 'copy');
    if (kind === 'hls') {
      args.push('-bsf:a', 'aac_adtstoasc');
    }
  }
  args.push('-movflags', '+faststart');
  args.push('-f', 'mp4', outputPath);
  return args;
};

/**
 * 构造本地分片合并后的封装参数
 * @param videoPath 视频输入
 * @param audioPath 音频输入
 * @param outputPath 输出路径
 * @param audioFallback 是否转码音频
 * @param kind 媒体类型
 * @returns FFmpeg 参数
 */
export const buildLocalMuxArgs = (
  videoPath: string,
  audioPath: string | undefined,
  outputPath: string,
  audioFallback = false,
  kind?: 'hls' | 'dash',
): string[] => {
  const args = [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-loglevel',
    'error',
    '-progress',
    'pipe:1',
    '-nostats',
    '-i',
    videoPath,
  ];
  if (audioPath) {
    args.push('-i', audioPath);
  }
  if (audioPath) {
    args.push('-map', '0:v?', '-map', '1:a?');
  } else {
    args.push('-map', '0:v?', '-map', '0:a?');
  }
  if (audioFallback) {
    args.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
  } else {
    args.push('-c', 'copy');
    if (kind === 'hls') {
      args.push('-bsf:a', 'aac_adtstoasc');
    }
  }
  args.push('-movflags', '+faststart', '-f', 'mp4', outputPath);
  return args;
};

/**
 * 格式化分片下载速率
 * @param bytesPerSecond 每秒字节
 * @returns 速率文本
 */
export const formatMediaByteRate = (bytesPerSecond: number): string => {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    return '';
  }
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let value = bytesPerSecond;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
};

/**
 * 解析 FFmpeg 进度行
 * @param task 任务
 * @param line 进度行
 */
export const applyMediaProgress = (
  task: MediaDownloadTask,
  line: string,
): void => {
  const separator = line.indexOf('=');
  if (separator <= 0) {
    return;
  }
  const key = line.slice(0, separator);
  const value = line.slice(separator + 1).trim();
  if (key === 'total_size') {
    const bytes = Number(value);
    if (Number.isFinite(bytes) && bytes >= 0) {
      task.downloadedBytes = bytes;
    }
    return;
  }
  if (key === 'out_time_ms') {
    task.progress = value;
    const microseconds = Number(value);
    if (Number.isFinite(microseconds) && microseconds >= 0) {
      task.processedMs = Math.round(microseconds / 1000);
      if (task.durationMs > 0) {
        task.progressPercent = Math.min(
          100,
          Math.round((task.processedMs / task.durationMs) * 100),
        );
      }
    }
    return;
  }
  if (key === 'speed') {
    task.speed = value;
    return;
  }
  if (key === 'progress' && value === 'end') {
    task.progress = '100%';
    task.progressPercent = 100;
  }
};

/**
 * 判断是否需要音频转码回退
 * @param stderr 标准错误
 * @returns 是否需要回退
 */
export const needsAudioFallback = (stderr: string): boolean =>
  AUDIO_FALLBACK_PATTERN.test(stderr);
