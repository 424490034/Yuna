import { t } from '../../../../i18n';
import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useQueryTaskActivity } from '../../../../../../apis/aria2/downloader';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatTaskTime } from '../../utils';
import type {
  Aria2ActivityEvent,
  Aria2TaskSpeedSample,
} from '../../../../../../../../main/utils/aria2/types/monitor';
import { ActivityChart } from './components/ActivityChart';

/** 事件时间线 */
const Timeline = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  max-height: 200px;
  overflow: auto;
`;

/** 事件行 */
const EventRow = styled.div`
  display: grid;
  grid-template-columns: 130px 70px minmax(0, 1fr);
  gap: 10px;
  min-height: 22px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 活动属性 */
export interface ActivityTabProps {
  /** 任务标识 */
  gid: string;
  /** 任务事件 */
  events: Aria2ActivityEvent[];
}

/**
 * 检查器活动页
 * 展示任务事件与当前任务速度曲线
 * @param props 活动属性
 * @returns 活动页元素
 */
export const ActivityTab: React.FC<ActivityTabProps> = ({
  gid,
  events,
}: ActivityTabProps) => {
  const [, fetchTaskActivity] = useQueryTaskActivity();
  const [samples, setSamples] = useState<Aria2TaskSpeedSample[]>([]);

  // 定时刷新单任务速度采样
  useEffect(() => {
    if (!gid) {
      setSamples([]);
      return;
    }

    let active = true;
    /** 拉取当前任务采样 */
    const loadSamples = async () => {
      try {
        const result = await fetchTaskActivity({
          data: { gid, limit: 120 },
        });
        if (active) {
          setSamples(result.data?.samples ?? []);
        }
      } catch {
        if (active) {
          setSamples([]);
        }
      }
    };

    void loadSamples();
    const timer = setInterval(() => {
      void loadSamples();
    }, 5000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [fetchTaskActivity, gid]);

  // 当前任务事件
  const gidEvents = useMemo(
    () => events.filter((event) => event.gid === gid),
    [events, gid],
  );

  return (
    <>
      <Timeline data-testid="activity-timeline">
        {gidEvents.length === 0 ? (
          <EventRow>
            <span>—</span>
            <span>—</span>
            <span>{t("No task events")}</span>
          </EventRow>
        ) : (
          gidEvents.slice(0, 20).map((event) => (
            <EventRow key={event.id}>
              <span>{formatTaskTime(event.createTime)}</span>
              <span>{event.action}</span>
              <span>{event.status || event.detail || '—'}</span>
            </EventRow>
          ))
        )}
      </Timeline>
      <ActivityChart samples={samples} />
    </>
  );
};
