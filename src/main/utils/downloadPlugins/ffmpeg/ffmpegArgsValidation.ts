import { FfmpegError } from './ffmpegTypes';

/** 默认操作超时（毫秒） */
export const DEFAULT_FFMPEG_TIMEOUT_MS = 60_000;

/** 最大操作超时（毫秒） */
export const MAX_FFMPEG_TIMEOUT_MS = 60 * 60_000;

/** 允许的视频编码 */
const VIDEO_CODECS: ReadonlySet<string> = new Set([
  'copy',
  'libx264',
  'h264',
  'libx265',
  'hevc',
  'libvpx',
  'libvpx-vp9',
  'mpeg4',
]);

/** 允许的音频编码 */
const AUDIO_CODECS: ReadonlySet<string> = new Set([
  'copy',
  'aac',
  'libmp3lame',
  'libopus',
  'flac',
  'pcm_s16le',
]);

/** 音轨提取编码映射 */
const EXTRACT_CODECS: Record<string, string> = {
  mp3: 'libmp3lame',
  aac: 'aac',
  flac: 'flac',
  wav: 'pcm_s16le',
};

/** 禁止出现的参数 */
const FORBIDDEN_FLAGS: ReadonlySet<string> = new Set([
  '-y',
  '-f',
  '-safe',
  '-filter_complex',
  '-filter_complex_script',
  '-filter_script',
  '-pattern_type',
  '-stream_loop',
]);

/** 禁止出现的协议或滤镜引用 */
const FORBIDDEN_ARG_PATTERN =
  /(^|[\s=:])(movie|amovie|concat|subfile)=|^(https?|ftps?|rtmp|rtsp|file|concat|subfile|data|pipe|tcp|udp):/i;

/**
 * 断言参数列表不含危险项
 * @param argv 参数列表
 */
export const assertSafeFfmpegArgs = (argv: ReadonlyArray<string>): void => {
  argv.forEach((arg) => {
    if (arg.length === 0 || arg.includes('\0')) {
      throw new FfmpegError(
        'plugin.ffmpeg.dangerous_argument',
        'FFmpeg 参数包含非法字符',
      );
    }
    if (FORBIDDEN_FLAGS.has(arg) || FORBIDDEN_ARG_PATTERN.test(arg)) {
      throw new FfmpegError(
        'plugin.ffmpeg.dangerous_argument',
        `FFmpeg 参数被禁止：${arg}`,
      );
    }
  });
};

/**
 * 读取操作超时
 * @param value 原始值
 * @returns 合法超时
 */
export const readTimeoutMs = (value: unknown): number => {
  if (value === undefined) {
    return DEFAULT_FFMPEG_TIMEOUT_MS;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new FfmpegError('plugin.ffmpeg.invalid_argument', '超时参数不合法');
  }
  return Math.min(MAX_FFMPEG_TIMEOUT_MS, Math.max(100, Math.floor(value)));
};

/**
 * 读取可选尺寸
 * @param value 原始值
 * @param field 字段名
 * @returns 合法尺寸
 */
export const readDimension = (
  value: unknown,
  field: string,
): number | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 8192
  ) {
    throw new FfmpegError(
      'plugin.ffmpeg.invalid_argument',
      `${field} 必须是 1 到 8192 的整数`,
    );
  }
  return value;
};

/**
 * 读取缩略图时间点
 * @param value 原始值
 * @returns 时间点秒数
 */
export const readTimestampSec = (value: unknown): number => {
  if (value === undefined) {
    return 1;
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 86_400
  ) {
    throw new FfmpegError(
      'plugin.ffmpeg.invalid_argument',
      '缩略图时间点不合法',
    );
  }
  return value;
};

/**
 * 读取视频编码
 * @param value 原始值
 * @returns 视频编码
 */
export const readVideoCodec = (value: unknown): string => {
  const codec = value === undefined ? 'libx264' : value;
  if (typeof codec !== 'string' || !VIDEO_CODECS.has(codec)) {
    throw new FfmpegError('plugin.ffmpeg.invalid_argument', '视频编码不受支持');
  }
  return codec;
};

/**
 * 读取音频编码
 * @param value 原始值
 * @returns 音频编码
 */
export const readAudioCodec = (value: unknown): string => {
  const codec = value === undefined ? 'aac' : value;
  if (typeof codec !== 'string' || !AUDIO_CODECS.has(codec)) {
    throw new FfmpegError('plugin.ffmpeg.invalid_argument', '音频编码不受支持');
  }
  return codec;
};

/**
 * 读取音轨提取编码
 * @param value 原始值
 * @returns FFmpeg 音频编码
 */
export const readExtractCodec = (value: unknown): string => {
  const codec = value === undefined ? 'mp3' : value;
  if (typeof codec !== 'string' || !EXTRACT_CODECS[codec]) {
    throw new FfmpegError(
      'plugin.ffmpeg.invalid_argument',
      '音轨编码不受支持',
    );
  }
  return EXTRACT_CODECS[codec];
};
