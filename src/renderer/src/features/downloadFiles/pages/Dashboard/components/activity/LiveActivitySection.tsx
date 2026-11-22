import { t } from '../../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { DownloadTaskView } from '../../../Downloads/types';
import { TileCaption } from '../DashboardTile';
import { Dot, SectionLabel } from '../tiles/TilePrimitives';
import {
  DashboardTaskRow,
  type DashboardTaskRowProps,
} from '../tiles/DashboardTaskRow';

/** 区块容器 */
const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 标题行 */
const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

/** 任务列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  margin-top: 6px;
`;

/** 实时活动属性 */
export interface LiveActivitySectionProps {
  /** 活动任务 */
  tasks: DownloadTaskView[];
  /** 处理中的任务 */
  pendingIds: string[];
  /** 最大展示数量 */
  limit: number;
  /** 打开任务详情 */
  onOpen: DashboardTaskRowProps['onOpen'];
  /** 执行任务操作 */
  onAction: DashboardTaskRowProps['onAction'];
}

/**
 * 实时活动区块
 * @param props 实时活动属性
 * @returns 实时活动区块
 */
export const LiveActivitySection: React.FC<LiveActivitySectionProps> = ({
  tasks,
  pendingIds,
  limit,
  onOpen,
  onAction,
}: LiveActivitySectionProps) => {
  const visibleTasks = useMemo(() => tasks.slice(0, limit), [limit, tasks]);

  return (
    <Section>
      <Head>
        <Dot $tone={tasks.length > 0 ? 'ok' : 'idle'} />
        <SectionLabel>{t('Live activity')}</SectionLabel>
        <TileCaption>{tasks.length}</TileCaption>
      </Head>
      {visibleTasks.length > 0 ? (
        <List role="list">
          {visibleTasks.map((task) => (
            <div key={task.id} role="listitem">
              <DashboardTaskRow
                task={task}
                pending={pendingIds.includes(task.id)}
                onOpen={onOpen}
                onAction={onAction}
              />
            </div>
          ))}
        </List>
      ) : (
        <TileCaption>{t('No live activity')}</TileCaption>
      )}
    </Section>
  );
};
