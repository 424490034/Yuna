// info SessionResourceList - 基于 ResourceList 框架的会话列表面板
// info 提供分组、搜索、重命名、删除、清除全部等能力
import React, { useMemo, useCallback } from 'react';
import { Popconfirm } from 'antd';
import {
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  ClearOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { ResourceListProvider, ResourceList } from './index';
import {
  useResourceListActions,
  getResourceTimeBucket,
} from './index';
import type {
  ResourceListItemBase,
  ResourceListGroup,
  ResourceListSortOption,
} from './index';
import type { ConversationSessionItem } from '../hooks/useConversationSessions';

// info 会话项适配 - 将 ConversationSessionItem 映射为 ResourceListItemBase
interface SessionListItem extends ResourceListItemBase {
  // info 最近活跃时间戳
  lastActiveAt: number;
  // info 消息条数
  messageCount: number;
}

// info Props 接口
export interface SessionResourceListProps {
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

// info 时间桶到分组定义的映射 - 与 getResourceTimeBucket 输出对齐
const TIME_BUCKET_GROUPS: Record<string, ResourceListGroup> = {
  today: { id: 'today', label: '今天', count: 0 },
  yesterday: { id: 'yesterday', label: '昨天', count: 0 },
  'this-week': { id: 'this-week', label: '本周', count: 0 },
  earlier: { id: 'earlier', label: '更早', count: 0 },
};

// info 预置分组种子 - 保证空分组顺序与占位
const GROUP_SEEDS = [
  { ...TIME_BUCKET_GROUPS.today, section: null },
  { ...TIME_BUCKET_GROUPS.yesterday, section: null },
  { ...TIME_BUCKET_GROUPS['this-week'], section: null },
  { ...TIME_BUCKET_GROUPS.earlier, section: null },
];

// info 侧边栏外层容器 - 视觉风格与聊天面板对齐
const SidebarWrapper = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: var(--card);
  border-right: 0.5px solid var(--border-color);
  overflow: hidden;
`;

// info 新建会话按钮 - 28x28 图标按钮
const NewSessionButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background-color: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.Large};
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background-color: var(--edge-white-alpha-10);
    color: var(--text-primary);
  }
`;

// info 底部清除全部栏
const FooterBar = styled.div`
  padding: 4px 8px 8px;
  flex-shrink: 0;
  border-top: 0.5px solid var(--border-color);
`;

// info 清除全部触发条 - 图标 + 文案
const ClearAllTrigger = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 4px;
  border: none;
  background-color: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background-color: var(--edge-white-alpha-08);
    color: var(--text-primary);
  }
`;

// info 会话项副标题 - 展示相对时间与消息条数
const SessionMeta = styled.div`
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 会话项内容区 - 标题与副标题纵向排列
const SessionItemContent = styled.div`
  flex: 1;
  min-width: 0;
  overflow: hidden;
`;

// info 格式化相对时间 - 与旧实现保持一致
function formatRelativeTime(timestamp: number): string {
  // info 当前时间与目标时间差值
  const diffMs = Date.now() - timestamp;
  // info 分钟数
  const diffMin = Math.floor(diffMs / 60000);

  // info 1 分钟内显示刚刚
  if (diffMin < 1) return '刚刚';
  // info 1 小时内显示分钟
  if (diffMin < 60) return `${diffMin} 分钟前`;

  // info 小时数
  const diffHour = Math.floor(diffMin / 60);
  // info 24 小时内显示小时
  if (diffHour < 24) return `${diffHour} 小时前`;

  // info 天数
  const diffDay = Math.floor(diffHour / 24);
  // info 30 天内显示天
  if (diffDay < 30) return `${diffDay} 天前`;

  // info 月数
  const diffMonth = Math.floor(diffDay / 30);
  // info 12 个月内显示月
  if (diffMonth < 12) return `${diffMonth} 个月前`;

  // info 超过 12 个月显示年
  return `${Math.floor(diffMonth / 12)} 年前`;
}

// info 构造会话项副标题文案
function buildSessionMetaText(item: SessionListItem): string {
  // info 相对时间
  const relative = formatRelativeTime(item.lastActiveAt);
  // info 有消息时拼接条数
  if (item.messageCount > 0) {
    return `${relative} · ${item.messageCount} 条`;
  }

  return relative;
}

/**
 * SessionItemRenderer - 单个会话项渲染子组件。
 *
 * 独立为子组件以便在内部调用 useResourceListActions hook 获取 startRename，
 * 避免 hooks 在回调函数中调用的限制。
 */
const SessionItemRenderer: React.FC<{
  // info 当前会话项数据
  item: SessionListItem;
  // info 是否允许重命名
  canRename: boolean;
  // info 是否允许删除
  canDelete: boolean;
  // info 删除回调
  onDelete: (id: string) => void;
}> = ({ item, canRename, canDelete, onDelete }) => {
  // info 获取操作方法 - 用于触发重命名态
  const actions = useResourceListActions();

  // info 触发重命名 - 进入重命名态
  const handleStartRename = useCallback(() => {
    // info 调用框架提供的 startRename
    actions.startRename(item.id);
  }, [actions, item.id]);

  // info 确认删除
  const handleConfirmDelete = useCallback(() => {
    // info 执行删除
    onDelete(item.id);
  }, [onDelete, item.id]);

  return (
    <ResourceList.Item item={item}>
      <ResourceList.ItemLeadingSlot />
      <SessionItemContent>
        {/* info 重命名态时渲染输入框，否则渲染标题与副标题 */}
        <ResourceList.RenameField item={item} />
        <ResourceList.ItemTitle>{item.name}</ResourceList.ItemTitle>
        <SessionMeta>{buildSessionMetaText(item)}</SessionMeta>
      </SessionItemContent>
      <ResourceList.ItemActions>
        {/* info 重命名按钮 */}
        {canRename && (
          <ResourceList.ItemAction
            icon={<EditOutlined />}
            title="重命名"
            onClick={handleStartRename}
          />
        )}
        {/* info 删除按钮 - 包裹 Popconfirm 二次确认 */}
        {canDelete && (
          <Popconfirm
            title="删除此会话？"
            description="删除后无法恢复"
            onConfirm={handleConfirmDelete}
            okText="删除"
            cancelText="取消"
            placement="left"
          >
            <ResourceList.ItemAction
              icon={<DeleteOutlined />}
              title="删除"
              danger
            />
          </Popconfirm>
        )}
      </ResourceList.ItemActions>
    </ResourceList.Item>
  );
};

/**
 * SessionResourceList - 基于 ResourceList 框架的会话列表面板。
 *
 * 使用框架内置的分组、搜索、重命名、虚拟列表能力。
 */
export const SessionResourceList: React.FC<SessionResourceListProps> = ({
  sessions,
  activeSessionId,
  loading,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onClearAll,
}) => {
  // info 将 ConversationSessionItem[] 转换为 SessionListItem[]
  const items = useMemo<SessionListItem[]>(
    () =>
      sessions.map((s) => ({
        id: s.id,
        name: s.title || '新会话',
        lastActiveAt: s.lastActiveAt,
        messageCount: s.messageCount,
      })),
    [sessions],
  );

  // info 时间分组 resolver - 借助框架的 getResourceTimeBucket 按自然日划分
  const groupBy = useCallback(
    (item: SessionListItem): ResourceListGroup | null => {
      // info 以当前时间为基准计算时间桶
      const bucket = getResourceTimeBucket(item.lastActiveAt, Date.now());
      // info 返回对应分组定义
      return TIME_BUCKET_GROUPS[bucket] ?? null;
    },
    [],
  );

  // info 排序选项 - 按最近活跃时间倒序
  const sortOptions = useMemo<ResourceListSortOption<SessionListItem>[]>(
    () => [
      {
        id: 'recency',
        label: '最近',
        comparator: (a, b) => b.lastActiveAt - a.lastActiveAt,
      },
    ],
    [],
  );

  // info 选中回调 - 转发外部
  const onSelectItem = useCallback(
    (id: string) => onSelect(id),
    [onSelect],
  );

  // info 重命名提交回调 - 转发外部
  const onRenameItem = useCallback(
    (id: string, name: string) => onRename?.(id, name),
    [onRename],
  );

  // info 是否允许重命名
  const canRename = onRename !== undefined;
  // info 是否允许删除
  const canDelete = onDelete !== undefined;

  // info 单项渲染函数 - 委托给子组件以使用 actions hook
  const renderItem = useCallback(
    (item: SessionListItem) => (
      <SessionItemRenderer
        item={item}
        canRename={canRename}
        canDelete={canDelete}
        onDelete={onDelete!}
      />
    ),
    [canRename, canDelete, onDelete],
  );

  // info 列表状态派生 - 加载中优先，其次空态，否则 idle
  const status = loading ? 'loading' : items.length === 0 ? 'empty' : 'idle';

  // info 是否展示底部清除全部栏 - 有会话且提供回调时才显示
  const showClearAll = onClearAll !== undefined && items.length > 0;

  return (
    <SidebarWrapper>
      <ResourceListProvider<SessionListItem>
        items={items}
        variant="session"
        status={status}
        selectedId={activeSessionId}
        groupBy={groupBy}
        groupSeeds={GROUP_SEEDS}
        sortOptions={sortOptions}
        defaultSortId="recency"
        defaultGroupVisibleCount={10}
        groupLoadStep={5}
        onSelectItem={onSelectItem}
        onRenameItem={onRenameItem}
        dragCapabilities={{}}
      >
        <ResourceList.Frame>
          {/* info 顶部栏：新建 + 搜索 */}
          <ResourceList.Header>
            <NewSessionButton
              type="button"
              aria-label="新建会话"
              title="新建会话"
              onClick={onNew}
            >
              <PlusOutlined />
            </NewSessionButton>
            <ResourceList.Search placeholder="搜索会话..." />
          </ResourceList.Header>

          {/* info 列表主体 */}
          <ResourceList.Body<SessionListItem> renderItem={renderItem} />
        </ResourceList.Frame>
      </ResourceListProvider>

      {/* info 底部清除全部 - 放在 Provider 之外避免被列表状态影响 */}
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
    </SidebarWrapper>
  );
};
