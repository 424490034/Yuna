import React, { useMemo } from 'react';
import styled from 'styled-components';
import { PanelShell } from '../../components/Shell/PanelShell';
import { useDownloadTasks } from '../Downloads/hooks/useDownloadTasks';
import { useDashboardData } from './hooks/useDashboardData';
import {
  EngineTile,
  NatTile,
  SpeedLimitTile,
  useSpeedLimit,
} from './components/StatusTiles';
import {
  ActiveTile,
  SpeedTile,
  TasksTile,
  TransferTile,
} from './components/TransferTiles';
import { ActivityTile } from './components/ActivityTile';

/** 网格 */
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: minmax(128px, 1fr);
  gap: 16px;
  flex: 1;
  min-height: 0;
  padding-bottom: 12px;
  overflow: auto;

  @media (max-width: 900px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

/** 跨两列 */
const Span2 = styled.div`
  grid-column: span 2;
  min-width: 0;
  display: flex;

  & > * {
    flex: 1;
  }
`;

/**
 * 仪表盘页
 * @returns 仪表盘元素
 */
export const DashboardPage: React.FC = () => {
  const { tasks } = useDownloadTasks();
  const { samples, stats, transfer, engine, nat, activityDays } =
    useDashboardData();
  const { limited, toggle } = useSpeedLimit();

  // 下载/上传速度序列
  const downValues = useMemo(
    () => samples.map((sample) => sample.downloadSpeed),
    [samples],
  );
  const upValues = useMemo(
    () => samples.map((sample) => sample.uploadSpeed),
    [samples],
  );
  // 活跃任务
  const activeTasks = useMemo(
    () =>
      tasks.filter(
        (task) =>
          task.status === 'active' ||
          task.status === 'waiting' ||
          task.status === 'paused',
      ),
    [tasks],
  );

  return (
    <PanelShell title="仪表板" contentPadding="0 16px 0">
      <Grid>
        <EngineTile engine={engine} />
        <SpeedLimitTile limited={limited} onToggle={toggle} />
        <SpeedTile kind="down" speed={stats.downloadSpeed} values={downValues} />
        <SpeedTile kind="up" speed={stats.uploadSpeed} values={upValues} />
        <Span2>
          <ActiveTile tasks={tasks} activeCount={stats.activeCount} />
        </Span2>
        <Span2>
          <TransferTile transfer={transfer} />
        </Span2>
        <Span2>
          <ActivityTile days={activityDays} />
        </Span2>
        <TasksTile tasks={activeTasks} />
        <NatTile nat={nat} />
      </Grid>
    </PanelShell>
  );
};
