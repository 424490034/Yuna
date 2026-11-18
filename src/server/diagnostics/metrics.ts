import type { MediaService, MediaTaskStatus } from '../core/media';
import type { HistoryQueryService } from '../history/types';
import type { RouteDeps } from '../routes/deps';

/** 任务计数指标 */
export interface MetricsTaskCounts {
  /** 正在下载任务数 */
  active: number;
  /** 等待任务数 */
  waiting: number;
  /** 已停止任务数 */
  stopped: number;
  /** 已停止任务总数 */
  stoppedTotal: number;
  /** 当前下载速度（字节/秒） */
  downloadSpeed: number;
  /** 当前上传速度（字节/秒） */
  uploadSpeed: number;
}

/** 通知计数指标 */
export interface MetricsNotificationCounts {
  /** 通知总数 */
  total: number;
  /** 未读通知数 */
  unread: number;
  /** 是否处于降级状态 */
  degraded: boolean;
}

/** 媒体任务计数指标 */
export interface MetricsMediaCounts {
  /** 媒体任务总数 */
  total: number;
  /** 排队任务数 */
  queued: number;
  /** 下载中任务数 */
  downloading: number;
  /** 合并中任务数 */
  merging: number;
  /** 暂停任务数 */
  paused: number;
  /** 完成任务数 */
  completed: number;
  /** 失败任务数 */
  failed: number;
  /** 取消任务数 */
  cancelled: number;
}

/** 内存指标 */
export interface MetricsMemory {
  /** 常驻内存字节数 */
  rssBytes: number;
  /** 堆总量字节数 */
  heapTotalBytes: number;
  /** 堆已用字节数 */
  heapUsedBytes: number;
  /** 外部内存字节数 */
  externalBytes: number;
}

/** 引擎指标 */
export interface MetricsEngine {
  /** RPC 是否可达 */
  reachable: boolean;
  /** aria2 版本，未知时为 null */
  version: string | null;
}

/** 指标快照 */
export interface MetricsSnapshot {
  /** 生成时间（毫秒） */
  generatedAt: number;
  /** 应用标识 */
  app: string;
  /** 服务运行时长（秒） */
  uptimeSeconds: number;
  /** 内存指标 */
  memory: MetricsMemory;
  /** 引擎指标 */
  engine: MetricsEngine;
  /** 下载任务指标，引擎不可用时为 null */
  tasks: MetricsTaskCounts | null;
  /** 通知指标，服务不可用时为 null */
  notifications: MetricsNotificationCounts | null;
  /** 媒体任务指标，未启用媒体服务时为 null */
  media: MetricsMediaCounts | null;
}

/** 指标采集选项 */
export interface MetricsCollectOptions {
  /** 历史与通知查询服务 */
  history?: HistoryQueryService;
  /** 媒体下载服务 */
  media?: MediaService;
}

/** 媒体状态计数键 */
const MEDIA_STATUS_KEYS: Array<[MediaTaskStatus, keyof MetricsMediaCounts]> = [
  ['queued', 'queued'],
  ['downloading', 'downloading'],
  ['merging', 'merging'],
  ['paused', 'paused'],
  ['completed', 'completed'],
  ['failed', 'failed'],
  ['cancelled', 'cancelled'],
];

/**
 * 计算服务运行时长
 * @param startedAt 服务启动时间
 * @returns 秒数
 */
const uptimeSeconds = (startedAt: number): number =>
  Math.max(0, Math.floor((Date.now() - startedAt) / 1000));

/**
 * 查询引擎状态，失败时返回不可达
 * @param deps 路由依赖
 * @returns 引擎指标
 */
const readEngineMetrics = async (deps: RouteDeps): Promise<MetricsEngine> => {
  try {
    const info = await deps.core.engineInfo();
    return {
      reachable: info.reachable,
      version: info.version || null,
    };
  } catch {
    return { reachable: false, version: null };
  }
};

/**
 * 查询任务统计，失败时返回 null
 * @param deps 路由依赖
 * @returns 任务指标
 */
const readTaskMetrics = async (
  deps: RouteDeps,
): Promise<MetricsTaskCounts | null> => {
  try {
    const stats = await deps.core.getStats();
    return {
      active: stats.numActive,
      waiting: stats.numWaiting,
      stopped: stats.numStopped,
      stoppedTotal: stats.numStoppedTotal,
      downloadSpeed: stats.downloadSpeed,
      uploadSpeed: stats.uploadSpeed,
    };
  } catch {
    return null;
  }
};

/**
 * 查询通知统计，失败时返回 null
 * @param history 历史查询服务
 * @returns 通知指标
 */
const readNotificationMetrics = async (
  history?: HistoryQueryService,
): Promise<MetricsNotificationCounts | null> => {
  if (!history) {
    return null;
  }
  try {
    const result = await history.listNotifications({
      offset: 0,
      limit: 1,
      unreadOnly: false,
      silence: 'include',
      category: null,
      from: null,
      to: null,
      sinceId: null,
    });
    return {
      total: result.total,
      unread: result.unread,
      degraded: result.degraded,
    };
  } catch {
    return null;
  }
};

/**
 * 汇总媒体任务状态
 * @param media 媒体服务
 * @returns 媒体指标
 */
const readMediaMetrics = (media?: MediaService): MetricsMediaCounts | null => {
  if (!media) {
    return null;
  }
  try {
    const tasks = media.list();
    const counts: MetricsMediaCounts = {
      total: tasks.length,
      queued: 0,
      downloading: 0,
      merging: 0,
      paused: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const task of tasks) {
      for (const [status, key] of MEDIA_STATUS_KEYS) {
        if (task.status === status) {
          counts[key] += 1;
          break;
        }
      }
    }
    return counts;
  } catch {
    return null;
  }
};

/**
 * 采集指标快照，单项失败不影响其他指标
 * @param deps 路由依赖
 * @param options 采集选项
 * @returns 指标快照
 */
export const collectMetricsSnapshot = async (
  deps: RouteDeps,
  options: MetricsCollectOptions = {},
): Promise<MetricsSnapshot> => {
  const [engine, tasks, notifications] = await Promise.all([
    readEngineMetrics(deps),
    readTaskMetrics(deps),
    readNotificationMetrics(options.history),
  ]);
  const memory = process.memoryUsage();
  return {
    generatedAt: Date.now(),
    app: 'yuna-headless-server',
    uptimeSeconds: uptimeSeconds(deps.startedAt),
    memory: {
      rssBytes: memory.rss,
      heapTotalBytes: memory.heapTotal,
      heapUsedBytes: memory.heapUsed,
      externalBytes: memory.external,
    },
    engine,
    tasks,
    notifications,
    media: readMediaMetrics(options.media),
  };
};
