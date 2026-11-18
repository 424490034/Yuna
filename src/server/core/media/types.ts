import type { Principal } from '../../auth/principal';
import type { DirectoryPolicy } from '../types';
import type {
  MediaDownloadKind,
  MediaFailureReason,
  MediaLimits,
  MediaProbeSummary,
  MediaDownloadPlan,
  MediaSegmentEngine,
} from './planTypes';

export type {
  MediaDownloadKind,
  MediaDownloadPlan,
  MediaFailureReason,
  MediaKeyInfo,
  MediaLimits,
  MediaProbeSummary,
  MediaSegmentEngine,
  MediaSegmentPlan,
  MediaSegmentRange,
  MediaSegmentRequest,
  MediaTrackPlan,
} from './planTypes';

/** 媒体临时目录前缀 */
export const MEDIA_TEMP_PREFIX = 'yuna-headless-media-';

/** 媒体任务状态 */
export type MediaTaskStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'merging'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** 媒体创建请求 */
export interface MediaCreateInput {
  /** 清单地址 */
  url: string;
  /** 媒体类型，缺省时按扩展名推断 */
  kind?: MediaDownloadKind;
  /** 目标目录 */
  dir?: string;
  /** 输出文件名 */
  filename?: string;
  /** 来源页面 */
  referrer?: string;
  /** User-Agent */
  userAgent?: string;
  /** 附加请求头 */
  headers?: Record<string, string>;
  /** Cookie 列表 */
  cookies?: Array<{ name: string; value: string }>;
  /** 来源页面记录 */
  sourcePage?: string;
}

/** 媒体任务视图 */
export interface MediaTask {
  /** 任务标识 */
  id: string;
  /** 归属身份标识 */
  ownerId: string;
  /** 清单地址 */
  url: string;
  /** 媒体类型 */
  kind: MediaDownloadKind;
  /** 目标目录 */
  dir: string;
  /** 输出文件名 */
  filename: string;
  /** 输出完整路径 */
  outputPath: string;
  /** 任务状态 */
  status: MediaTaskStatus;
  /** 进度百分比 */
  progress: number;
  /** 已下载字节 */
  downloadedBytes: number;
  /** 预计总字节 */
  totalBytes: number;
  /** 媒体时长（毫秒） */
  durationMs: number;
  /** 分片总数 */
  segmentsTotal: number;
  /** 已完成分片数 */
  segmentsCompleted: number;
  /** 错误信息 */
  error: string;
  /** 失败原因 */
  failureReason?: MediaFailureReason;
  /** 来源页面 */
  sourcePage: string;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  /** 完成时间 */
  completedAt: number;
  /** 是否因服务重启中断 */
  interrupted?: boolean;
}

/** 持久化媒体任务 */
export interface PersistedMediaTask extends MediaTask {
  /** 原始创建请求 */
  input: MediaCreateInput;
}

/** 媒体任务查询条件 */
export interface MediaTaskQuery {
  /** 状态筛选，缺省为全部 */
  status?: MediaTaskStatus | 'all';
  /** 偏移量 */
  offset?: number;
  /** 数量上限 */
  limit?: number;
}

/** 任务持久化存储 */
export interface MediaTaskStore {
  /**
   * 读取已持久化任务
   * @returns 任务列表
   */
  load(): PersistedMediaTask[];

  /**
   * 原子保存任务列表
   * @param tasks 任务列表
   * @returns 写入完成 Promise
   */
  save(tasks: PersistedMediaTask[]): Promise<void>;

  /**
   * 等待写入完成
   * @returns 完成 Promise
   */
  flush?(): Promise<void>;
}

/** FFmpeg 状态 */
export interface MediaFfmpegStatus {
  /** 是否可用 */
  available: boolean;
  /** 二进制路径 */
  path: string;
  /** 来源 */
  source: string;
}

/** FFmpeg 执行结果 */
export interface MediaFfmpegResult {
  /** 退出码 */
  code: number | null;
  /** 标准错误尾部 */
  stderr: string;
}

/** FFmpeg 执行器 */
export interface MediaFfmpegRunner {
  /**
   * 执行合并命令
   * @param args 参数列表
   * @param options 执行选项
   * @returns 执行结果
   */
  run(
    args: string[],
    options: {
      binaryPath: string;
      timeoutMs: number;
      signal?: AbortSignal;
    },
  ): Promise<MediaFfmpegResult>;
}

/** 媒体服务依赖 */
export interface MediaServiceDeps {
  /** 目录策略 */
  directoryPolicy: DirectoryPolicy;
  /** 任务存储 */
  taskStore?: MediaTaskStore;
  /** 分段引擎 */
  segmentEngine?: MediaSegmentEngine;
  /** FFmpeg 路径，显式 null 表示缺失 */
  ffmpegPath?: string | null;
  /** FFmpeg 执行器 */
  ffmpegRunner?: MediaFfmpegRunner;
  /** 时间源 */
  now?: () => number;
  /** 清单探测函数 */
  probeManifest?: (
    url: string,
    kind: MediaDownloadKind,
    options: { headers: Record<string, string>; limits: MediaLimits },
  ) => Promise<MediaProbeSummary>;
  /** 分片计划解析函数 */
  resolvePlan?: (
    url: string,
    kind: MediaDownloadKind,
    options: { headers: Record<string, string>; limits: MediaLimits },
  ) => Promise<MediaDownloadPlan>;
  /** 清单抓取器（测试注入） */
  fetcher?: unknown;
  /** 是否允许私网地址 */
  allowPrivateHosts?: boolean;
  /** 主机解析函数 */
  resolveHost?: (hostname: string) => Promise<string[]>;
  /** 限制覆盖 */
  limits?: Partial<MediaLimits>;
  /** 完成回调 */
  onFinished?: (task: MediaTask) => void;
}

/** 媒体服务 */
export interface MediaService {
  /** 创建任务并立即返回 */
  create(input: MediaCreateInput, principal?: Principal): Promise<MediaTask>;
  /** 查询任务列表 */
  list(query?: MediaTaskQuery, principal?: Principal): MediaTask[];
  /** 查询单个任务 */
  get(id: string, principal?: Principal): MediaTask | undefined;
  /** 暂停任务 */
  pause(id: string, principal?: Principal): Promise<MediaTask>;
  /** 恢复任务 */
  resume(id: string, principal?: Principal): Promise<MediaTask>;
  /** 取消任务 */
  cancel(id: string, principal?: Principal): Promise<MediaTask>;
  /** 重试失败或取消的任务 */
  retry(id: string, principal?: Principal): Promise<MediaTask>;
  /** 清理已结束任务 */
  clearFinished(principal?: Principal): number;
  /** 查询 FFmpeg 状态 */
  ffmpegStatus(): MediaFfmpegStatus;
  /** 等待任务结束 */
  waitForCompletion(
    id: string,
    principal?: Principal,
  ): Promise<MediaTask | undefined>;
  /** 列出未结束任务的临时目录 */
  listActiveTempDirs?(): string[];
  /** 释放全部运行资源 */
  dispose(): void;
}
