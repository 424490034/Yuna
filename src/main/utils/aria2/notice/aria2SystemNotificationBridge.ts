import type {
  Aria2NotificationRecord,
  Aria2TaskStatus,
} from '../types/monitor';
import {
  isSystemNotificationEnabled,
  type Aria2NotificationPreferences,
} from './aria2NotificationPolicy';

/** 系统通知点击时使用的任务视图 */
export interface Aria2NotificationTaskView {
  /** 任务状态 */
  status: Aria2TaskStatus;
  /** 主文件路径 */
  filePath: string;
  /** 保存目录 */
  dir: string;
}

/** 系统通知发送参数 */
export interface Aria2SystemNotificationPayload {
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 点击回调 */
  onClick: () => void;
}

/** 系统通知桥依赖 */
export interface Aria2SystemNotificationBridgeDeps {
  /** 读取最新通知偏好 */
  getPreferences: () => Aria2NotificationPreferences;
  /** 按任务标识读取当前任务 */
  getTask: (gid: string) => Aria2NotificationTaskView | null;
  /** 显示并聚焦主窗口 */
  showMainWindow: () => void;
  /** 定位到指定任务 */
  navigateToTask: (gid: string) => void;
  /** 回退到下载页 */
  navigateToDownloads: () => void;
  /** 在文件管理器中定位任务文件 */
  revealTaskInFolder: (task: Aria2NotificationTaskView) => Promise<void>;
  /** 投递系统通知 */
  notify: (payload: Aria2SystemNotificationPayload) => void;
  /** 告警日志 */
  warn: (message: string, error?: unknown) => void;
}

/** 系统通知桥实例 */
export interface Aria2SystemNotificationBridge {
  /** 投递一条已落库通知 */
  handle: (record: Aria2NotificationRecord) => void;
  /** 释放桥接器 */
  dispose: () => void;
}

/** 内存幂等键上限（防止长期运行无限增长） */
const MAX_DELIVERED_KEYS = 500;

/** 判断任务是否仍可定位 */
const isTaskAvailable = (
  task: Aria2NotificationTaskView | null,
): task is Aria2NotificationTaskView =>
  task !== null && task.status !== 'removed';

/**
 * 创建单一系统通知桥
 * 只按已落库通知记录投递，重复记录不会重复弹窗
 * @param deps 桥依赖
 * @returns 桥实例
 */
export const createAria2SystemNotificationBridge = (
  deps: Aria2SystemNotificationBridgeDeps,
): Aria2SystemNotificationBridge => {
  /** 是否已释放 */
  let disposed = false;
  /** 已投递通知键（sourceKey 优先，回退主键） */
  const delivered = new Set<string>();

  /** 处理系统通知点击 */
  const handleClick = async (
    record: Aria2NotificationRecord,
  ): Promise<void> => {
    if (disposed) {
      return;
    }
    try {
      const task = record.gid ? deps.getTask(record.gid) : null;
      // 完成任务优先定位文件，失败再回退主窗口任务定位
      if (record.category === 'task-complete' && isTaskAvailable(task)) {
        try {
          await deps.revealTaskInFolder(task);
          return;
        } catch (error) {
          if (disposed) {
            return;
          }
          deps.warn(
            `[Aria2-Notice] 定位任务文件失败: ${record.gid}`,
            error,
          );
        }
      }

      if (disposed) {
        return;
      }
      deps.showMainWindow();
      if (!record.gid) {
        return;
      }
      const latest = deps.getTask(record.gid);
      if (isTaskAvailable(latest)) {
        deps.navigateToTask(record.gid);
        return;
      }
      deps.navigateToDownloads();
    } catch (error) {
      deps.warn('[Aria2-Notice] 系统通知点击处理失败', error);
    }
  };

  /** 投递通知 */
  const handle = (record: Aria2NotificationRecord): void => {
    if (disposed) {
      return;
    }
    if (!isSystemNotificationEnabled(record.category, deps.getPreferences())) {
      return;
    }
    // 双重幂等：即使调用方重复投递同一记录也只弹一次
    const key = record.sourceKey ?? `id:${record.id}`;
    if (delivered.has(key)) {
      return;
    }
    try {
      deps.notify({
        title: record.title,
        body: record.body || '下载任务状态已更新',
        onClick: () => {
          void handleClick(record);
        },
      });
    } catch (error) {
      // 展示失败不登记幂等键，允许后续同一记录重新投递
      deps.warn('[Aria2-Notice] 系统通知展示失败', error);
      return;
    }
    if (delivered.size >= MAX_DELIVERED_KEYS) {
      delivered.clear();
    }
    delivered.add(key);
  };

  return {
    handle,
    dispose: () => {
      disposed = true;
      delivered.clear();
    },
  };
};
