import {
  assertSafeFfmpegArgs,
  readAudioCodec,
  readDimension,
  readExtractCodec,
  readTimestampSec,
  readVideoCodec,
} from './ffmpegArgsValidation';

export {
  DEFAULT_FFMPEG_TIMEOUT_MS,
  MAX_FFMPEG_TIMEOUT_MS,
  readTimeoutMs,
} from './ffmpegArgsValidation';

/** 本地输入协议与格式白名单 */
const INPUT_OPTIONS = [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mov,matroska,webm,avi,mpegts,mpegvideo,mpeg,aac,mp3,flac,ogg,wav,flv',
] as const;

/**
 * 构造本地输入前缀参数
 * @returns 输入前缀参数
 */
const inputPrefix = (): string[] => ['-nostdin', ...INPUT_OPTIONS];

/**
 * 完成参数构造并校验
 * @param argv 参数列表
 * @returns 参数列表
 */
const finishArgs = (argv: string[]): string[] => {
  assertSafeFfmpegArgs(argv);
  return argv;
};

/**
 * 构造探测参数
 * @param input 输入绝对路径
 * @returns 参数列表
 */
export const buildProbeArgs = (input: string): string[] =>
  finishArgs([...inputPrefix(), '-i', input]);

/**
 * 构造转码参数
 * @param input 输入绝对路径
 * @param output 输出绝对路径
 * @param options 编码选项
 * @returns 参数列表
 */
export const buildTranscodeArgs = (
  input: string,
  output: string,
  options: { videoCodec?: unknown; audioCodec?: unknown },
): string[] =>
  finishArgs([
    ...inputPrefix(),
    '-i',
    input,
    '-c:v',
    readVideoCodec(options.videoCodec),
    '-c:a',
    readAudioCodec(options.audioCodec),
    '-n',
    output,
  ]);

/**
 * 构造音轨提取参数
 * @param input 输入绝对路径
 * @param output 输出绝对路径
 * @param codec 音轨编码
 * @returns 参数列表
 */
export const buildExtractAudioArgs = (
  input: string,
  output: string,
  codec: unknown,
): string[] =>
  finishArgs([
    ...inputPrefix(),
    '-i',
    input,
    '-vn',
    '-c:a',
    readExtractCodec(codec),
    '-n',
    output,
  ]);

/**
 * 构造音视频合并参数
 * @param videoInput 视频绝对路径
 * @param audioInput 音频绝对路径
 * @param output 输出绝对路径
 * @returns 参数列表
 */
export const buildMergeStreamsArgs = (
  videoInput: string,
  audioInput: string,
  output: string,
): string[] =>
  finishArgs([
    ...inputPrefix(),
    '-i',
    videoInput,
    ...INPUT_OPTIONS,
    '-i',
    audioInput,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-c:a',
    'copy',
    '-n',
    output,
  ]);

/**
 * 构造缩略图参数
 * @param input 输入绝对路径
 * @param output 输出绝对路径
 * @param options 时间点与尺寸
 * @returns 参数列表
 */
export const buildThumbnailArgs = (
  input: string,
  output: string,
  options: { timestampSec?: unknown; width?: unknown; height?: unknown },
): string[] => {
  const width = readDimension(options.width, 'width');
  const height = readDimension(options.height, 'height');
  const scaleArgs =
    width !== undefined || height !== undefined
      ? ['-vf', `scale=${width ?? -1}:${height ?? -1}`]
      : [];
  return finishArgs([
    ...inputPrefix(),
    '-ss',
    String(readTimestampSec(options.timestampSec)),
    '-i',
    input,
    '-frames:v',
    '1',
    ...scaleArgs,
    '-n',
    output,
  ]);
};
