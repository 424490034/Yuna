import { t } from '../../../../i18n';
import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useQueryTaskActivity } from '../../../../../../apis/aria2/downloader';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatBytes, formatSpeed, formatTaskTime } from '../../utils';
import type {
  Aria2ActivityEvent,
  Aria2TaskSpeedSample,
} from '../../../../../../../../main/utils/aria2/types/monitor';

/** 图表容器 */
const Chart = styled.div`
  position: relative;
  height: 160px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  overflow: hidden;
  background: color-mix(in srgb, var(--dl-muted) 30%, transparent);
`;

/** 图表画布 */
const Svg = styled.svg`
  width: 100%;
  height: 100%;
`;

/** 摘要 */
const Summary = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 空态 */
const Empty = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;

/** 事件时间线 */
const Timeline = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  max-height: 120px;
  overflow: auto;
`;

/** 事件行 */
const EventRow = styled.div`
  display: grid;
  grid-template-columns: 130px 70px minmax(0, 1fr);
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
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

  const gidEvents = useMemo(
    () => events.filter((event) => event.gid === gid),
    [events, gid],
  );

  // 生成折线
  const chart = useMemo(() => {
    if (samples.length < 2) {
      return null;
    }
    const maxSpeed = Math.max(
      1,
      ...samples.map((sample) => Math.max(sample.downloadSpeed, sample.uploadSpeed)),
    );
    const width = 1000;
    const height = 300;
    const toPoints = (key: 'downloadSpeed' | 'uploadSpeed') =>
      samples
        .map((sample, index) => {
          const x = (index / (samples.length - 1)) * width;
          const y = height - (sample[key] / maxSpeed) * (height - 20);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return {
      down: toPoints('downloadSpeed'),
      up: toPoints('uploadSpeed'),
      maxSpeed,
    };
  }, [samples]);

  const latest = samples[samples.length - 1];

  return (
    <>
      <Timeline>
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
      <Summary>
        <span>{t("Task speed samples")} {samples.length} {t("items")}</span>
        <span>
          ↓ {formatSpeed(latest?.downloadSpeed ?? 0)} · ↑{' '}
          {formatSpeed(latest?.uploadSpeed ?? 0)}
        </span>
      </Summary>
      <Chart>
        {chart ? (
          <Svg viewBox="0 0 1000 300" preserveAspectRatio="none">
            <polyline
              points={chart.down}
              fill="none"
              stroke="hsl(var(--dl-chart-1))"
              strokeWidth={4}
              vectorEffect="non-scaling-stroke"
            />
            <polyline
              points={chart.up}
              fill="none"
              stroke="hsl(var(--dl-chart-2))"
              strokeWidth={4}
              strokeDasharray="10 6"
              vectorEffect="non-scaling-stroke"
            />
          </Svg>
        ) : (
          <Empty>{t("Collecting transfer data...")}</Empty>
        )}
      </Chart>
      <Summary>
        <span>{t("Peak:")}{' '}{formatBytes(chart?.maxSpeed ?? 0)}/s</span>
        <span>{t("Solid download · dashed upload")}</span>
      </Summary>
    </>
  );
};
