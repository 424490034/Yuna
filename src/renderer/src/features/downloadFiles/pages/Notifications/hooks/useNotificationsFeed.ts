import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryNotifications } from '../../../../../apis/aria2/downloader';
import {
  useGetActiveTaskList,
  useGetStoppedTaskList,
  useGetWaitingTaskList,
} from '../../../../../apis/aria2/query';
import { useGetEngineStatus } from '../../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type { Aria2NotificationRecord } from '../../../../../../../main/utils/aria2/types/monitor';

/** 任务存在性快照字段 */
const TASK_SNAPSHOT_KEYS = ['gid', 'status'];

/** 通知数据结果 */
export interface NotificationsFeedResult {
  /** 是否仅显示未读 */
  onlyUnread: boolean;
  /** 更新仅未读状态 */
  setOnlyUnread: (next: boolean) => void;
  /** 通知记录 */
  items: Aria2NotificationRecord[];
  /** 未读数量 */
  unread: number;
  /** 是否已有通知数据 */
  hasNotifications: boolean;
  /** 是否仍处于首次加载 */
  loadPending: boolean;
  /** 查询是否出错 */
  hasError: boolean;
  /** 查询错误文案 */
  loadErrorText?: string;
  /** 是否重试中 */
  retrying: boolean;
  /** 按筛选重新拉取通知 */
  reload: (nextOnlyUnread?: boolean) => Promise<unknown>;
  /** 重试加载通知列表 */
  handleRetryLoad: () => Promise<void>;
  /** 判断任务是否已缺失 */
  isTaskMissing: (item: Aria2NotificationRecord) => boolean;
  /** 标记任务为缺失 */
  markTaskMissing: (gid: string) => void;
}

/**
 * 通知数据与存在性快照
 * @returns 通知数据结果
 */
export const useNotificationsFeed = (): NotificationsFeedResult => {
  // 是否仅显示未读
  const [onlyUnread, setOnlyUnreadState] = useState(false);
  // 仅未读状态镜像，供异步刷新读取最新值
  const onlyUnreadRef = useRef(onlyUnread);
  // 缺失任务集合
  const [missingTaskIds, setMissingTaskIds] = useState<Set<string>>(
    () => new Set(),
  );
  // 列表重新加载中
  const [retrying, setRetrying] = useState(false);
  const [notificationsResult, refetchNotifications] = useQueryNotifications({
    limit: 100,
    onlyUnread: false,
  });
  const [engineStatusResult] = useGetEngineStatus();
  const [activeResult] = useGetActiveTaskList({ keys: TASK_SNAPSHOT_KEYS });
  const [waitingResult] = useGetWaitingTaskList({ keys: TASK_SNAPSHOT_KEYS });
  const [stoppedResult] = useGetStoppedTaskList({ keys: TASK_SNAPSHOT_KEYS });

  // 更新仅未读状态并同步镜像
  const setOnlyUnread = useCallback((next: boolean) => {
    onlyUnreadRef.current = next;
    setOnlyUnreadState(next);
  }, []);

  // 按当前筛选重新拉取通知
  const reload = useCallback(
    (nextOnlyUnread = onlyUnreadRef.current) =>
      refetchNotifications({
        data: { limit: 100, onlyUnread: nextOnlyUnread },
      }),
    [refetchNotifications],
  );

  // 用 ref 保存刷新函数
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  // 重试加载通知列表
  const handleRetryLoad = useCallback(async () => {
    if (retrying) {
      return;
    }
    setRetrying(true);
    try {
      await reload();
    } catch {
      // 失败原因由查询错误态展示
    } finally {
      setRetrying(false);
    }
  }, [reload, retrying]);

  // 订阅通知变更
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as { type?: string } | undefined;
        if (
          payload?.type === 'notification-added' ||
          payload?.type === 'notifications-changed'
        ) {
          void reloadRef.current();
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  // 通知记录
  const items = notificationsResult.data?.list ?? [];
  // 未读数量
  const unread = notificationsResult.data?.unread ?? 0;
  // 是否已有通知数据
  const hasNotifications = items.length > 0;
  // 是否仍处于首次加载
  const loadPending =
    notificationsResult.loading ||
    (notificationsResult.data === undefined && !notificationsResult.error);
  // 查询错误文案
  const loadErrorText = notificationsResult.error?.message;
  // 查询是否出错
  const hasError = Boolean(notificationsResult.error);
  // 任务快照是否就绪
  const taskSnapshotReady =
    Boolean(engineStatusResult.data?.rpcReady) &&
    (activeResult.data !== undefined ||
      waitingResult.data !== undefined ||
      stoppedResult.data !== undefined);

  // 可用任务标识集合
  const availableTaskIds = useMemo(() => {
    const ids = new Set<string>();
    [activeResult.data, waitingResult.data, stoppedResult.data].forEach(
      (tasks) => {
        (tasks ?? []).forEach((task) => {
          if (task.status !== 'removed') {
            ids.add(task.gid);
          }
        });
      },
    );
    return ids;
  }, [activeResult.data, waitingResult.data, stoppedResult.data]);

  // 判断任务是否已缺失
  const isTaskMissing = useCallback(
    (item: Aria2NotificationRecord): boolean => {
      if (!item.gid) {
        return false;
      }
      if (missingTaskIds.has(item.gid)) {
        return true;
      }
      return taskSnapshotReady && !availableTaskIds.has(item.gid);
    },
    [availableTaskIds, missingTaskIds, taskSnapshotReady],
  );

  // 标记任务为缺失
  const markTaskMissing = useCallback((gid: string) => {
    setMissingTaskIds((prev) => {
      const next = new Set(prev);
      next.add(gid);
      return next;
    });
  }, []);

  return {
    onlyUnread,
    setOnlyUnread,
    items,
    unread,
    hasNotifications,
    loadPending,
    hasError,
    loadErrorText,
    retrying,
    reload,
    handleRetryLoad,
    isTaskMissing,
    markTaskMissing,
  };
};
