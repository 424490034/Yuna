import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import type { PetTaskWorkspaceGroup } from '../../../../apis/ai/petDesktop';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { formatRelativeTime } from './utils/taskTime';

/** 每个工作区默认展开的会话条数 */
const PAGE_SIZE = 20;

/** 列表容器（左栏固定宽度，独立滚动） */
const ListShell = styled.div`
  width: 260px;
  flex: 0 0 260px;
  height: 100%;
  overflow-y: auto;
  border-right: 1px solid var(--void-border-soft);
  padding: 4px 6px 8px;
  box-sizing: border-box;
  /* 实底：透明置顶窗下不得透出背后内容 */
  background: var(--void-bg-0);
  scrollbar-width: thin;
  scrollbar-color: var(--void-scrollbar-thumb) transparent;

  &::-webkit-scrollbar {
    width: 8px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--void-scrollbar-thumb);
    border-radius: ${Radius.Full};
  }

  &::-webkit-scrollbar-thumb:hover {
    background: var(--void-scrollbar-thumb-hover);
  }
`;

/** 状态提示（加载/错误/空） */
const Hint = styled.div`
  padding: 16px 10px;
  color: var(--void-fg-3);
  font-size: ${FontSize.Small};
  text-align: center;
`;

/** 工作区分组 */
const GroupBlock = styled.div`
  margin-bottom: 6px;
`;

/** 工作区分组标题行 */
const GroupHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 4px;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.SemiBold};
`;

/** 工作区名称（超出省略） */
const GroupName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 分组计数 */
const GroupCount = styled.span`
  flex: 0 0 auto;
  opacity: 0.7;
`;

/** 会话行按钮 */
const ThreadRow = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: none;
  border-radius: ${Radius.Medium};
  background: ${({ $active }) => ($active ? 'var(--void-accent-soft)' : 'transparent')};
  box-shadow: ${({ $active }) =>
    $active ? 'inset 2px 0 0 0 var(--void-ring)' : 'none'};
  color: ${({ $active }) => ($active ? 'var(--void-fg-0)' : 'var(--void-fg-1)')};
  font-size: ${FontSize.Small};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--surface-control-bg-hover);
    color: var(--void-fg-0);
  }
`;

/** 运行中圆点 */
const RunningDot = styled.span`
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: ${Radius.Full};
  background: var(--void-status-success);
  box-shadow: 0 0 0 3px var(--void-status-success-soft);
`;

/** 非运行态占位（占住圆点位置） */
const IdleDot = styled.span`
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
`;

/** 会话标题（单行省略） */
const ThreadTitle = styled.span`
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 会话时间 */
const ThreadTime = styled.span`
  flex: 0 0 auto;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};
`;

/** 展开更多按钮 */
const MoreButton = styled.button`
  width: 100%;
  margin: 2px 0 6px;
  padding: 5px 8px;
  border: none;
  border-radius: ${Radius.Small};
  background: transparent;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--surface-control-bg-hover);
    color: var(--void-fg-1);
  }
`;

/** 任务列表入参 */
export type TaskListProps = {
  /** 工作区分组 */
  groups: PetTaskWorkspaceGroup[];
  /** 列表加载中 */
  loading: boolean;
  /** 列表错误 */
  error: string | null;
  /** 当前选中会话 id */
  selectedThreadId: string | null;
  /** 选中会话回调 */
  onSelect: (threadId: string) => void;
};

/** 任务列表面板（按工作区分组 + 分页展开 + 运行态标记） */
export const TaskList: React.FC<TaskListProps> = ({
  groups,
  loading,
  error,
  selectedThreadId,
  onSelect,
}) => {
  /** 各分组已展开条数（key 为工作区身份键） */
  const [expanded, setExpanded] = useState<Record<string, number>>({});

  /** 展开更多（每次追加一页） */
  const handleMore = useCallback((groupKey: string) => {
    setExpanded((prev) => ({
      ...prev,
      [groupKey]: (prev[groupKey] ?? PAGE_SIZE) + PAGE_SIZE,
    }));
  }, []);

  /** 当前时间戳（同一渲染内统一，避免行间时间口径不一致） */
  const now = Date.now();

  /** 无分组时的空态文案（加载/错误优先） */
  const emptyHint = loading ? '加载中…' : error ? error : '暂无会话';

  return (
    <ListShell>
      {groups.length === 0 && <Hint>{emptyHint}</Hint>}
      {groups.map((group) => {
        const groupKey = group.root ?? '__temp__';
        const limit = expanded[groupKey] ?? PAGE_SIZE;
        const visibleThreads = group.threads.slice(0, limit);
        return (
          <GroupBlock key={groupKey}>
            <GroupHeader>
              <GroupName title={group.path ?? group.name}>{group.name}</GroupName>
              <GroupCount>{group.threads.length}</GroupCount>
            </GroupHeader>
            {visibleThreads.map((thread) => (
              <ThreadRow
                key={thread.id}
                type="button"
                $active={thread.id === selectedThreadId}
                onClick={() => onSelect(thread.id)}
              >
                {thread.running ? <RunningDot /> : <IdleDot />}
                <ThreadTitle title={thread.title}>{thread.title}</ThreadTitle>
                <ThreadTime>{formatRelativeTime(thread.updatedAt, now)}</ThreadTime>
              </ThreadRow>
            ))}
            {group.threads.length > limit && (
              <MoreButton type="button" onClick={() => handleMore(groupKey)}>
                展开更多（剩余 {group.threads.length - limit} 条）
              </MoreButton>
            )}
          </GroupBlock>
        );
      })}
    </ListShell>
  );
};
