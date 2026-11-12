import React, { useCallback, useMemo, useState } from 'react';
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
import {
  DashboardGrid,
  type DashboardGridItem,
} from './components/DashboardGrid';
import { useDashboardLayout } from './hooks/useDashboardLayout';
import {
  PRESETS,
  TILE_LABELS,
  packDashboardLayout,
  type DashboardTileId,
} from './constants';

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
  const { layout, handleLayoutChange } = useDashboardLayout();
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

  // 可见磁贴标识
  const visibleIds = useMemo(
    () =>
      (Object.keys(TILE_LABELS) as DashboardTileId[]).filter(
        (id) => !hidden.includes(id),
      ),
    [hidden],
  );

  // 紧凑排列后的布局
  const displayLayout = useMemo(
    () => packDashboardLayout(layout, visibleIds),
    [layout, visibleIds],
  );

  // 全部磁贴
  const allItems: DashboardGridItem[] = [
    {
      id: 'engine',
      node: <EngineTile engine={engine} />,
    },
    {
      id: 'speedLimit',
      node: (
        <SpeedLimitTile
          limited={limited}
          limit={Number(speedConfig?.maxOverallDownloadLimit ?? 0)}
          onToggle={toggle}
        />
      ),
    },
    {
      id: 'speedDown',
      node: (
        <SpeedTile
          kind="down"
          speed={stats.downloadSpeed}
          values={downValues}
        />
      ),
    },
    {
      id: 'speedUp',
      node: (
        <SpeedTile kind="up" speed={stats.uploadSpeed} values={upValues} />
      ),
    },
    {
      id: 'active',
      node: <ActiveTile tasks={tasks} activeCount={stats.activeCount} />,
    },
    {
      id: 'transfer',
      node: <TransferTile transfer={transfer} />,
    },
    {
      id: 'activity',
      node: <ActivityTile days={activityDays} />,
    },
    {
      id: 'tasks',
      node: <TasksTile tasks={activeTasks} />,
    },
    {
      id: 'nat',
      node: <NatTile nat={nat} />,
    },
  ];

  // 可见磁贴
  const gridItems = allItems.filter((item) => visible(item.id));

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
      <DashboardGrid
        layout={displayLayout}
        onLayoutChange={handleLayoutChange}
        items={gridItems}
      />
    </PanelShell>
  );
};
