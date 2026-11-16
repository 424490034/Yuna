import { readString } from '../../../main/utils/downloadPlugins/sandbox/hostValidation';
import {
  requirePermission,
  type PluginCapabilityContext,
} from './capabilityContext';

/** 文件路径长度上限 */
const MAX_PATH_LENGTH = 4096;

/** 读取可选数字 */
const readOptionalNumber = (
  value: unknown,
  field: string,
): number | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`字段 ${field} 必须为数字`);
  }
  return value;
};

/** 读取可选字符串 */
const readOptionalString = (
  value: unknown,
  field: string,
): string | undefined =>
  value === undefined ? undefined : readString(value, field, 64);

/** 执行 FFmpeg 操作 */
export const callFfmpeg = async (
  operation: string,
  payload: Record<string, unknown>,
  context: PluginCapabilityContext,
): Promise<unknown> => {
  if (operation === 'ffmpeg.info') {
    if (!context.permissions.has('ffmpeg') || !context.ffmpeg) {
      return { available: false };
    }
    return {
      available: context.ffmpeg.available,
      version: context.ffmpeg.version,
    };
  }
  requirePermission(context, 'ffmpeg');
  const ffmpeg = context.ffmpeg;
  if (!ffmpeg) {
    throw new Error('FFmpeg 能力不可用');
  }
  const input = (field: string): string =>
    readString(payload[field], field, MAX_PATH_LENGTH);
  if (operation === 'ffmpeg.probe') {
    return ffmpeg.probe({ path: input('path') });
  }
  if (operation === 'ffmpeg.transcode') {
    return ffmpeg.transcode({
      input: input('input'),
      output: input('output'),
      videoCodec: readOptionalString(payload.videoCodec, 'videoCodec'),
      audioCodec: readOptionalString(payload.audioCodec, 'audioCodec'),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.extractAudio') {
    return ffmpeg.extractAudio({
      input: input('input'),
      output: input('output'),
      codec:
        payload.codec === 'mp3' ||
        payload.codec === 'aac' ||
        payload.codec === 'flac' ||
        payload.codec === 'wav'
          ? payload.codec
          : undefined,
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.mergeStreams') {
    return ffmpeg.mergeStreams({
      videoInput: input('videoInput'),
      audioInput: input('audioInput'),
      output: input('output'),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.generateThumbnail') {
    return ffmpeg.generateThumbnail({
      input: input('input'),
      output: input('output'),
      timestampSec: readOptionalNumber(payload.timestampSec, 'timestampSec'),
      width: readOptionalNumber(payload.width, 'width'),
      height: readOptionalNumber(payload.height, 'height'),
      timeoutMs: readOptionalNumber(payload.timeoutMs, 'timeoutMs'),
    });
  }
  if (operation === 'ffmpeg.status') {
    return ffmpeg.status(readString(payload.id, 'id', 128));
  }
  if (operation === 'ffmpeg.abort') {
    return ffmpeg.abort(readString(payload.id, 'id', 128));
  }
  throw new Error(`不支持的 FFmpeg 操作：${operation}`);
};
