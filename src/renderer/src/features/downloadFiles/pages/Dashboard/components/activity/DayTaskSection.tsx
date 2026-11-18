import { t } from '../../../../i18n';
import React, { useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import type { DownloadTaskView } from '../../../Downloads/types';
import type { DashboardTaskAction } from '../../utils/taskOrder';
import type { DayTaskStats } from '../../utils/activityDay';
import { formatBytes } from '../../../Downloads/utils';
import { TileCaption } from '../DashboardTile';
import { DashboardTaskRow } from '../tiles/DashboardTaskRow';

/** 当天区块 */
const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--dl-border);
`;

/** 标题行 */
const Head = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
`;

/** 标题文本 */
const Title = styled.span`
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 标题操作区 */
const HeadActions = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

/** 实时活动切换 */
const LiveButton = styled.button`
  border: none;
  border-radius: 999px;
  padding: 0 6px;
  background: transparent;
  color: var(--dl-focus-ring);
  font-size: ${DownloaderTheme.fontSize.micro};
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 统计行 */
const StatsLine = styled(TileCaption)`
  font-variant-numeric: tabular-nums;
`;

/** 任务列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: 88px;
  margin-top: 2px;
  overflow-y: auto;
`;

/** 任务行容器 */
const Item = styled.div<{ $selected: boolean }>`
  border-radius: 4px;
  background: ${(props) =>
    props.$selected ? 'var(--dl-accent)' : 'transparent'};
  outline: ${(props) =>
    props.$selected ? '1px solid var(--dl-focus-ring)' : 'none'};
  outline-offset: -1px;
`;

/** 当天任务区块属性 */
export interface DayTaskSectionProps {
  /** 日期键 */
  dateKey: string;
  /** 当天统计 */
  stats: DayTaskStats;
  /** 当天任务 */
  tasks: DownloadTaskView[];
  /** 处理中的任务 */
  pendingIds: string[];
  /** 选中任务标识 */
  selectedTaskId: string | null;
  /** 是否紧凑 */
  compact: boolean;
  /** 选择任务 */
  onSelectTask: (taskId: string) => void;
  /** 打开任务详情 */
  onOpenTask: (taskId: string) => void;
  /** 执行任务操作 */
  onAction: (action: DashboardTaskAction, taskId: string) => void;
  /** 返回实时活动 */
  onShowLive: () => void;
}

/**
 * 当天任务区块
 * 展示当天统计、筛选任务并滚动到选中任务
 * @param props 当天任务属性
 * @returns 当天任务区块
 */
export const DayTaskSection: React.FC<DayTaskSectionProps> = ({
  dateKey,
  stats,
  tasks,
  pendingIds,
  selectedTaskId,
  compact,
  onSelectTask,
  onOpenTask,
  onAction,
  onShowLive,
}: DayTaskSectionProps) => {
  // 任务行引用
  const itemRefs = useRef(new Map<string, HTMLDivElement>());

  /**
   * 记录任务行引用
   * @param taskId 任务标识
   * @param node 行节点
   */
  const setItemRef = useCallback(
    (taskId: string, node: HTMLDivElement | null) => {
      if (node) {
        itemRefs.current.set(taskId, node);
        return;
      }
      itemRefs.current.delete(taskId);
    },
    [],
  );

  // 选中任务变化时滚动到可见区域
  useEffect(() => {
    if (!selectedTaskId) {
      return;
    }
    itemRefs.current
      .get(selectedTaskId)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [dateKey, selectedTaskId]);

  return (
    <Section>
      <Head>
        <Title>{t('Tasks on {0}', { '0': dateKey })}</Title>
        <HeadActions>
          <TileCaption>{tasks.length}</TileCaption>
          <LiveButton type="button" onClick={onShowLive}>
            {t('Live activity')}
          </LiveButton>
        </HeadActions>
      </Head>
      <StatsLine data-testid="activity-day-stats">
        {t(
          'Day stats: submitted {0} · completed {1} · failed {2} · transferred {3}',
          {
            '0': stats.submitted,
            '1': stats.completed,
            '2': stats.failed,
            '3': formatBytes(stats.transferredBytes),
          },
        )}
      </StatsLine>
      {tasks.length > 0 ? (
        <List role="list">
          {tasks.map((task) => {
            const selected = task.id === selectedTaskId;
            return (
              <Item
                key={task.id}
                ref={(node) => setItemRef(task.id, node)}
                role="listitem"
                data-testid={`activity-day-task-${task.id}`}
                $selected={selected}
                data-selected={selected ? 'true' : 'false'}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelectTask(task.id)}
              >
                <DashboardTaskRow
                  task={task}
                  pending={pendingIds.includes(task.id)}
                  compact={compact}
                  allowRetry
                  onOpen={onOpenTask}
                  onAction={onAction}
                />
              </Item>
            );
          })}
        </List>
      ) : (
        <TileCaption data-testid="activity-day-empty">
          {t('No tasks on this day')}
        </TileCaption>
      )}
    </Section>
  );
};
