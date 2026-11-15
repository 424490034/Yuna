import { t } from '../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import {
  CheckCheck,
  CircleAlert,
  CircleCheck,
  Info,
  ListFilter,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { PanelShell } from '../../components/Shell/PanelShell';
import { Toolbar, ToolbarGroup, ToolbarButton } from '../../components/Shell/Toolbar';
import { DownloaderEmpty, Spinner } from '../../components/ui/Feedback';
import { DownloaderTheme } from '../../styles/tokens';
import {
  useClearNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useQueryNotifications,
  useRemoveNotification,
} from '../../../../apis/aria2/downloader';
import {
  useGetActiveTaskList,
  useGetStoppedTaskList,
  useGetWaitingTaskList,
} from '../../../../apis/aria2/query';
import { useGetEngineStatus } from '../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { useMessage } from '../../../../hooks/useMessage';
import type { Aria2NotificationRecord } from '../../../../../../main/utils/aria2/types/monitor';

/** 任务存在性快照字段 */
const TASK_SNAPSHOT_KEYS = ['gid', 'status'];

/** 相对时间刷新间隔（毫秒） */
const RELATIVE_TIME_INTERVAL = 60 * 1000;

/** 列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  padding-bottom: 8px;

  &:empty {
    border: none;
  }
`;

/** 行 */
const Row = styled.div<{ $unread: boolean }>`
  display: grid;
  grid-template-columns: 8px 20px minmax(0, 1fr) auto 32px;
  align-items: start;
  gap: 10px;
  min-height: 64px;
  padding: 12px 8px 12px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 55%, transparent);
  background: ${(props) =>
    props.$unread
      ? 'color-mix(in srgb, var(--dl-muted) 20%, transparent)'
      : 'transparent'};

  &:hover {
    background: color-mix(in srgb, var(--dl-muted) 60%, transparent);
  }

  &:last-child {
    border-bottom: none;
  }
`;

/** 未读点 */
const UnreadDot = styled.span<{ $visible: boolean }>`
  width: 6px;
  height: 6px;
  margin-top: 7px;
  border-radius: 50%;
  background: ${(props) => (props.$visible ? '#0284c7' : 'transparent')};
`;

/** 图标 */
const IconWrap = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 20px;

  & > svg {
    width: 16px;
    height: 16px;
  }
`;

/** 内容 */
const Content = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 4px;
`;

/** 标题 */
const Title = styled.button<{ $unread: boolean }>`
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${(props) =>
    props.$unread
      ? DownloaderTheme.fontWeight.semibold
      : DownloaderTheme.fontWeight.regular};
  text-align: left;
  cursor: pointer;
  overflow-wrap: anywhere;
`;

/** 正文 */
const Body = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

/** 元信息 */
const Meta = styled.span`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
`;

/** 时间 */
const Time = styled.time`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
`;

/** 任务缺失提示 */
const Missing = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-destructive);
  white-space: nowrap;
`;

/** 删除按钮 */
const RemoveButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;
  opacity: 0;

  ${Row}:hover & {
    opacity: 1;
  }

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-destructive);
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 底部 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 通知图标属性 */
interface NotificationIconProps {
  /** 通知记录 */
  item: Aria2NotificationRecord;
}

/**
 * 通知类型图标
 * @param props 图标属性
 * @returns 图标元素
 */
const NotificationIcon: React.FC<NotificationIconProps> = ({
  item,
}: NotificationIconProps) => {
  if (item.category === 'task-complete') {
    return (
      <IconWrap>
        <CircleCheck />
      </IconWrap>
    );
  }
  if (item.severity === 'error') {
    return (
      <IconWrap>
        <CircleAlert />
      </IconWrap>
    );
  }
  if (item.severity === 'warning') {
    return (
      <IconWrap>
        <TriangleAlert />
      </IconWrap>
    );
  }
  return (
    <IconWrap>
      <Info />
    </IconWrap>
  );
};

/**
 * 相对时间
 * @param time 时间戳
 * @returns 相对时间文本
 */
const relativeTime = (time: number, now: number) => {
  const diff = now - time;
  if (diff < 60 * 1000) {
    return t("Just now");
  }
  if (diff < 60 * 60 * 1000) {
    return t("{0} minutes ago", { "0": Math.floor(diff / 60000) });
  }
  if (diff < 24 * 60 * 60 * 1000) {
    return t("{0} hours ago", { "0": Math.floor(diff / 3600000) });
  }
  return new Date(time).toLocaleDateString();
};

/**
 * 通知中心页
 * @returns 通知页元素
 */
export const NotificationsPage: React.FC = () => {
  const { navigate, setFocusTaskId } = useDownloadCenterNav();
  const message = useMessage();
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [missingTaskIds, setMissingTaskIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [notificationsResult, refetchNotifications] = useQueryNotifications({
    limit: 100,
    onlyUnread: false,
  });
  const [, markRead] = useMarkNotificationRead();
  const [, markAllRead] = useMarkAllNotificationsRead();
  const [, removeNotification] = useRemoveNotification();
  const [, clearNotifications] = useClearNotifications();
  const [engineStatusResult] = useGetEngineStatus();
  const [activeResult] = useGetActiveTaskList({ keys: TASK_SNAPSHOT_KEYS });
  const [waitingResult] = useGetWaitingTaskList({ keys: TASK_SNAPSHOT_KEYS });
  const [stoppedResult] = useGetStoppedTaskList({ keys: TASK_SNAPSHOT_KEYS });

  // 仅未读状态镜像，供异步刷新读取最新值
  const onlyUnreadRef = useRef(onlyUnread);
  onlyUnreadRef.current = onlyUnread;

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

  // 分钟级刷新相对时间
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, RELATIVE_TIME_INTERVAL);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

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

  const items = notificationsResult.data?.list ?? [];
  const unread = notificationsResult.data?.unread ?? 0;
  const taskSnapshotReady =
    Boolean(engineStatusResult.data?.rpcReady) &&
    (activeResult.data !== undefined ||
      waitingResult.data !== undefined ||
      stoppedResult.data !== undefined);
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

  // 全部已读
  const handleMarkAll = useCallback(async () => {
    setBusy(true);
    try {
      await markAllRead({ data: { all: true } });
      await reload();
    } catch (err) {
      message.error((err as Error).message || t("Failed to mark all as read"));
    } finally {
      setBusy(false);
    }
  }, [markAllRead, message, reload]);

  // 清空
  const handleClear = useCallback(async () => {
    setBusy(true);
    try {
      await clearNotifications({ data: null });
      await reload();
      message.success(t("Notifications cleared"));
    } catch (err) {
      message.error((err as Error).message || t("Failed to clear notifications"));
    } finally {
      setBusy(false);
    }
  }, [clearNotifications, message, reload]);

  // 删除单条
  const handleRemove = useCallback(
    async (item: Aria2NotificationRecord) => {
      setBusy(true);
      try {
        await removeNotification({ data: { id: item.id } });
        await reload();
      } catch (err) {
        message.error((err as Error).message || t("Failed to delete notification"));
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
    const next = !onlyUnreadRef.current;
    setBusy(true);
    try {
      onlyUnreadRef.current = next;
      setOnlyUnread(next);
      await reload(next);
    } catch (err) {
      message.error((err as Error).message || t("Failed to filter notifications"));
    } finally {
      setBusy(false);
    }
  }, [busy, message, reload]);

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
        if (!item.gid) {
          await reload();
          return;
        }
        if (isTaskMissing(item)) {
          setMissingTaskIds((prev) => {
            const next = new Set(prev);
            next.add(item.gid ?? '');
            return next;
          });
          message.warning(t("The task was removed and cannot be located"));
          return;
        }
        setFocusTaskId(item.gid);
        navigate('downloads');
      } catch (err) {
        message.error((err as Error).message || t("Failed to open notification"));
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      isTaskMissing,
      markRead,
      message,
      navigate,
      reload,
      setFocusTaskId,
    ],
  );

  return (
    <PanelShell
      title={t("Notification center")}
      actions={
        <Toolbar>
          <ToolbarGroup>
            <ToolbarButton
              label={onlyUnread ? t("Show all") : t("Unread only")}
              icon={<ListFilter />}
              disabled={busy}
              onClick={handleToggleUnread}
            />
            <ToolbarButton
              label={t("Mark all read")}
              icon={<CheckCheck />}
              disabled={unread === 0 || busy}
              onClick={handleMarkAll}
            />
            <ToolbarButton
              label={t("Clear notifications")}
              icon={<Trash2 />}
              disabled={items.length === 0 || busy}
              onClick={handleClear}
            />
          </ToolbarGroup>
        </Toolbar>
      }
      footer={
        <Footer>
          <span>{unread} {t("unread")}</span>
          <span>{t("Total")} {items.length} {t("notifications")}</span>
        </Footer>
      }
    >
      {notificationsResult.loading ? (
        <Spinner $size={16} />
      ) : items.length === 0 ? (
        <DownloaderEmpty
          title={t("No notifications")}
          description={t("Completed, failed and engine events appear here")}
        />
      ) : (
        <List>
          {items.map((item) => (
            <Row key={item.id} $unread={!item.isRead}>
              <UnreadDot $visible={!item.isRead} />
              <NotificationIcon item={item} />
              <Content>
                <Title
                  type="button"
                  $unread={!item.isRead}
                  disabled={busy}
                  onClick={() => handleOpen(item)}
                >
                  {item.title}
                </Title>
                {item.body ? <Body>{item.body}</Body> : null}
              </Content>
              <Meta>
                <Time dateTime={new Date(item.createTime).toISOString()}>
                  {relativeTime(item.createTime, now)}
                </Time>
                {isTaskMissing(item) ? (
                  <Missing>{t("Task removed")}</Missing>
                ) : null}
              </Meta>
              <RemoveButton
                type="button"
                aria-label={t("Delete notification")}
                disabled={busy}
                onClick={() => handleRemove(item)}
              >
                <Trash2 />
              </RemoveButton>
            </Row>
          ))}
        </List>
      )}
    </PanelShell>
  );
};
