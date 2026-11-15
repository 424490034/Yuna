import type { SandboxHostContext } from './hostBridge';
import { readString } from './hostValidation';
import { FfmpegError, type DownloadPluginFfmpegApi } from '../ffmpeg';

/** FFmpeg 宿主操作集合 */
export const FFMPEG_HOST_OPERATIONS: ReadonlySet<string> = new Set([
  'ffmpeg.info',
  'ffmpeg.probe',
  'ffmpeg.transcode',
  'ffmpeg.extractAudio',
  'ffmpeg.mergeStreams',
  'ffmpeg.generateThumbnail',
  'ffmpeg.status',
  'ffmpeg.abort',
]);

/** 最大路径长度 */
const MAX_PATH_LENGTH = 4096;

/**
 * 读取字符串并转换为 FFmpeg 错误
 * @param value 原始值
 * @param field 字段名
 * @param maxLength 最大长度
 * @returns 字符串
 */
const readFfmpegString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  try {
    return readString(value, field, maxLength);
  } catch (error) {
    throw new FfmpegError(
      'plugin.ffmpeg.invalid_argument',
      error instanceof Error ? error.message : String(error),
    );
  }
};

/**
 * 读取可选字符串
 * @param value 原始值
 * @param field 字段名
 * @returns 字符串或 undefined
 */
const readOptionalString = (
  value: unknown,
  field: string,
): string | undefined =>
  value === undefined ? undefined : readFfmpegString(value, field, 64);

/**
 * 读取音轨编码
 * @param value 原始值
 * @returns 音轨编码
 */
const readExtractCodec = (
  value: unknown,
): 'mp3' | 'aac' | 'flac' | 'wav' | undefined => {
  const codec = readOptionalString(value, 'codec');
  if (codec === undefined) {
    return undefined;
  }
  if (codec === 'mp3' || codec === 'aac' || codec === 'flac' || codec === 'wav') {
    return codec;
  }
  throw new FfmpegError('plugin.ffmpeg.invalid_argument', '音轨编码不受支持');
};

/**
 * 读取可选数字
 * @param value 原始值
 * @param field 字段名
 * @returns 数字或 undefined
 */
const readOptionalNumber = (value: unknown, field: string): number | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new FfmpegError('plugin.ffmpeg.invalid_argument', `${field} 必须为数字`);
  }
  return value;
};

/**
 * 读取 FFmpeg 能力
 * @param context 宿主上下文
 * @returns FFmpeg 能力
 */
const requireFfmpeg = (
  context: SandboxHostContext,
): DownloadPluginFfmpegApi => {
  if (!context.permissions.has('ffmpeg')) {
    throw new FfmpegError(
      'plugin.capability.unavailable',
      '插件未声明该能力：ffmpeg',
    );
  }
  const ffmpeg = context.dependencies.ffmpeg;
  if (!ffmpeg) {
    throw new FfmpegError(
      'plugin.capability.unavailable',
      'FFmpeg 能力不可用',
    );
  }
  return ffmpeg;
};

/**
 * 读取输出参数
 * @param payload 载荷
 * @returns 输入输出参数
 */
const readInputOutput = (
  payload: Record<string, unknown>,
  inputField: string,
): { input: string; output: string } => ({
  input: readFfmpegString(payload[inputField], inputField, MAX_PATH_LENGTH),
  output: readFfmpegString(payload.output, 'output', MAX_PATH_LENGTH),
});

/**
 * 执行 FFmpeg 宿主操作
 * @param operation 操作名称
 * @param payload 载荷
 * @param context 宿主上下文
 * @returns 操作结果
 */
export const callFfmpegHost = async (
  operation: string,
  payload: Record<string, unknown>,
  context: SandboxHostContext,
): Promise<unknown> => {
  if (operation === 'ffmpeg.info') {
    const ffmpeg = context.dependencies.ffmpeg;
    if (!context.permissions.has('ffmpeg') || !ffmpeg) {
      return { available: false };
    }
    if (context.dependencies.ffmpegInfo) {
      return context.dependencies.ffmpegInfo();
    }
    return { available: ffmpeg.available, version: ffmpeg.version };
  }
  const ffmpeg = requireFfmpeg(context);
  if (operation === 'ffmpeg.probe') {
    return ffmpeg.probe({
      path: readFfmpegString(payload.path, 'path', MAX_PATH_LENGTH),
    });
  }
  if (operation === 'ffmpeg.transcode') {
    const options = readInputOutput(payload, 'input');
    return ffmpeg.transcode({
      ...options,
      videoCodec: readOptionalString(payload.videoCodec, 'videoCodec'),
      audioCodec: readOptionalString(payload.audioCodec, 'audioCodec'),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.extractAudio') {
    const options = readInputOutput(payload, 'input');
    return ffmpeg.extractAudio({
      ...options,
      codec: readExtractCodec(payload.codec),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.mergeStreams') {
    return ffmpeg.mergeStreams({
      videoInput: readFfmpegString(
        payload.videoInput,
        'videoInput',
        MAX_PATH_LENGTH,
      ),
      audioInput: readFfmpegString(
        payload.audioInput,
        'audioInput',
        MAX_PATH_LENGTH,
      ),
      output: readFfmpegString(payload.output, 'output', MAX_PATH_LENGTH),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.generateThumbnail') {
    const options = readInputOutput(payload, 'input');
    return ffmpeg.generateThumbnail({
      ...options,
      timestampSec: readOptionalNumber(payload.timestampSec, 'timestampSec'),
      width: readOptionalNumber(payload.width, 'width'),
      height: readOptionalNumber(payload.height, 'height'),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.status') {
    return ffmpeg.status(readFfmpegString(payload.id, 'id', 128));
  }
  if (operation === 'ffmpeg.abort') {
    return ffmpeg.abort(readFfmpegString(payload.id, 'id', 128));
  }
  throw new FfmpegError(
    'plugin.capability.unavailable',
    `不支持的 FFmpeg 操作：${operation}`,
  );
};
