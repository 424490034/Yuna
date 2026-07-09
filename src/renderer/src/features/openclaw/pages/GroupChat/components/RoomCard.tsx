/**
 * 房间卡片组件
 * 展示房间名称、描述、状态、成员数、最后活跃时间、未读消息
 */
import { useCallback, useMemo } from 'react';
import { DeleteOutlined, TeamOutlined, ClockCircleOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import type { GroupRoom } from '../types/room';
import { RoomStatusMap } from '../types/room';
import { useRoomStore } from '../stores/roomStore';
import { useRoomDelete } from '../../../apis';
import { confirm } from '../../../../../components/confirm';
import {
  RoomCardWrapper,
  RoomCardHeader,
  RoomCardTitle,
  RoomCardDesc,
  RoomCardFooter,
  RoomCardStatus,
  RoomCardMeta,
  UnreadDot,
} from './RoomCardStyles';

/* 组件属性 */
interface RoomCardProps {
  /* 房间数据 */
  room: GroupRoom;
}

/* 格式化时间戳为可读时间 */
const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  /* 一分钟内 */
  if (diffMs < 60_000) return '刚刚';
  /* 一小时内 */
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}分钟前`;
  /* 一天内 */
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)}小时前`;
  /* 超过一天显示日期 */
  return `${date.getMonth() + 1}/${date.getDate()}`;
};

/* 房间卡片组件 */
export function RoomCard({ room }: RoomCardProps) {
  /* Store 操作 */
  const activeRoomId = useRoomStore((s) => s.activeRoomId);
  const setActiveRoomId = useRoomStore((s) => s.setActiveRoomId);
  const removeRoom = useRoomStore((s) => s.removeRoom);

  /* 删除房间 API */
  const [, deleteRoomFetch] = useRoomDelete();

  /* 是否为当前活跃房间 */
  const isActive = useMemo(
    () => activeRoomId === room.id,
    [activeRoomId, room.id],
  );

  /* 是否为活跃状态 */
  const isRoomActive = useMemo(
    () => room.status === RoomStatusMap.Active,
    [room.status],
  );

  /* 状态文案 */
  const statusText = useMemo(
    () => (isRoomActive ? '活跃' : '归档'),
    [isRoomActive],
  );

  /* 格式化的最后活跃时间 */
  const lastActiveText = useMemo(
    () => formatTime(room.lastActiveAt),
    [room.lastActiveAt],
  );

  /* 点击卡片切换活跃房间 */
  const handleClick = useCallback(() => {
    setActiveRoomId(room.id);
  }, [room.id, setActiveRoomId]);

  /* 删除房间确认 */
  const handleDelete = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      confirm({
        title: '删除房间',
        content: `确定要删除房间「${room.name}」吗？此操作无法撤销。`,
        okType: 'danger',
        okText: '删除',
        cancelText: '取消',
        onOk: async () => {
          await deleteRoomFetch({ data: { roomId: room.id } });
          removeRoom(room.id);
        },
      });
    },
    [room.id, room.name, deleteRoomFetch, removeRoom],
  );

  return (
    <RoomCardWrapper onClick={handleClick} style={isActive ? { borderColor: 'var(--primary)' } : undefined}>
      {/* 未读消息红点 */}
      {room.unreadCount > 0 && <UnreadDot $count={room.unreadCount}>{room.unreadCount}</UnreadDot>}

      <RoomCardHeader>
        <RoomCardTitle>{room.name}</RoomCardTitle>
        <Button
          type="text"
          icon={<DeleteOutlined />}
          onClick={handleDelete}
        />
      </RoomCardHeader>

      {/* 房间描述 */}
      <RoomCardDesc>{room.description || '暂无描述'}</RoomCardDesc>

      <RoomCardFooter>
        {/* 状态标签 */}
        <RoomCardStatus $isActive={isRoomActive}>{statusText}</RoomCardStatus>

        {/* 元信息 */}
        <RoomCardMeta>
          <span>
            <TeamOutlined style={{ marginRight: 4 }} />
            {room.members.length}
          </span>
          <span>
            <ClockCircleOutlined style={{ marginRight: 4 }} />
            {lastActiveText}
          </span>
        </RoomCardMeta>
      </RoomCardFooter>
    </RoomCardWrapper>
  );
}
