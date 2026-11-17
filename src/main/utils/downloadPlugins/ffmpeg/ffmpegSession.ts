import type { FfmpegSessionContext } from './ffmpegContext';
import {
  buildExtractAudioArgs,
  buildMergeStreamsArgs,
  buildThumbnailArgs,
  buildTranscodeArgs,
} from './ffmpegArgs';
import type { FfmpegStartRequest } from './ffmpegOperation';
import {
  type DownloadPluginFfmpegApi,
  type FfmpegMediaInfo,
  type FfmpegOperationStart,
  type FfmpegOperationStatus,
} from './ffmpegTypes';

/** 会话处理器 */
export interface FfmpegSessionHandlers {
  /** 读取可用状态 */
  available(): boolean;
  /** 读取版本 */
  version(): string | undefined;
  /** 探测媒体信息 */
  probe(context: FfmpegSessionContext, input: string): Promise<FfmpegMediaInfo>;
  /** 启动操作 */
  start(
    context: FfmpegSessionContext,
    request: FfmpegStartRequest,
  ): Promise<FfmpegOperationStart>;
  /** 读取状态 */
  status(pluginId: string, id: string): FfmpegOperationStatus;
  /** 终止操作 */
  abort(pluginId: string, id: string): boolean;
}

/**
 * 创建插件 FFmpeg 能力会话
 * @param context 会话上下文
 * @param handlers 会话处理器
 * @returns FFmpeg 能力
 */
export const createFfmpegSession = (
  context: FfmpegSessionContext,
  handlers: FfmpegSessionHandlers,
): DownloadPluginFfmpegApi => ({
  get available(): boolean {
    return handlers.available();
  },
  get version(): string | undefined {
    return handlers.version();
  },
  probe: (options) => handlers.probe(context, options.path),
  transcode: (options) =>
    handlers.start(context, {
      inputs: [options.input],
      output: options.output,
      outputKind: 'video',
      timeoutMs: options.timeoutMs,
      build: (inputs, output) =>
        buildTranscodeArgs(inputs[0], output, {
          videoCodec: options.videoCodec,
          audioCodec: options.audioCodec,
        }),
    }),
  extractAudio: (options) =>
    handlers.start(context, {
      inputs: [options.input],
      output: options.output,
      outputKind: 'audio',
      timeoutMs: options.timeoutMs,
      build: (inputs, output) =>
        buildExtractAudioArgs(inputs[0], output, options.codec),
    }),
  mergeStreams: (options) =>
    handlers.start(context, {
      inputs: [options.videoInput, options.audioInput],
      output: options.output,
      outputKind: 'merge',
      timeoutMs: options.timeoutMs,
      build: (inputs, output) =>
        buildMergeStreamsArgs(inputs[0], inputs[1], output),
    }),
  generateThumbnail: (options) =>
    handlers.start(context, {
      inputs: [options.input],
      output: options.output,
      outputKind: 'thumbnail',
      timeoutMs: options.timeoutMs,
      build: (inputs, output) =>
        buildThumbnailArgs(inputs[0], output, {
          timestampSec: options.timestampSec,
          width: options.width,
          height: options.height,
        }),
    }),
  status: (id) => handlers.status(context.pluginId, id),
  abort: (id) => handlers.abort(context.pluginId, id),
});
