/**
 * 提及通知面板组件
 * 展示提及事件列表，支持标记已读、跳转定位
 * 参照Botgroup.chat的通知面板设计
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { CloseOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { ThemeColor as WhiteColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { useMentionStore } from '../stores/mentionStore';
import { useMentionEvents, useMentionMarkRead } from '../../../apis';

/* 面板容器 */
const PanelWrapper = styled.div<{ $visible: boolean }>`
  position: absolute;
  top: 0;
  right: 0;
  width: 320px;
  min-width: 320px;
  height: 100%;
  border-left: 1px solid ${WhiteColor.BorderColorTwo};
  background: ${WhiteColor.White};
  z-index: 50;
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
  flex-direction: column;
`;

/* 面板头部 */
const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid ${WhiteColor.BorderColorTwo};
`;

/* 面板标题 */
const PanelTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.TextPrimary};
`;

/* 关闭按钮 */
const CloseBtn = styled(CloseOutlined)`
  font-size: 14px;
  color: ${WhiteColor.TextSecondary};
  cursor: pointer;

  &:hover {
    color: ${WhiteColor.TextPrimary};
  }
`;

/* 全部已读按钮 */
const MarkAllBtn = styled.span`
  font-size: ${FontSize.Small};
  color: ${WhiteColor.Primary};
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

/* 事件列表 */
const EventList = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 8px;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: ${WhiteColor.BorderColorTwo};
    border-radius: 2px;
  }
`;

/* 事件条目 */
const EventItem = styled.div<{ $isRead: boolean }>`
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
  border-radius: 8px;
  cursor: pointer;
  background: ${({ $isRead }) =>
    $isRead ? 'transparent' : WhiteColor.PrimaryLight};
  margin-bottom: 4px;
  transition: background-color 0.15s ease;

  &:hover {
    background: rgba(0, 0, 0, 0.04);
  }
`;

/* 事件头部 */
const EventHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
`;

/* 提及者名称 */
const FromName = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${WhiteColor.Primary};
`;

/* 时间信息 */
const TimeInfo = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${WhiteColor.TextDesc};
`;

/* 事件内容 */
const EventContent = styled.span`
  font-size: ${FontSize.Small};
  color: ${WhiteColor.TextSecondary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 空状态 */
const EmptyState = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: ${WhiteColor.TextDesc};
  font-size: ${FontSize.Small};
`;

/* 格式化时间 */
function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${d.getMinutes().toString().padStart(2, '0')}`;
}

/* 组件属性 */
interface MentionNotificationPanelProps {
  /* 当前房间ID */
  roomId: string;
  /* 是否可见 */
  visible: boolean;
  /* 关闭回调 */
  onClose: () => void;
  /* 跳转消息回调 */
  onNavigate: (messageId: string) => void;
}

/**
 * 提及通知面板组件
 */
export const MentionNotificationPanel: React.FC<
  MentionNotificationPanelProps
> = ({ roomId, visible, onClose, onNavigate }) => {
  /* Store */
  const mentionEvents = useMentionStore((s) => s.mentionEvents);
  const setMentionEvents = useMentionStore((s) => s.setMentionEvents);
  const markMentionRead = useMentionStore((s) => s.markMentionRead);
  const markRoomMentionsRead = useMentionStore((s) => s.markRoomMentionsRead);

  /* API */
  const [, mentionEventsFetch] = useMentionEvents();
  const [, mentionMarkReadFetch] = useMentionMarkRead();

  /* 用ref保存mentionEventsFetch避免useEffect无限循环 */
  const loadEventsRef = useRef(mentionEventsFetch);
  loadEventsRef.current = mentionEventsFetch;

  /* 加载提及事件 */
  useEffect(() => {
    if (visible && roomId) {
      loadEventsRef.current({ data: { roomId, limit: 50 } }).then((res) => {
        if (res?.data?.success && res.data.data) {
          setMentionEvents(res.data.data.events);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, roomId]);

  /* 点击事件条目 */
  const handleEventClick = useCallback(
    (eventId: string, messageId: string) => {
      markMentionRead(eventId);
      mentionMarkReadFetch({ data: { eventIds: [eventId] } });
      onNavigate(messageId);
    },
    [markMentionRead, mentionMarkReadFetch, onNavigate],
  );

  /* 标记全部已读 */
  const handleMarkAllRead = useCallback(() => {
    markRoomMentionsRead(roomId);
    mentionMarkReadFetch({ data: { eventIds: [], roomId } });
  }, [roomId, markRoomMentionsRead, mentionMarkReadFetch]);

  if (!visible) return null;

  return (
    <PanelWrapper $visible={visible}>
      <PanelHeader>
        <PanelTitle>提及通知</PanelTitle>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {mentionEvents.some((e) => !e.isRead) && (
            <MarkAllBtn onClick={handleMarkAllRead}>全部已读</MarkAllBtn>
          )}
          <CloseBtn onClick={onClose} />
        </div>
      </PanelHeader>
      <EventList>
        {mentionEvents.length === 0 ? (
          <EmptyState>暂无提及通知</EmptyState>
        ) : (
          mentionEvents.map((event) => (
            <EventItem
              key={event.id}
              $isRead={event.isRead}
              onClick={() => handleEventClick(event.id, event.messageId)}
            >
              <EventHeader>
                <FromName>@{event.toRoleName}</FromName>
                <TimeInfo>{formatTime(event.timestamp)}</TimeInfo>
              </EventHeader>
              <EventContent>
                {event.fromRoleId
                  ? `被 ${event.fromRoleId} 提及`
                  : '被用户提及'}
              </EventContent>
            </EventItem>
          ))
        )}
      </EventList>
    </PanelWrapper>
  );
};
