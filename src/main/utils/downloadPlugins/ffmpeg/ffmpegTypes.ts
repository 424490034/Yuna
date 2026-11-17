/** FFmpeg 能力错误，携带稳定错误码 */
export class FfmpegError extends Error {
  /** 错误码 */
  readonly code: string;

  /**
   * 创建 FFmpeg 能力错误
   * @param code 错误码
   * @param message 错误信息
   */
  constructor(code: string, message: string) {
    super(message);
    this.name = 'FfmpegError';
    this.code = code;
  }
}

/** FFmpeg 操作状态 */
export type FfmpegOperationState =
  | 'running'
  | 'completed'
  | 'failed'
  | 'aborted';

/** FFmpeg 进度 */
export interface FfmpegProgress {
  /** 进度百分比，缺少总时长时为 0 */
  percent: number;
  /** 当前时间位置（毫秒） */
  timeMs: number;
  /** 处理速度，例如 1.2x */
  speed?: string;
}

/** 媒体流信息 */
export interface FfmpegMediaStream {
  /** 流类型 */
  type: string;
  /** 编码格式 */
  codec?: string;
  /** 码率 */
  bitrate?: number;
}

/** 媒体信息 */
export interface FfmpegMediaInfo {
  /** 时长（毫秒） */
  durationMs: number;
  /** 容器格式 */
  format?: string;
  /** 媒体流列表 */
  streams: FfmpegMediaStream[];
}

/** 操作标识 */
export interface FfmpegOperationStart {
  /** 操作标识 */
  id: string;
}

/** 操作错误 */
export interface FfmpegOperationError {
  /** 错误码 */
  code: string;
  /** 错误信息 */
  message: string;
}

/** 操作状态快照 */
export interface FfmpegOperationStatus {
  /** 当前状态 */
  state: FfmpegOperationState;
  /** 最新进度 */
  progress?: FfmpegProgress;
  /** 输出存储相对路径 */
  outputPath?: string;
  /** 失败或终止原因 */
  error?: FfmpegOperationError;
}

/** 探测参数 */
export interface FfmpegProbeOptions {
  /**
   * 输入路径
   * 钩子内必须为当前任务文件绝对路径，命令内为插件存储相对路径
   */
  path: string;
}

/** 转码参数 */
export interface FfmpegTranscodeOptions {
  /**
   * 输入路径
   * 钩子内必须为当前任务文件绝对路径，命令内为插件存储相对路径
   */
  input: string;
  /** 输出存储相对路径，必须位于 ffmpeg-tmp 目录 */
  output: string;
  /** 视频编码 */
  videoCodec?: string;
  /** 音频编码 */
  audioCodec?: string;
  /** 操作超时（毫秒） */
  timeoutMs?: number;
}

/** 音轨提取参数 */
export interface FfmpegExtractAudioOptions {
  /**
   * 输入路径
   * 钩子内必须为当前任务文件绝对路径，命令内为插件存储相对路径
   */
  input: string;
  /** 输出存储相对路径，必须位于 ffmpeg-tmp 目录 */
  output: string;
  /** 音频编码 */
  codec?: 'mp3' | 'aac' | 'flac' | 'wav';
  /** 操作超时（毫秒） */
  timeoutMs?: number;
}

/** 音视频合并参数 */
export interface FfmpegMergeStreamsOptions {
  /** 视频输入路径，规则与 probe 输入一致 */
  videoInput: string;
  /** 音频输入路径，规则与 probe 输入一致 */
  audioInput: string;
  /** 输出存储相对路径，必须位于 ffmpeg-tmp 目录 */
  output: string;
  /** 操作超时（毫秒） */
  timeoutMs?: number;
}

/** 缩略图参数 */
export interface FfmpegThumbnailOptions {
  /** 输入路径，规则与 probe 输入一致 */
  input: string;
  /** 输出存储相对路径，必须位于 ffmpeg-tmp 目录 */
  output: string;
  /** 截取时间点（秒） */
  timestampSec?: number;
  /** 目标宽度 */
  width?: number;
  /** 目标高度 */
  height?: number;
  /** 操作超时（毫秒） */
  timeoutMs?: number;
}

/** 插件 FFmpeg 能力接口 */
export interface DownloadPluginFfmpegApi {
  /** 当前是否可用 */
  readonly available: boolean;
  /** 检测到的版本 */
  readonly version?: string;
  /** 读取媒体信息 */
  probe(options: FfmpegProbeOptions): Promise<FfmpegMediaInfo>;
  /** 启动转码 */
  transcode(options: FfmpegTranscodeOptions): Promise<FfmpegOperationStart>;
  /** 启动音轨提取 */
  extractAudio(
    options: FfmpegExtractAudioOptions,
  ): Promise<FfmpegOperationStart>;
  /** 启动音视频合并 */
  mergeStreams(
    options: FfmpegMergeStreamsOptions,
  ): Promise<FfmpegOperationStart>;
  /** 启动缩略图生成 */
  generateThumbnail(
    options: FfmpegThumbnailOptions,
  ): Promise<FfmpegOperationStart>;
  /** 读取操作状态 */
  status(id: string): FfmpegOperationStatus;
  /** 终止操作 */
  abort(id: string): boolean;
}

/** 能力调用阶段 */
export type DownloadPluginFfmpegMode = 'hook' | 'command';

/** 能力调用范围 */
export interface DownloadPluginFfmpegScope {
  /** 调用阶段 */
  mode: DownloadPluginFfmpegMode;
  /** 钩子内允许读取的任务文件 */
  allowedInputPaths?: string[];
  /** 关联任务标识 */
  taskId?: string;
}
