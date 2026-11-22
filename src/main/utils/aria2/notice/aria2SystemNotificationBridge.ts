import type {
  Aria2NotificationRecord,
  Aria2TaskStatus,
} from '../types/monitor';
import {
  isSystemNotificationEnabled,
  type Aria2NotificationPreferences,
} from './aria2NotificationPolicy';
import {
  normalizeQuietHours,
  isWithinQuietHours,
  describeQuietHours,
  type Aria2QuietHoursSettings,
} from './aria2QuietHours';
import {
  sanitizeNotificationFailureReason,
  type Aria2NotificationDeliveryEvent,
} from './aria2NotificationDeliveryStatus';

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
  /** 投递系统通知；返回 false 表示展示失败 */
  notify: (payload: Aria2SystemNotificationPayload) => boolean | void;
  /** 告警日志 */
  warn: (message: string, error?: unknown) => void;
  /** 读取静默时段设置 */
  getQuietHours?: () => Aria2QuietHoursSettings;
  /** 读取当前时间 */
  now?: () => number;
  /** 记录投递结果 */
  recordDelivery?: (event: Aria2NotificationDeliveryEvent) => void;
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

  /** 安全记录投递结果，记录异常不影响通知主流程 */
  const recordDelivery = (
    event: Omit<Aria2NotificationDeliveryEvent, 'at'>,
  ): void => {
    if (!deps.recordDelivery) {
      return;
    }
    const now = deps.now ? deps.now() : Date.now();
    try {
      deps.recordDelivery({ ...event, at: now });
    } catch (error) {
      deps.warn('[Aria2-Notice] 通知投递状态记录失败', error);
    }
  };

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
      // 插件与任务添加本身不参与系统通知，不记为“开关关闭”
      if (
        record.category === 'task-complete' ||
        record.category === 'task-error' ||
        record.category === 'engine' ||
        record.category === 'tracker'
      ) {
        recordDelivery({
          outcome: 'suppressed',
          reasonCode: 'preference-disabled',
          reason: '系统通知开关已关闭',
        });
      }
      return;
    }
    const quietHours = normalizeQuietHours(deps.getQuietHours?.());
    const now = deps.now ? deps.now() : Date.now();
    if (isWithinQuietHours(quietHours, new Date(now))) {
      // 静默时段只跳过系统弹窗，站内通知在调用本桥前已落库
      recordDelivery({
        outcome: 'suppressed',
        reasonCode: 'quiet-hours',
        reason: `静默时段 ${describeQuietHours(quietHours)} 内跳过系统弹窗，站内通知已保留`,
      });
      return;
    }
    // 双重幂等：即使调用方重复投递同一记录也只弹一次
    const key = record.sourceKey ?? `id:${record.id}`;
    if (delivered.has(key)) {
      return;
    }
    let notifyResult: boolean | void;
    try {
      notifyResult = deps.notify({
        title: record.title,
        body: record.body || '下载任务状态已更新',
        onClick: () => {
          void handleClick(record);
        },
      });
    } catch (error) {
      // 展示失败不登记幂等键，允许后续同一记录重新投递
      deps.warn('[Aria2-Notice] 系统通知展示失败', error);
      recordDelivery({
        outcome: 'failed',
        reasonCode: 'show-failed',
        reason: sanitizeNotificationFailureReason(error),
      });
      return;
    }
    if (notifyResult === false) {
      // 通知窗内部已降级为日志，不登记幂等键，后续仍可重投
      deps.warn('[Aria2-Notice] 系统通知展示失败');
      recordDelivery({
        outcome: 'failed',
        reasonCode: 'show-failed',
        reason: '通知窗展示失败，已降级为站内通知',
      });
      return;
    }
    if (delivered.size >= MAX_DELIVERED_KEYS) {
      delivered.clear();
    }
    delivered.add(key);
    recordDelivery({
      outcome: 'delivered',
      reasonCode: 'delivered',
      reason: '系统通知已展示',
    });
  };

  return {
    handle,
    dispose: () => {
      disposed = true;
      delivered.clear();
    },
  };
};
