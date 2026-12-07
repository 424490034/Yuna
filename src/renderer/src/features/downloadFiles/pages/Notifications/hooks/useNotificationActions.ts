import { useCallback, useRef, useState } from 'react';
import { t } from '../../../i18n';
import { useMessage } from '../../../../../hooks/useMessage';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import {
  useClearNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useRemoveNotification,
} from '../../../../../apis/aria2/downloader';
import type { Aria2NotificationRecord } from '../../../../../../../main/utils/aria2/types/monitor';

/** 通知操作参数 */
export interface UseNotificationActionsOptions {
  /** 是否仅显示未读 */
  onlyUnread: boolean;
  /** 更新仅未读状态 */
  setOnlyUnread: (next: boolean) => void;
  /** 按筛选重新拉取通知 */
  reload: (nextOnlyUnread?: boolean) => Promise<unknown>;
  /** 判断任务是否已缺失 */
  isTaskMissing: (item: Aria2NotificationRecord) => boolean;
  /** 标记任务为缺失 */
  markTaskMissing: (gid: string) => void;
}

/** 通知操作结果 */
export interface NotificationActionsResult {
  /** 是否处理中 */
  busy: boolean;
  /** 是否清空中 */
  clearing: boolean;
  /** 清空确认框是否打开 */
  clearConfirmOpen: boolean;
  /** 清空失败信息 */
  clearError: string;
  /** 全部已读 */
  handleMarkAll: () => Promise<void>;
  /** 清空通知 */
  handleClear: () => Promise<void>;
  /** 删除单条通知 */
  handleRemove: (item: Aria2NotificationRecord) => Promise<void>;
  /** 切换仅未读 */
  handleToggleUnread: () => Promise<void>;
  /** 打开通知 */
  handleOpen: (item: Aria2NotificationRecord) => Promise<void>;
  /** 打开清空确认框 */
  openClearConfirm: () => void;
  /** 取消清空确认框 */
  handleCancelClear: () => void;
}

/**
 * 通知交互操作
 * @param options 操作参数
 * @returns 通知操作结果
 */
export const useNotificationActions = (
  options: UseNotificationActionsOptions,
): NotificationActionsResult => {
  const {
    onlyUnread,
    setOnlyUnread,
    reload,
    isTaskMissing,
    markTaskMissing,
  } = options;
  const { navigate, setFocusTaskId, setFocusGroupId } = useDownloadCenterNav();
  const message = useMessage();
  // 操作处理中
  const [busy, setBusy] = useState(false);
  // 清空请求进行中
  const [clearing, setClearing] = useState(false);
  // 清空请求同步锁，防止重复提交
  const clearingRef = useRef(false);
  // 清空通知确认框
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  // 清空失败信息，失败时保留确认框
  const [clearError, setClearError] = useState('');
  const [, markRead] = useMarkNotificationRead();
  const [, markAllRead] = useMarkAllNotificationsRead();
  const [, removeNotification] = useRemoveNotification();
  const [, clearNotifications] = useClearNotifications();

  // 全部已读
  const handleMarkAll = useCallback(async () => {
    setBusy(true);
    try {
      await markAllRead({ data: { all: true } });
      await reload();
    } catch (err) {
      message.error((err as Error).message || t('Failed to mark all as read'));
    } finally {
      setBusy(false);
    }
  }, [markAllRead, message, reload]);

  // 清空，等待请求结束后再关闭确认框
  const handleClear = useCallback(async () => {
    if (clearingRef.current || busy) {
      return;
    }
    clearingRef.current = true;
    setClearing(true);
    setBusy(true);
    try {
      await clearNotifications({ data: null });
      await reload();
      setClearError('');
      setClearConfirmOpen(false);
      message.success(t('Notifications cleared'));
    } catch (err) {
      const text =
        (err as Error).message || t('Failed to clear notifications');
      setClearError(text);
      message.error(text);
    } finally {
      clearingRef.current = false;
      setClearing(false);
      setBusy(false);
    }
  }, [busy, clearNotifications, message, reload]);

  // 删除单条
  const handleRemove = useCallback(
    async (item: Aria2NotificationRecord) => {
      setBusy(true);
      try {
        await removeNotification({ data: { id: item.id } });
        await reload();
      } catch (err) {
        message.error((err as Error).message || t('Failed to delete notification'));
      } finally {
        setBusy(false);
      }
    },
    [message, reload, removeNotification],
  );

  // 切换仅未读
  const handleToggleUnread = useCallback(async () => {
    if (busy) {
      return;
    }
    const next = !onlyUnread;
    setBusy(true);
    try {
      setOnlyUnread(next);
      await reload(next);
    } catch (err) {
      message.error((err as Error).message || t('Failed to filter notifications'));
    } finally {
      setBusy(false);
    }
  }, [busy, message, onlyUnread, reload, setOnlyUnread]);

  // 打开通知（带重复点击与任务缺失保护）
  const handleOpen = useCallback(
    async (item: Aria2NotificationRecord) => {
      if (busy) {
        return;
      }
      setBusy(true);
      try {
        if (!item.isRead) {
          await markRead({ data: { id: item.id } });
        }
        if (item.group) {
          setFocusTaskId(null);
          setFocusGroupId(item.group.id);
          navigate('downloads');
          return;
        }
        if (!item.gid) {
          // 无任务标识的媒体/原生下载通知直接回到下载列表
          if (item.category.startsWith('task-')) {
            navigate('downloads');
          }
          await reload();
          return;
        }
        if (isTaskMissing(item)) {
          markTaskMissing(item.gid);
          message.warning(t('The task was removed and cannot be located'));
          return;
        }
        setFocusTaskId(item.gid);
        navigate('downloads');
      } catch (err) {
        message.error((err as Error).message || t('Failed to open notification'));
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      isTaskMissing,
      markRead,
      markTaskMissing,
      message,
      navigate,
      reload,
      setFocusGroupId,
      setFocusTaskId,
    ],
  );

  // 打开清空确认框
  const openClearConfirm = useCallback(() => {
    setClearError('');
    setClearConfirmOpen(true);
  }, []);

  // 取消清空确认框
  const handleCancelClear = useCallback(() => {
    if (!clearing) {
      setClearConfirmOpen(false);
    }
  }, [clearing]);

  return {
    busy,
    clearing,
    clearConfirmOpen,
    clearError,
    handleMarkAll,
    handleClear,
    handleRemove,
    handleToggleUnread,
    handleOpen,
    openClearConfirm,
    handleCancelClear,
  };
};
