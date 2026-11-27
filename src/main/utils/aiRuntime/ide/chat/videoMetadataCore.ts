/**
 * videoMetadataCore — 视频容器识别与元数据解析纯核心。
 *
 * 口径：扩展名/MIME 判定、ffprobe JSON 解析、探测参数构造。
 */

import * as path from 'node:path';

/** 视频容器扩展名（统一小写比较） */
export const VIDEO_EXTENSIONS: readonly string[] = [
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.m4v',
  '.avi',
  '.wmv',
];

/** 扩展名到容器 MIME 的映射 */
const VIDEO_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.m4v': 'video/x-m4v',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
};

/** 判断路径是否为受支持的视频容器 */
export function isVideoPath(filePath: string): boolean {
  return VIDEO_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
}

/** 取视频容器的 MIME，非视频扩展名返回 undefined */
export function videoMimeForPath(filePath: string): string | undefined {
  return VIDEO_MIME_BY_EXT[path.extname(filePath).toLowerCase()];
}

/** 视频元数据（未探测到的字段为 undefined） */
export interface VideoMetadata {
  /** 时长（秒） */
  durationSec: number | undefined;
  /** 视频编码 */
  videoCodec: string | undefined;
  /** 音频编码，无音轨为 undefined */
  audioCodec: string | undefined;
  /** 视频宽度 */
  width: number | undefined;
  /** 视频高度 */
  height: number | undefined;
  /** 帧率 */
  fps: number | undefined;
  /** 容器格式名 */
  formatName: string | undefined;
}

/** 构造空元数据 */
export function emptyVideoMetadata(): VideoMetadata {
  return {
    durationSec: undefined,
    videoCodec: undefined,
    audioCodec: undefined,
    width: undefined,
    height: undefined,
    fps: undefined,
    formatName: undefined,
  };
}

/** 解析 ffprobe 的帧率字符串（`30000/1001` 或纯数值） */
export function parseFrameRate(value: string | undefined): number | undefined {
  if (!value || value === '0/0') {
    return undefined;
  }
  const slash = value.indexOf('/');
  if (slash === -1) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  const numerator = Number.parseFloat(value.slice(0, slash));
  const denominator = Number.parseFloat(value.slice(slash + 1));
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0 ||
    numerator <= 0
  ) {
    return undefined;
  }
  return numerator / denominator;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 从对象中读取字符串字段 */
function pickString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

/** 从对象中读取数字字段（兼容数字与数字字符串） */
function pickNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 将正数字段收敛为整数，非法值返回 undefined */
function pickPositiveInt(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = pickNumber(record, key);
  return value !== undefined && value > 0 ? Math.floor(value) : undefined;
}

/** 解析 ffprobe JSON 输出为视频元数据，无法解析时返回空元数据 */
export function parseVideoMetadata(stdout: string): VideoMetadata {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return emptyVideoMetadata();
  }
  if (!isRecord(parsed)) {
    return emptyVideoMetadata();
  }
  const format = isRecord(parsed.format) ? parsed.format : undefined;
  const rawStreams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const streams = rawStreams.filter(isRecord);
  const video = streams.find((stream) => pickString(stream, 'codec_type') === 'video');
  const audio = streams.find((stream) => pickString(stream, 'codec_type') === 'audio');
  const duration = format ? pickNumber(format, 'duration') : undefined;
  const fps = video
    ? parseFrameRate(pickString(video, 'avg_frame_rate')) ??
      parseFrameRate(pickString(video, 'r_frame_rate'))
    : undefined;
  return {
    durationSec: duration !== undefined && duration > 0 ? duration : undefined,
    videoCodec: video ? pickString(video, 'codec_name') : undefined,
    audioCodec: audio ? pickString(audio, 'codec_name') : undefined,
    width: video ? pickPositiveInt(video, 'width') : undefined,
    height: video ? pickPositiveInt(video, 'height') : undefined,
    fps,
    formatName: format ? pickString(format, 'format_name') : undefined,
  };
}

/** 判断元数据是否为空（探测输出不可解析或无有效流） */
export function isEmptyVideoMetadata(metadata: VideoMetadata): boolean {
  return (
    metadata.durationSec === undefined &&
    metadata.videoCodec === undefined &&
    metadata.width === undefined &&
    metadata.formatName === undefined
  );
}

/** 构造 ffprobe 元数据探测参数（只取必要字段，避免整读文件） */
export function buildProbeArgs(filePath: string): string[] {
  return [
    '-v',
    'error',
    '-show_entries',
    'format=duration,format_name:stream=index,codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate',
    '-of',
    'json',
    filePath,
  ];
}
