import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { LayoutDashboard } from 'lucide-react';
import { PanelShell } from '../../components/Shell/PanelShell';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
} from '../../components/Shell/Toolbar';
import { DownloaderDropdown } from '../../components/ui/Menu';
import { Storage } from '../../../../utils/storage';
import type { MenuProps } from 'antd';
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

/** 磁贴标识 */
type DashboardTileId =
  | 'engine'
  | 'speedLimit'
  | 'speedDown'
  | 'speedUp'
  | 'active'
  | 'transfer'
  | 'activity'
  | 'tasks'
  | 'nat';

/** 磁贴名称 */
const TILE_LABELS: Record<DashboardTileId, string> = {
  engine: '引擎',
  speedLimit: '限速',
  speedDown: '下载速度',
  speedUp: '上传速度',
  active: '活跃任务',
  transfer: '传输',
  activity: '活动',
  tasks: '任务',
  nat: 'NAT',
};

/** 布局预设 */
const PRESETS: Record<string, DashboardTileId[]> = {
  all: Object.keys(TILE_LABELS) as DashboardTileId[],
  taskFocus: ['engine', 'speedLimit', 'active', 'tasks', 'nat'],
  speedFocus: ['speedLimit', 'speedDown', 'speedUp', 'active', 'transfer'],
};

/** 存储键 */
const HIDDEN_TILES_KEY = 'download-center-dashboard-hidden';

/**
 * 仪表盘页
 * @returns 仪表盘元素
 */
export const DashboardPage: React.FC = () => {
  const { tasks } = useDownloadTasks();
  const { samples, stats, transfer, engine, nat, activityDays } =
    useDashboardData();
  const { limited, toggle, config: speedConfig } = useSpeedLimit();
  // 隐藏的磁贴
  const [hidden, setHidden] = useState<DashboardTileId[]>(() =>
    (Storage.get(HIDDEN_TILES_KEY, []) as DashboardTileId[]).filter((id) =>
      Object.prototype.hasOwnProperty.call(TILE_LABELS, id),
    ),
  );

  // 更新隐藏磁贴
  const updateHidden = useCallback((next: DashboardTileId[]) => {
    setHidden(next);
    Storage.set(HIDDEN_TILES_KEY, next);
  }, []);

  // 应用布局预设
  const applyPreset = useCallback(
    (preset: keyof typeof PRESETS) => {
      const visible = new Set(PRESETS[preset]);
      updateHidden(
        (Object.keys(TILE_LABELS) as DashboardTileId[]).filter(
          (id) => !visible.has(id),
        ),
      );
    },
    [updateHidden],
  );

  // 切换磁贴
  const toggleTile = useCallback(
    (id: DashboardTileId) => {
      updateHidden(
        hidden.includes(id)
          ? hidden.filter((item) => item !== id)
          : [...hidden, id],
      );
    },
    [hidden, updateHidden],
  );

  // 布局菜单
  const layoutItems: MenuProps['items'] = [
    { key: 'preset-all', label: '全部显示' },
    { key: 'preset-taskFocus', label: '任务优先' },
    { key: 'preset-speedFocus', label: '速度优先' },
    { type: 'divider' },
    ...(Object.keys(TILE_LABELS) as DashboardTileId[]).map((id) => ({
      key: `tile-${id}`,
      label: `${hidden.includes(id) ? '□' : '✓'} ${TILE_LABELS[id]}`,
    })),
  ];

  // 布局菜单点击
  const handleLayoutSelect = useCallback(
    (key: string) => {
      if (key === 'preset-all') {
        applyPreset('all');
        return;
      }
      if (key === 'preset-taskFocus') {
        applyPreset('taskFocus');
        return;
      }
      if (key === 'preset-speedFocus') {
        applyPreset('speedFocus');
        return;
      }
      if (key.startsWith('tile-')) {
        toggleTile(key.replace('tile-', '') as DashboardTileId);
      }
    },
    [applyPreset, toggleTile],
  );

  // 是否显示磁贴
  const visible = useCallback(
    (id: DashboardTileId) => !hidden.includes(id),
    [hidden],
  );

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
    <PanelShell
      title="仪表板"
      contentPadding="0 16px 0"
      actions={
        <Toolbar>
          <ToolbarGroup>
            <DownloaderDropdown
              trigger={
                <ToolbarButton label="布局" icon={<LayoutDashboard />} />
              }
              items={layoutItems}
              onSelect={handleLayoutSelect}
              align="end"
            />
          </ToolbarGroup>
        </Toolbar>
      }
    >
      <Grid>
        {visible('engine') ? <EngineTile engine={engine} /> : null}
        {visible('speedLimit') ? (
          <SpeedLimitTile
            limited={limited}
            limit={Number(speedConfig?.maxOverallDownloadLimit ?? 0)}
            onToggle={toggle}
          />
        ) : null}
        {visible('speedDown') ? (
          <SpeedTile
            kind="down"
            speed={stats.downloadSpeed}
            values={downValues}
          />
        ) : null}
        {visible('speedUp') ? (
          <SpeedTile kind="up" speed={stats.uploadSpeed} values={upValues} />
        ) : null}
        {visible('active') ? (
          <Span2>
            <ActiveTile tasks={tasks} activeCount={stats.activeCount} />
          </Span2>
        ) : null}
        {visible('transfer') ? (
          <Span2>
            <TransferTile transfer={transfer} />
          </Span2>
        ) : null}
        {visible('activity') ? (
          <Span2>
            <ActivityTile days={activityDays} />
          </Span2>
        ) : null}
        {visible('tasks') ? <TasksTile tasks={activeTasks} /> : null}
        {visible('nat') ? <NatTile nat={nat} /> : null}
      </Grid>
    </PanelShell>
  );
};
