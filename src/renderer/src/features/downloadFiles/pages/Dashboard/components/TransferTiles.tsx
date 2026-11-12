import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import { DownloaderTheme } from '../../../styles/tokens';
import { StatusPill } from '../../../components/ui/Feedback';
import type { QueryTransferStatsResponse } from '../../../../../apis/aria2/downloader';
import type { DownloadTaskView } from '../../Downloads/types';
import { formatBytes, formatSpeed, getProgress } from '../../Downloads/utils';
import { DashboardTile, TileCaption, TileMetric, TileUnit } from './DashboardTile';
import { SpeedSparkline } from './SpeedSparkline';

/** 相对容器 */
const Relative = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
`;

/** 峰值文本 */
const Peak = styled.span`
  position: absolute;
  right: 0;
  bottom: 4px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 传输比例条 */
const RatioBar = styled.div`
  display: flex;
  width: 100%;
  height: 24px;
  gap: 4px;
  margin-top: 10px;
`;

/** 比例段 */
const RatioSegment = styled.div<{ $width: number; $up?: boolean }>`
  width: ${(props) => `${props.$width}%`};
  height: 100%;
  border-radius: 4px;
  background: ${(props) =>
    props.$up ? 'hsl(var(--dl-chart-2))' : 'hsl(var(--dl-chart-1))'};
`;

/** 双列指标 */
const TwoCols = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 10px;
`;

/** 指标块 */
const MetricBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

/** 数值 */
const BigValue = styled.span`
  font-size: ${DownloaderTheme.fontSize.title};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  font-variant-numeric: tabular-nums;
`;

/** 任务列表 */
const TaskList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  min-height: 0;
  overflow: hidden;
`;

/** 任务行 */
const TaskRow = styled.button`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  width: 100%;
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

/** 任务副文本 */
const TaskMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 速度磁贴属性 */
export interface SpeedTileProps {
  /** 方向 */
  kind: 'down' | 'up';
  /** 当前速度 */
  speed: number;
  /** 历史序列 */
  values: number[];
}

/**
 * 速度磁贴
 * @param props 速度属性
 * @returns 速度磁贴
 */
export const SpeedTile: React.FC<SpeedTileProps> = ({
  kind,
  speed,
  values,
}: SpeedTileProps) => {
  const peak = Math.max(0, ...values);
  const isDown = kind === 'down';

  return (
    <DashboardTile label={isDown ? '下载速度' : '上传速度'}>
      <Relative>
        <SpeedSparkline
          values={values}
          color={`hsl(var(--dl-chart-${isDown ? 1 : 2}))`}
          fill={`var(--dl-${isDown ? 'download' : 'upload'}-fill)`}
        />
        <TileMetric>
          {formatBytes(speed, 1)}
          <TileUnit>/s</TileUnit>
        </TileMetric>
        <Peak>峰值 {formatSpeed(peak)}</Peak>
      </Relative>
    </DashboardTile>
  );
};

/** 传输磁贴属性 */
export interface TransferTileProps {
  /** 传输统计 */
  transfer?: QueryTransferStatsResponse;
}

/**
 * 传输磁贴
 * @param props 传输属性
 * @returns 传输磁贴
 */
export const TransferTile: React.FC<TransferTileProps> = ({
  transfer,
}: TransferTileProps) => {
  const today = transfer?.today;
  const down = Number(today?.downloadBytes ?? 0);
  const up = Number(today?.uploadBytes ?? 0);
  const total = down + up;
  const upPercent = total > 0 ? (up / total) * 100 : 0;

  return (
    <DashboardTile label="今日传输">
      <TileMetric>
        {formatBytes(total, 2)}
      </TileMetric>
      <RatioBar>
        <RatioSegment $width={100 - upPercent} />
        <RatioSegment $width={upPercent} $up />
      </RatioBar>
      <TwoCols>
        <MetricBlock>
          <TileCaption>下载</TileCaption>
          <BigValue>{formatBytes(down)}</BigValue>
        </MetricBlock>
        <MetricBlock>
          <TileCaption>上传</TileCaption>
          <BigValue>{formatBytes(up)}</BigValue>
        </MetricBlock>
      </TwoCols>
      <TileCaption>
        全部累计 {formatBytes(Number(transfer?.allTime.downloadBytes ?? 0))}
      </TileCaption>
    </DashboardTile>
  );
};

/** 活跃磁贴属性 */
export interface ActiveTileProps {
  /** 任务列表 */
  tasks: DownloadTaskView[];
  /** 活跃任务数 */
  activeCount: number;
}

/**
 * 活跃任务磁贴
 * @param props 活跃属性
 * @returns 活跃磁贴
 */
export const ActiveTile: React.FC<ActiveTileProps> = ({
  tasks,
  activeCount,
}: ActiveTileProps) => {
  const downloading = tasks.filter((task) => task.status === 'active').length;
  const waiting = tasks.filter(
    (task) => task.status === 'waiting' || task.status === 'paused',
  ).length;
  const seeding = tasks.filter((task) => task.isSeeding).length;

  return (
    <DashboardTile label="活跃任务">
      <TileMetric>{activeCount || downloading}</TileMetric>
      <TwoCols>
        <MetricBlock>
          <TileCaption>下载中</TileCaption>
          <BigValue>{downloading}</BigValue>
        </MetricBlock>
        <MetricBlock>
          <TileCaption>等待</TileCaption>
          <BigValue>{waiting}</BigValue>
        </MetricBlock>
      </TwoCols>
      <TileCaption>做种中 {seeding}</TileCaption>
    </DashboardTile>
  );
};

/** 任务磁贴属性 */
export interface TasksTileProps {
  /** 任务列表 */
  tasks: DownloadTaskView[];
}

/**
 * 任务磁贴
 * @param props 任务属性
 * @returns 任务磁贴
 */
export const TasksTile: React.FC<TasksTileProps> = ({ tasks }: TasksTileProps) => {
  const { navigate, setFilter } = useDownloadCenterNav();
  const topTasks = useMemo(() => tasks.slice(0, 4), [tasks]);

  // 打开任务
  const handleOpen = useCallback(() => {
    setFilter('active');
    navigate('downloads');
  }, [navigate, setFilter]);

  return (
    <DashboardTile
      label="任务"
      action={
        <button type="button" onClick={handleOpen}>
          查看全部
        </button>
      }
    >
      <TaskList>
        {topTasks.map((task) => (
          <TaskRow key={task.id} type="button" onClick={handleOpen}>
            <TaskName>{task.name}</TaskName>
            <TaskMeta>
              <StatusPill $tone={task.tone} $compact>
                {Math.round(getProgress(task))}%
              </StatusPill>
            </TaskMeta>
          </TaskRow>
        ))}
        {topTasks.length === 0 ? (
          <TileCaption>暂无活跃任务</TileCaption>
        ) : null}
      </TaskList>
    </DashboardTile>
  );
};
