import { t } from '../../../../i18n';
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import { useDownloadCenterNav } from '../../../../providers/useDownloadCenterNav';
import { useDashboardTaskActions } from '../../hooks/useDashboardTaskActions';
import type { DownloadTaskView } from '../../../Downloads/types';
import { DashboardTile, TileCaption } from '../DashboardTile';
import { DashboardTaskRow } from './DashboardTaskRow';
import {
  getTileContentLevel,
  type DashboardTileSpan,
} from '../../constants';
import type { DashboardTaskAction } from '../../utils/taskOrder';

/** 查看全部按钮 */
const ViewAllButton = styled.button`
  border: none;
  border-radius: 6px;
  padding: 2px 6px;
  background: transparent;
  color: var(--dl-focus-ring);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 任务列表 */
const TaskList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  margin-top: 6px;
  overflow: hidden;
`;

/** 新建任务按钮 */
const NewTaskButton = styled.button`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 4px 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 任务磁贴属性 */
export interface TasksTileProps {
  /** 任务列表 */
  tasks: DownloadTaskView[];
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 任务磁贴
 * @param props 任务属性
 * @returns 任务磁贴
 */
export const TasksTile: React.FC<TasksTileProps> = ({
  tasks,
  span,
}: TasksTileProps) => {
  const { openAddTask } = useDownloadCenterNav();
  const {
    pendingIds,
    runAction,
    runGroupAction,
    openTask,
    openGroup,
    openDownloads,
  } = useDashboardTaskActions();
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const limit = compact ? 2 : detailed ? 4 : 3;
  const topTasks = useMemo(() => tasks.slice(0, limit), [limit, tasks]);

  // 执行任务或批次操作
  const handleAction = useCallback(
    (action: DashboardTaskAction, task: DownloadTaskView) => {
      if (task.isGroup && task.groupId) {
        void runGroupAction(action, task);
        return;
      }
      void runAction(action, task.id);
    },
    [runAction, runGroupAction],
  );

  // 打开任务或批次详情
  const handleOpen = useCallback(
    (taskId: string) => {
      const task = tasks.find((item) => item.id === taskId);
      if (task?.isGroup && task.groupId) {
        openGroup(task.groupId);
        return;
      }
      openTask(taskId);
    },
    [openGroup, openTask, tasks],
  );

  return (
    <DashboardTile
      label={t('Tasks')}
      compact={compact}
      action={
        <ViewAllButton type="button" onClick={openDownloads}>
          {t('View all')}
        </ViewAllButton>
      }
    >
      <TaskList role="list">
        {topTasks.map((task) => (
          <div key={task.id} role="listitem">
            <DashboardTaskRow
              task={task}
              pending={pendingIds.includes(task.id)}
              compact={compact}
              allowRetry
              onOpen={handleOpen}
              onAction={(action, taskId) => {
                const target =
                  tasks.find((item) => item.id === taskId) ?? task;
                handleAction(action, target);
              }}
            />
          </div>
        ))}
        {topTasks.length === 0 ? (
          <>
            <TileCaption $compact={compact}>{t('No active tasks')}</TileCaption>
            <NewTaskButton type="button" onClick={openAddTask}>
              <span>{t('New task')}</span>
              <TileCaption $compact>+</TileCaption>
            </NewTaskButton>
          </>
        ) : null}
      </TaskList>
    </DashboardTile>
  );
};
