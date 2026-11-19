/** 允许参与手动合并的媒体扩展名 */
export const MERGEABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.ts',
  '.m4s',
  '.m4a',
  '.mp4',
  '.mkv',
  '.webm',
  '.mov',
  '.avi',
  '.flv',
  '.mpeg',
  '.mpg',
  '.aac',
  '.mp3',
  '.flac',
  '.ogg',
  '.wav',
]);

/** 单次合并最大分片数量 */
export const MAX_MERGE_SEGMENTS = 1000;

/** 输出文件名最大长度 */
export const MAX_OUTPUT_NAME_LENGTH = 180;

/** 手动合并业务错误 */
export class MediaMergeError extends Error {
  /** 业务错误码 */
  readonly code: string;

  /** HTTP 状态码 */
  readonly statusCode: number;

  /**
   * 创建手动合并错误
   * @param statusCode HTTP 状态码
   * @param code 业务错误码
   * @param message 错误信息
   */
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'MediaMergeError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** 可分片文件信息 */
export interface MediaMergeSegmentInfo {
  /** 相对任务目录的文件名 */
  name: string;
  /** 文件字节数 */
  size: number;
}

/** 合并执行参数 */
export interface MediaMergeRunnerParams {
  /** 输出路径 */
  outputPath: string;
  /** 按用户确认顺序排列的分片路径 */
  inputPaths: string[];
}

/** 合并执行器 */
export type MediaMergeRunner = (
  params: MediaMergeRunnerParams,
) => Promise<void>;

/** 列出候选分片参数 */
export interface ListMergeSegmentsOptions {
  /** 任务目录 */
  taskDir: string;
  /** 需要排除的绝对路径 */
  excludePaths?: readonly string[];
}

/** 执行手动合并参数 */
export interface ManualMergeOptions {
  /** 任务目录 */
  taskDir: string;
  /** 按用户确认顺序排列的分片路径 */
  segments: readonly string[];
  /** 期望输出文件名 */
  filename?: string;
  /** 默认输出文件名来源 */
  fallbackFilename?: string;
  /** 需要排除的绝对路径 */
  excludePaths?: readonly string[];
  /** 已预留路径 */
  reserved?: ReadonlySet<string>;
  /** 合并执行器，默认按顺序拼接 */
  runner?: MediaMergeRunner;
}

/** 手动合并结果 */
export interface ManualMergeResult {
  /** 输出完整路径 */
  outputPath: string;
  /** 输出文件名 */
  filename: string;
  /** 合并分片数 */
  segmentCount: number;
  /** 分片总字节 */
  inputBytes: number;
  /** 输出字节 */
  outputBytes: number;
}
