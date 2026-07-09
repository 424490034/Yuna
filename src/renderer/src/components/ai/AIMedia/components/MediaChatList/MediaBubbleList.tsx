import React, { useCallback, useMemo } from 'react';
import { Actions, Bubble } from '@ant-design/x';
import type { BubbleListProps } from '@ant-design/x';
import { Avatar } from 'antd';
import {
  UserOutlined,
  VideoCameraOutlined,
  PictureOutlined,
  CustomerServiceOutlined,
  ReloadOutlined,
  CopyOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { PieTwo } from '@icon-park/react';

type MediaBubbleListProps = {
  kind: 'image' | 'video' | 'music';
  items: BubbleListProps['items'];
  lastAssistantKey: string | null;
  lastUserKey: string | null;
  onRetryTaskProgress: (messageKey: string) => void;
  onRegenerate: (messageKey: string) => void;
  onCopy: (messageKey: string) => void;
  onDelete: (messageKey: string) => void;
};

export const MediaBubbleList: React.FC<MediaBubbleListProps> = ({
  kind,
  items,
  lastAssistantKey,
  lastUserKey,
  onRetryTaskProgress,
  onRegenerate,
  onCopy,
  onDelete,
}) => {
  const handleAssistantActionClick = useCallback(
    (actionKey: string, messageKey: string) => {
      if (actionKey === 'retry') onRegenerate(messageKey);
      if (actionKey === 'retry-progress') onRetryTaskProgress(messageKey);
      if (actionKey === 'copy') onCopy(messageKey);
      if (actionKey === 'delete') onDelete(messageKey);
    },
    [onCopy, onDelete, onRegenerate, onRetryTaskProgress],
  );

  const handleUserActionClick = useCallback(
    (actionKey: string, messageKey: string) => {
      if (actionKey === 'retry') onRegenerate(messageKey);
      if (actionKey === 'copy') onCopy(messageKey);
      if (actionKey === 'delete') onDelete(messageKey);
    },
    [onCopy, onDelete, onRegenerate],
  );

  const role: BubbleListProps['role'] = useMemo(() => {
    return {
      assistant: (data) => {
        const key = String(data.key);
        const assistantActionItems = [
          { key: 'retry', icon: <ReloadOutlined />, label: '重新生成' },
          ...(kind === 'video' || kind === 'music'
            ? [
                {
                  key: 'retry-progress',
                  icon: <PieTwo />,
                  label: '查询进度',
                },
              ]
            : []),
          { key: 'copy', icon: <CopyOutlined />, label: '复制' },
          { key: 'delete', icon: <DeleteOutlined />, label: '删除' },
        ];

        return {
          typing: false,
          header: 'AI',
          avatar: () => (
            <Avatar
              icon={
                kind === 'image' ? (
                  <PictureOutlined />
                ) : kind === 'video' ? (
                  <VideoCameraOutlined />
                ) : (
                  <CustomerServiceOutlined />
                )
              }
            />
          ),
          footer:
            data.key === lastAssistantKey ? (
              <Actions
                items={assistantActionItems}
                onClick={(item) => {
                  handleAssistantActionClick(String(item.key), key);
                }}
              />
            ) : undefined,
        };
      },
      user: (data) => {
        const key = String(data.key);
        return {
          placement: 'end',
          typing: false,
          header: '用户',
          avatar: () => <Avatar icon={<UserOutlined />} />,
          footer:
            data.key === lastUserKey ? (
              <Actions
                items={[
                  { key: 'retry', icon: <ReloadOutlined />, label: '重新生成' },
                  { key: 'copy', icon: <CopyOutlined />, label: '复制' },
                  { key: 'delete', icon: <DeleteOutlined />, label: '删除' },
                ]}
                onClick={(item) => {
                  handleUserActionClick(String(item.key), key);
                }}
              />
            ) : undefined,
        };
      },
    };
  }, [
    handleAssistantActionClick,
    handleUserActionClick,
    kind,
    lastAssistantKey,
    lastUserKey,
  ]);

  return (
    <Bubble.List
      items={items}
      styles={{
        bubble: {
          maxWidth: '100%',
        },
        content: {
          maxWidth: 720,
        },
      }}
      role={role}
    />
  );
};
