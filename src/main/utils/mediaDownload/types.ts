/** 媒体下载类型 */
export type MediaDownloadKind = 'hls' | 'dash';

/** 媒体任务状态 */
export type MediaTaskStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'assembling'
  | 'muxing'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** 媒体任务失败原因 */
export type MediaFailureReason =
  | 'media-protected'
  | 'media-unsupported'
  | 'media-limit'
  | 'media-invalid-request'
  | 'media-network'
  | 'media-parse'
  | 'media-ffmpeg'
  | 'media-cancelled';

/** 轨道角色 */
export type MediaTrackRole = 'combined' | 'video' | 'audio';

/** 轨道容器 */
export type MediaTrackContainer = 'mpegts' | 'mp4';

/** HLS 密钥信息 */
export interface MediaKeyInfo {
  /** 密钥算法 */
  method: 'AES-128';
  /** 密钥地址 */
  uri: string;
  /** 初始向量（十六进制） */
  iv?: string;
}

/** 分片字节范围 */
export interface MediaSegmentRange {
  /** 起始偏移 */
  offset: number;
  /** 长度 */
  length: number;
}

/** 分片下载计划 */
export interface MediaSegmentPlan {
  /** 分片地址 */
  url: string;
  /** 字节范围 */
  range?: MediaSegmentRange;
  /** 媒体序号 */
  sequence?: number;
  /** 分片时长（毫秒） */
  durationMs?: number;
  /** AES-128 密钥 */
  key?: MediaKeyInfo;
}

/** 轨道下载计划 */
export interface MediaTrackPlan {
  /** 轨道角色 */
  role: MediaTrackRole;
  /** 轨道容器 */
  container: MediaTrackContainer;
  /** 初始化分片 */
  init?: MediaSegmentPlan;
  /** 媒体分片列表 */
  segments: MediaSegmentPlan[];
  /** 码率 */
  bandwidth?: number;
  /** 分辨率 */
  resolution?: string;
  /** 编码信息 */
  codecs?: string;
  /** 语言 */
  language?: string;
}

/** 媒体下载计划 */
export interface MediaDownloadPlan {
  /** 媒体类型 */
  kind: MediaDownloadKind;
  /** 计划标题 */
  title: string;
  /** 轨道列表 */
  tracks: MediaTrackPlan[];
  /** 预计时长（毫秒） */
  durationMs?: number;
  /** 预计总字节 */
  estimatedBytes?: number;
}

/** 媒体请求头上下文 */
export interface MediaRequestHeaders {
  /** 附加安全请求头 */
  extra: Record<string, string>;
  /** Cookie 请求头 */
  cookie?: string;
  /** Referer */
  referer?: string;
  /** User-Agent */
  userAgent?: string;
}

/** 媒体下载提交请求 */
export interface MediaDownloadRequest {
  /** 清单地址 */
  url: string;
  /** 建议文件名 */
  filename?: string;
  /** 来源页面 */
  referrer?: string;
  /** 浏览器标识 */
  userAgent?: string;
  /** 附加安全请求头 */
  headers?: Record<string, string>;
  /** Cookie 列表 */
  cookies?: Array<{ name: string; value: string }>;
  /** 媒体识别信息 */
  media?: {
    /** 媒体类型 */
    kind: MediaDownloadKind;
    /** 主清单地址 */
    masterUrl?: string;
    /** 来源页面 */
    sourcePage?: string;
  };
}

/** 媒体任务视图 */
export interface MediaTaskInfo {
  /** 任务标识 */
  id: string;
  /** 媒体类型 */
  kind: MediaDownloadKind;
  /** 任务状态 */
  status: MediaTaskStatus;
  /** 进度百分比 */
  progress: number;
  /** 已下载字节 */
  downloadedBytes: number;
  /** 预计或实际总字节 */
  totalBytes: number;
  /** 速度（字节/秒） */
  speedBytesPerSecond: number;
  /** 分片总数 */
  segmentsTotal: number;
  /** 已完成分片数 */
  segmentsCompleted: number;
  /** 输出文件名 */
  filename: string;
  /** 输出路径 */
  outputPath?: string;
  /** 来源页面 */
  sourcePage?: string;
  /** 错误信息 */
  error?: string;
  /** 失败原因 */
  failureReason?: MediaFailureReason;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 完成时间 */
  completedAt?: number;
}

/** 媒体下载限制 */
export interface MediaDownloadLimits {
  /** 清单最大字节 */
  manifestBytes: number;
  /** 最大分片数 */
  maxSegments: number;
  /** 并发分片数 */
  concurrentSegments: number;
  /** 单任务最大字节 */
  totalBytes: number;
  /** 单分片最大字节 */
  segmentBytes: number;
  /** 密钥最大字节 */
  keyBytes: number;
  /** 最大重定向次数 */
  redirects: number;
  /** 请求超时（毫秒） */
  requestTimeoutMs: number;
  /** 最大并发任务数 */
  maxActiveTasks: number;
  /** mux 超时（毫秒） */
  muxTimeoutMs: number;
  /** 单分片自行重试次数 */
  segmentRetries: number;
  /** 分片状态轮询间隔（毫秒） */
  segmentPollMs: number;
}

/** 单次抓取选项 */
export interface MediaFetchOptions {
  /** 请求头 */
  headers?: Record<string, string>;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 最大字节 */
  maxBytes: number;
}

/** 媒体抓取器 */
export interface MediaFetcher {
  /**
   * 抓取文本
   * @param url 地址
   * @param options 选项
   * @returns 文本与最终地址
   */
  fetchText(
    url: string,
    options: MediaFetchOptions,
  ): Promise<{ text: string; finalUrl: string }>;

  /**
   * 抓取字节
   * @param url 地址
   * @param options 选项
   * @returns 字节
   */
  fetchBuffer(url: string, options: MediaFetchOptions): Promise<Buffer>;
}

/** ffmpeg 执行结果 */
export interface FfmpegRunResult {
  /** 退出码 */
  exitCode: number | null;
  /** 标准错误尾部 */
  stderr: string;
}

/** ffmpeg 执行器 */
export interface FfmpegRunner {
  /**
   * 执行 mux 参数
   * @param args 参数数组
   * @param options 执行选项
   * @returns 执行结果
   */
  run(
    args: string[],
    options: { signal?: AbortSignal; timeoutMs: number },
  ): Promise<FfmpegRunResult>;
}
