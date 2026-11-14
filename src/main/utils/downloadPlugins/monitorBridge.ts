import { Aria2Monitor } from '../aria2/monitor/Aria2Monitor';
import type { Aria2MonitorTask } from '../aria2/types/monitor';
import type { DownloadPluginTaskSnapshot } from './types';

/** 任务快照监听器 */
export type DownloadPluginTaskListener = (
  tasks: DownloadPluginTaskSnapshot[],
) => void;

/** 监控对象结构 */
interface Aria2MonitorLike {
  /** 事件发送方法 */
  emit: (type: string, data: unknown) => void;
  /** 读取任务快照 */
  getTasks: () => Aria2MonitorTask[];
}

/** 兜底轮询间隔 */
const POLL_INTERVAL_MS = 2000;

/** 监控对象 */
const monitor = Aria2Monitor as unknown as Aria2MonitorLike;

/** 当前监听器集合 */
const listeners = new Set<DownloadPluginTaskListener>();

/** 原始事件发送方法 */
let originalEmit: Aria2MonitorLike['emit'] | null = null;

/** 轮询定时器 */
let pollTimer: NodeJS.Timeout | null = null;

/**
 * 转换任务快照
 * @param task 监控任务
 * @returns 插件任务快照
 */
const toTaskSnapshot = (
  task: Aria2MonitorTask,
): DownloadPluginTaskSnapshot => ({
  gid: task.gid ?? '',
  name: task.name ?? '',
  status: task.status ?? '',
  dir: task.dir ?? '',
  filePath: task.filePath ?? '',
  infoHash: task.infoHash ?? '',
  totalLength: Number(task.totalLength ?? 0),
  completedLength: Number(task.completedLength ?? 0),
  errorCode: task.errorCode ?? '',
  errorMessage: task.errorMessage ?? '',
  createdAt: Number(task.createdAt ?? 0),
});

/**
 * 转换任务列表
 * @param tasks 监控任务列表
 * @returns 插件任务快照列表
 */
const toTaskSnapshots = (
  tasks: Aria2MonitorTask[],
): DownloadPluginTaskSnapshot[] =>
  tasks.filter((task) => Boolean(task?.gid)).map(toTaskSnapshot);

/**
 * 通知全部监听器
 * @param tasks 监控任务列表
 */
const notifyListeners = (tasks: Aria2MonitorTask[]): void => {
  const snapshots = toTaskSnapshots(tasks);
  listeners.forEach((listener) => {
    listener(snapshots);
  });
};

/**
 * 安装监控桥
 */
const attach = (): void => {
  if (!originalEmit) {
    originalEmit = monitor.emit;
    monitor.emit = (type: string, data: unknown) => {
      originalEmit?.call(monitor, type, data);
      if (type === 'task-updated' && Array.isArray(data)) {
        notifyListeners(data as Aria2MonitorTask[]);
      }
    };
  }
  if (pollTimer) {
    return;
  }
  pollTimer = setInterval(() => {
    notifyListeners(monitor.getTasks());
  }, POLL_INTERVAL_MS);
  pollTimer.unref?.();
};

/**
 * 卸载监控桥
 */
const detach = (): void => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (originalEmit) {
    monitor.emit = originalEmit;
    originalEmit = null;
  }
};

/**
 * 订阅 Aria2Monitor 任务更新
 * 通过桥接 task-updated 事件并提供轮询兜底，不修改 Aria2Monitor 源码
 * @param listener 任务快照监听器
 * @returns 取消订阅函数
 */
export const subscribeDownloadPluginTasks = (
  listener: DownloadPluginTaskListener,
): (() => void) => {
  listeners.add(listener);
  attach();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detach();
    }
  };
};
