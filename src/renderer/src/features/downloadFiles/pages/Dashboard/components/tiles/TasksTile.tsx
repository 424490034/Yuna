import { t } from '../../../../i18n';
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import { useDownloadCenterNav } from '../../../../providers/useDownloadCenterNav';
import { StatusPill } from '../../../../components/ui/Feedback';
import type { DownloadTaskView } from '../../../Downloads/types';
import { getProgress } from '../../../Downloads/utils';
import { DashboardTile, TileCaption } from '../DashboardTile';
import { getTileContentLevel, type DashboardTileSpan } from '../../constants';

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
  gap: 4px;
  min-height: 0;
  margin-top: 6px;
  overflow: hidden;
`;

/** 任务行 */
const TaskRow = styled.button`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: 4px 0;
  border: none;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
    border-radius: 4px;
  }
`;

/** 任务名称 */
const TaskName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  const { navigate, setFilter, setFocusTaskId, openAddTask } =
    useDownloadCenterNav();
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const limit = compact ? 2 : detailed ? 4 : 3;
  const topTasks = useMemo(() => tasks.slice(0, limit), [limit, tasks]);

  // 打开全部任务
  const handleOpenAll = useCallback(() => {
    setFilter('active');
    navigate('downloads');
  }, [navigate, setFilter]);

  // 打开指定任务
  const handleOpenTask = useCallback(
    (taskId: string) => {
      setFilter('all');
      setFocusTaskId(taskId);
      navigate('downloads');
    },
    [navigate, setFilter, setFocusTaskId],
  );

  return (
    <DashboardTile
      label={t("Tasks")}
      compact={compact}
      action={
        <ViewAllButton type="button" onClick={handleOpenAll}>
          {t("View all")}
        </ViewAllButton>
      }
    >
      <TaskList>
        {topTasks.map((task) => (
          <TaskRow
            key={task.id}
            type="button"
            title={task.name}
            onClick={() => handleOpenTask(task.id)}
          >
            <TaskName>{task.name}</TaskName>
            <StatusPill $tone={task.tone} $compact>
              {Math.round(getProgress(task))}%
            </StatusPill>
          </TaskRow>
        ))}
        {topTasks.length === 0 ? (
          <>
            <TileCaption $compact={compact}>{t("No active tasks")}</TileCaption>
            <TaskRow type="button" onClick={openAddTask}>
              <TaskName>{t("New task")}</TaskName>
              <TileCaption $compact>+</TileCaption>
            </TaskRow>
          </>
        ) : null}
      </TaskList>
    </DashboardTile>
  );
};
