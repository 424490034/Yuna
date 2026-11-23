import { t } from '../../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import type { Aria2ActivityEvent } from '../../../../../../../../../main/utils/aria2/types/monitor';
import { DownloaderTheme } from '../../../../../styles/tokens';
import { formatTaskTime } from '../../../utils';

/** 时间线容器 */
const Timeline = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 时间线标题 */
const Title = styled.div`
  font-size: ${DownloaderTheme.fontSize.micro};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
`;

/** 时间线行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 96px 80px 1fr;
  gap: 10px;
  min-height: 20px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 任务历史属性 */
export interface TaskHistoryProps {
  /** 任务标识 */
  taskId: string;
  /** 活动事件 */
  events: Aria2ActivityEvent[];
}

/**
 * 任务历史时间线
 * @param props 历史属性
 * @returns 时间线元素
 */
export const TaskHistory: React.FC<TaskHistoryProps> = ({
  taskId,
  events,
}: TaskHistoryProps) => {
  // 当前任务的事件
  const taskEvents = events.filter((event) => event.gid === taskId);

  return (
    <Timeline>
      <Title>{t("Task history")}</Title>
      {taskEvents.length === 0 ? (
        <Row>
          <span>—</span>
          <span>—</span>
          <span>{t("No records")}</span>
        </Row>
      ) : (
        taskEvents.slice(0, 12).map((event) => (
          <Row key={event.id}>
            <span>{formatTaskTime(event.createTime)}</span>
            <span>{event.action}</span>
            <span>{event.status || event.detail || '—'}</span>
          </Row>
        ))
      )}
    </Timeline>
  );
};
