import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  CheckCheck,
  CircleAlert,
  CircleCheck,
  Info,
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
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { useMessage } from '../../../../hooks/useMessage';
import type { Aria2NotificationRecord } from '../../../../../../main/utils/aria2/types/monitor';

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

/** 时间 */
const Time = styled.time`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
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
const relativeTime = (time: number) => {
  const diff = Date.now() - time;
  if (diff < 60 * 1000) {
    return '刚刚';
  }
  if (diff < 60 * 60 * 1000) {
    return `${Math.floor(diff / 60000)} 分钟前`;
  }
  if (diff < 24 * 60 * 60 * 1000) {
    return `${Math.floor(diff / 3600000)} 小时前`;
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
  const [notificationsResult, refetchNotifications] = useQueryNotifications({
    limit: 100,
  });
  const [, markRead] = useMarkNotificationRead();
  const [, markAllRead] = useMarkAllNotificationsRead();
  const [, removeNotification] = useRemoveNotification();
  const [, clearNotifications] = useClearNotifications();
  const [busy, setBusy] = useState(false);

  // 用 ref 保存刷新函数
  const refetchRef = useRef(refetchNotifications);
  refetchRef.current = refetchNotifications;

  // 订阅通知变更
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as { type?: string } | undefined;
        if (payload?.type === 'notification-added' || payload?.type === 'notifications-changed') {
          void refetchRef.current();
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  const items = notificationsResult.data?.list ?? [];
  const unread = notificationsResult.data?.unread ?? 0;

  // 全部已读
  const handleMarkAll = useCallback(async () => {
    setBusy(true);
    try {
      await markAllRead({ data: { all: true } });
      await refetchNotifications();
    } catch (err) {
      message.error((err as Error).message || '全部已读失败');
    } finally {
      setBusy(false);
    }
  }, [markAllRead, message, refetchNotifications]);

  // 清空
  const handleClear = useCallback(async () => {
    setBusy(true);
    try {
      await clearNotifications({ data: null });
      await refetchNotifications();
      message.success('通知已清空');
    } catch (err) {
      message.error((err as Error).message || '清空通知失败');
    } finally {
      setBusy(false);
    }
  }, [clearNotifications, message, refetchNotifications]);

  // 删除单条
  const handleRemove = useCallback(
    async (item: Aria2NotificationRecord) => {
      setBusy(true);
      try {
        await removeNotification({ data: { id: item.id } });
        await refetchNotifications();
      } catch (err) {
        message.error((err as Error).message || '删除通知失败');
      } finally {
        setBusy(false);
      }
    },
    [message, refetchNotifications, removeNotification],
  );

  // 打开通知
  const handleOpen = useCallback(
    async (item: Aria2NotificationRecord) => {
      try {
        if (!item.isRead) {
          await markRead({ data: { id: item.id } });
        }
        if (item.gid) {
          setFocusTaskId(item.gid);
          navigate('downloads');
        } else {
          await refetchNotifications();
        }
      } catch (err) {
        message.error((err as Error).message || '打开通知失败');
      }
    },
    [markRead, message, navigate, refetchNotifications, setFocusTaskId],
  );

  return (
    <PanelShell
      title="通知中心"
      actions={
        <Toolbar>
          <ToolbarGroup>
            <ToolbarButton
              label="全部已读"
              icon={<CheckCheck />}
              disabled={unread === 0 || busy}
              onClick={handleMarkAll}
            />
            <ToolbarButton
              label="清空通知"
              icon={<Trash2 />}
              disabled={items.length === 0 || busy}
              onClick={handleClear}
            />
          </ToolbarGroup>
        </Toolbar>
      }
      footer={
        <Footer>
          <span>{unread} 条未读</span>
          <span>共 {items.length} 条通知</span>
        </Footer>
      }
    >
      {notificationsResult.loading ? (
        <Spinner $size={16} />
      ) : items.length === 0 ? (
        <DownloaderEmpty
          title="暂无通知"
          description="任务完成、失败与引擎事件会显示在这里"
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
                  onClick={() => handleOpen(item)}
                >
                  {item.title}
                </Title>
                {item.body ? <Body>{item.body}</Body> : null}
              </Content>
              <Time dateTime={new Date(item.createTime).toISOString()}>
                {relativeTime(item.createTime)}
              </Time>
              <RemoveButton
                type="button"
                aria-label="删除通知"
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
