/** 媒体类型 */
export type MediaDownloadKind = 'hls' | 'dash';

/** 媒体失败原因 */
export type MediaFailureReason =
  | 'media-protected'
  | 'media-unsupported'
  | 'media-limit'
  | 'media-invalid-request'
  | 'media-network'
  | 'media-parse'
  | 'media-ffmpeg'
  | 'media-cancelled'
  | 'media-interrupted';

/** 分片字节范围 */
export interface MediaSegmentRange {
  /** 起始偏移 */
  offset: number;
  /** 长度 */
  length: number;
}

/** HLS 密钥信息 */
export interface MediaKeyInfo {
  /** 密钥算法 */
  method: 'AES-128';
  /** 密钥地址 */
  uri: string;
  /** 初始向量十六进制 */
  iv?: string;
}

/** 分片下载计划 */
export interface MediaSegmentPlan {
  /** 分片地址 */
  url: string;
  /** 字节范围 */
  range?: MediaSegmentRange;
  /** 媒体序号 */
  sequence?: number;
  /** 时长（毫秒） */
  durationMs?: number;
  /** AES-128 密钥 */
  key?: MediaKeyInfo;
}

/** 音轨计划 */
export interface MediaTrackPlan {
  /** 轨道角色 */
  role: 'combined' | 'video' | 'audio';
  /** 轨道容器 */
  container: 'mpegts' | 'mp4';
  /** 初始化分片 */
  init?: MediaSegmentPlan;
  /** 分片列表 */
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

/** 媒体探测结果 */
export interface MediaProbeSummary {
  /** 媒体类型 */
  kind: MediaDownloadKind;
  /** 清单类型 */
  playlistType: 'master' | 'media' | 'unknown';
  /** 分片数量 */
  segmentCount: number;
  /** 预计时长（毫秒） */
  durationMs: number;
  /** 是否加密 */
  encrypted: boolean;
  /** 是否为 DRM */
  drm: boolean;
  /** 是否为直播 */
  live: boolean;
  /** 变体数量 */
  variantCount: number;
  /** 预计总字节 */
  estimatedBytes?: number;
  /** 最终地址 */
  finalUrl: string;
}

/** 媒体下载限制 */
export interface MediaLimits {
  /** 清单最大字节 */
  manifestBytes: number;
  /** 最大分片数 */
  maxSegments: number;
  /** 分片并发数 */
  concurrentSegments: number;
  /** 单分片最大字节 */
  segmentBytes: number;
  /** 密钥最大字节 */
  keyBytes: number;
  /** 重定向次数 */
  redirects: number;
  /** 请求超时（毫秒） */
  requestTimeoutMs: number;
  /** 合并超时（毫秒） */
  muxTimeoutMs: number;
  /** 分片重试次数 */
  segmentRetries: number;
}

/** 分片下载请求 */
export interface MediaSegmentRequest {
  /** 分片地址 */
  url: string;
  /** 字节范围 */
  range?: MediaSegmentRange;
  /** 请求头 */
  headers: Record<string, string>;
  /** 取消信号 */
  signal: AbortSignal;
  /** 最大字节 */
  maxBytes: number;
  /** 超时（毫秒） */
  timeoutMs: number;
}

/** 分段下载引擎 */
export interface MediaSegmentEngine {
  /**
   * 下载单个分片
   * @param request 分片请求
   * @returns 分片字节
   */
  download(request: MediaSegmentRequest): Promise<Buffer>;
}
