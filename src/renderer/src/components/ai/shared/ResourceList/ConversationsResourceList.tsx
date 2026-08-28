// info ConversationsResourceList - 基于 @ant-design/x Conversations 的会话列表面板
// info 使用 groupable 属性开启分组，按 Conversation.group 字段自动管理分组
// info 主题跟随 OperatingFloor 层级的 XProviderWrapper 自动切换深浅色
import React, { useMemo, useCallback, useRef } from 'react';
import { Conversations } from '@ant-design/x';
import { Input, Popconfirm } from 'antd';
import type { InputRef } from 'antd';
// info 主题化弹框实例（modal 跟随局部主题，避免静态调用逃逸 Provider）
import { useAiSharedStatic } from '../providers/useAiSharedStatic';
import {
  DeleteOutlined,
  EditOutlined,
  ClearOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type { ConversationItemType } from '@ant-design/x/es/conversations/interface';
import type { ConversationSessionItem } from '../hooks/useConversationSessions';

// info Props 接口
export interface ConversationsResourceListProps {
  // info 会话列表
  sessions: ConversationSessionItem[];
  // info 当前活跃会话 ID
  activeSessionId: string | null;
  // info 加载状态
  loading: boolean;
  // info 切换会话
  onSelect: (id: string) => void;
  // info 新建会话
  onNew: () => void;
  // info 删除会话
  onDelete?: (id: string) => void;
  // info 重命名会话
  onRename?: (id: string, title: string) => void;
  // info 清除全部会话
  onClearAll?: () => void;
}

// info 会话列表容器
const Container = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
`;

// info 会话列表滚动区
const ListWrapper = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background-color: var(--scrollbar-thumb, rgba(0, 0, 0, 0.18));
    border-radius: 9999px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background-color: var(--scrollbar-thumb-hover, rgba(0, 0, 0, 0.28));
  }
`;

// info 底部清除全部栏
const FooterBar = styled.div`
  padding: 4px 6px 8px;
  flex-shrink: 0;
`;

// info 清除全部触发条
const ClearAllTrigger = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border-radius: 8px;
  border: none;
  background-color: transparent;
  cursor: pointer;
  font-size: 13px;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent, var(--accent));
  }
`;

// info 格式化相对时间
function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;

  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth} 个月前`;

  return `${Math.floor(diffMonth / 12)} 年前`;
}

// info 获取时间桶分组
function getTimeBucket(timestamp: number): string {
  const now = Date.now();
  const diffMs = now - timestamp;
  const diffDay = Math.floor(diffMs / 86400000);

  if (diffDay < 1) return 'today';
  if (diffDay < 2) return 'yesterday';
  if (diffDay < 7) return 'this-week';
  return 'earlier';
}

// info 分组标签映射
const GROUP_LABELS: Record<string, string> = {
  today: '今天',
  yesterday: '昨天',
  'this-week': '本周',
  earlier: '更早',
};

/**
 * ConversationsResourceList - 基于 @ant-design/x Conversations 的会话列表面板。
 *
 * 使用 Conversations 组件的 groupable 属性开启分组管理，
 * 主题通过 OperatingFloor 层级的 XProviderWrapper 自动跟随 antd ConfigProvider 切换深浅色。
 */
export const ConversationsResourceList: React.FC<
  ConversationsResourceListProps
> = ({
  sessions,
  activeSessionId,
  loading,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onClearAll,
}) => {
  // info 将 ConversationSessionItem[] 映射为 ConversationItemType[]
  const items = useMemo<ConversationItemType[]>(
    () =>
      sessions.map((s) => ({
        key: s.id,
        group: getTimeBucket(s.lastActiveAt),
        label: (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              lineHeight: 1.3,
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 13,
              }}
            >
              {s.title || '新会话'}
            </span>
            <span
              style={{
                fontSize: 11,
                opacity: 0.6,
                marginTop: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {formatRelativeTime(s.lastActiveAt)}
              {s.messageCount > 0 ? ` · ${s.messageCount} 条` : ''}
            </span>
          </div>
        ),
      })),
    [sessions],
  );

  // info 选中回调——ref 守卫防止无限循环
  // info @ant-design/x Conversations 在 useLayoutEffect 中会调用 onActiveChange，
  // info 当 activeSessionId 为 null 时 key(undefined) !== activeSessionId(null) 恒为 true，
  // info 用 ref 记录上次处理的 key，确保同一 key 只触发一次
  const lastHandledKey = useRef<string | null>(null);
  const handleActiveChange = useCallback(
    (key: string) => {
      if (key && key !== lastHandledKey.current) {
        lastHandledKey.current = key;
        onSelect(key);
      }
    },
    [onSelect],
  );

  // info 是否允许重命名/删除
  const canRename = onRename !== undefined;
  const canDelete = onDelete !== undefined;

  // info 重命名弹窗——使用 ref 在主题化 modal.confirm 中获取 Input 值
  const { modal } = useAiSharedStatic();
  const handleRename = useCallback(
    (itemKey: string) => {
      const session = sessions.find((s) => s.id === itemKey);
      const currentTitle = session?.title || '';
      let inputRef: InputRef | null = null;

      // info 持有确认框句柄：Hook 实例无 destroyAll，回车场景用返回的 destroy 关闭
      const dialog = modal.confirm({
        title: '重命名会话',
        icon: null,
        content: (
          <Input
            ref={(ref) => {
              inputRef = ref;
            }}
            defaultValue={currentTitle}
            onPressEnter={() => {
              // info 回车确认
              const newTitle = inputRef?.input?.value?.trim() || currentTitle;
              onRename?.(itemKey, newTitle);
              dialog.destroy();
            }}
          />
        ),
        onOk: () => {
          const newTitle = inputRef?.input?.value?.trim() || currentTitle;
          onRename?.(itemKey, newTitle);
        },
        okText: '确认',
        cancelText: '取消',
      });
    },
    [sessions, onRename, modal],
  );

  // info 菜单配置
  const menu = useCallback(
    (item: ConversationItemType) => ({
      items: [
        ...(canRename
          ? [
              {
                key: 'rename',
                label: '重命名',
                icon: <EditOutlined />,
                onClick: () => handleRename(item.key),
              },
            ]
          : []),
        ...(canDelete
          ? [
              {
                key: 'delete',
                label: '删除',
                icon: <DeleteOutlined />,
                danger: true as const,
                onClick: () => onDelete!(item.key),
              },
            ]
          : []),
      ],
    }),
    [canRename, canDelete, onDelete, handleRename],
  );

  // info 是否展示底部清除全部栏
  const showClearAll = onClearAll !== undefined && sessions.length > 0;

  return (
    <Container>
      <ListWrapper>
        <Conversations
          items={items}
          activeKey={activeSessionId ?? undefined}
          onActiveChange={handleActiveChange}
          groupable={{
            label: (group) => GROUP_LABELS[group] || group,
            collapsible: true,
            defaultExpandedKeys: ['today', 'yesterday', 'this-week', 'earlier'],
          }}
          menu={menu}
          creation={{
            label: '新建会话',
            icon: <PlusOutlined />,
            onClick: onNew,
            disabled: loading,
          }}
          styles={{
            item: {
              padding: '4px 8px',
              borderRadius: 8,
            },
            group: {
              fontSize: 12,
              fontWeight: 500,
              padding: '4px 8px',
            },
          }}
        />
      </ListWrapper>

      {/* info 底部清除全部 */}
      {showClearAll && (
        <FooterBar>
          <Popconfirm
            title="清除全部会话？"
            description="将删除所有历史会话，此操作不可恢复"
            onConfirm={onClearAll}
            okText="全部清除"
            cancelText="取消"
            placement="topRight"
          >
            <ClearAllTrigger type="button" aria-label="清除全部会话">
              <ClearOutlined />
              <span>清除全部</span>
            </ClearAllTrigger>
          </Popconfirm>
        </FooterBar>
      )}
    </Container>
  );
};
