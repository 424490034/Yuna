import { t } from '../../i18n';
import React, { useCallback, useMemo } from 'react';
import { PanelShell } from '../../components/Shell/PanelShell';
import { useDownloadTasks } from '../Downloads/hooks/useDownloadTasks';
import { useDashboardData } from './hooks/useDashboardData';
import { useDashboardLayoutState } from './hooks/useDashboardLayoutState';
import { useSpeedLimit } from './hooks/useSpeedLimit';
import { EngineTile } from './components/tiles/EngineTile';
import { SpeedLimitTile } from './components/tiles/SpeedLimitTile';
import { NatTile } from './components/tiles/NatTile';
import { SpeedTile } from './components/tiles/SpeedTile';
import { ActiveTile } from './components/tiles/ActiveTile';
import { TransferTile } from './components/tiles/TransferTile';
import { TasksTile } from './components/tiles/TasksTile';
import { ActivityTile } from './components/ActivityTile';
import {
  DashboardGrid,
  type DashboardGridItem,
} from './components/DashboardGrid';
import { DashboardLayoutMenu } from './components/DashboardLayoutMenu';
import {
  DEFAULT_TILE_SPAN,
  packDashboardLayout,
  type DashboardTileId,
  type DashboardTileSpan,
} from './constants';
import { selectRecentTasks } from './utils/taskOrder';

/**
 * 仪表盘页
 * @returns 仪表盘元素
 */
export const DashboardPage: React.FC = () => {
  const { tasks, groupedTasks } = useDownloadTasks();
  const { samples, stats, transfer, engine, nat, activity } =
    useDashboardData();
  const {
    limited,
    toggle,
    setMode,
    pendingMode,
    error,
    downloadLimit,
    uploadLimit,
    turtle,
    reason,
  } = useSpeedLimit();
  const {
    layout,
    hidden,
    visibleIds,
    activePreset,
    canUndo,
    applyPreset,
    toggleTile,
    resetAll,
    undo,
    handleLayoutChange,
  } = useDashboardLayoutState();

  // 下载速度序列
  const downValues = useMemo(
    () => samples.map((sample) => sample.downloadSpeed),
    [samples],
  );
  // 上传速度序列
  const upValues = useMemo(
    () => samples.map((sample) => sample.uploadSpeed),
    [samples],
  );
  // 近期任务按批次聚合
  const recentTasks = useMemo(
    () => selectRecentTasks(groupedTasks),
    [groupedTasks],
  );
  // 活跃批次数
  const activeBatchCount = useMemo(
    () =>
      groupedTasks.filter((task) =>
        ['active', 'waiting', 'paused'].includes(task.status),
      ).length,
    [groupedTasks],
  );

  // 紧凑排列后的布局
  const displayLayout = useMemo(
    () => packDashboardLayout(layout, visibleIds),
    [layout, visibleIds],
  );

  // 磁贴占位映射
  const spanMap = useMemo(() => {
    const map = new Map<DashboardTileId, DashboardTileSpan>();
    displayLayout.forEach((item) => {
      map.set(item.i, { w: item.w, h: item.h });
    });
    return map;
  }, [displayLayout]);

  // 获取磁贴占位
  const spanOf = useCallback(
    (id: DashboardTileId): DashboardTileSpan =>
      spanMap.get(id) ?? DEFAULT_TILE_SPAN,
    [spanMap],
  );

  // 全部磁贴
  const allItems = useMemo<DashboardGridItem[]>(
    () => [
      {
        id: 'engine',
        node: <EngineTile engine={engine} span={spanOf('engine')} />,
      },
      {
        id: 'speedLimit',
        node: (
          <SpeedLimitTile
            limited={limited}
            downloadLimit={downloadLimit}
            uploadLimit={uploadLimit}
            onToggle={toggle}
            onSelectMode={setMode}
            turtle={turtle}
            reason={reason}
            pendingMode={pendingMode}
            error={error}
            span={spanOf('speedLimit')}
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
            span={spanOf('speedDown')}
          />
        ),
      },
      {
        id: 'speedUp',
        node: (
          <SpeedTile
            kind="up"
            speed={stats.uploadSpeed}
            values={upValues}
            span={spanOf('speedUp')}
          />
        ),
      },
      {
        id: 'active',
        node: (
          <ActiveTile
            tasks={groupedTasks}
            activeCount={activeBatchCount}
            span={spanOf('active')}
          />
        ),
      },
      {
        id: 'transfer',
        node: <TransferTile transfer={transfer} span={spanOf('transfer')} />,
      },
      {
        id: 'activity',
        node: (
          <ActivityTile
            activity={activity}
            tasks={tasks}
            span={spanOf('activity')}
          />
        ),
      },
      {
        id: 'tasks',
        node: <TasksTile tasks={recentTasks} span={spanOf('tasks')} />,
      },
      {
        id: 'nat',
        node: <NatTile nat={nat} span={spanOf('nat')} />,
      },
    ],
    [
      activeBatchCount,
      activity,
      downValues,
      downloadLimit,
      engine,
      error,
      groupedTasks,
      limited,
      nat,
      pendingMode,
      reason,
      recentTasks,
      setMode,
      spanOf,
      stats,
      tasks,
      toggle,
      transfer,
      turtle,
      upValues,
      uploadLimit,
    ],
  );

  // 可见磁贴
  const gridItems = useMemo(
    () => allItems.filter((item) => visibleIds.includes(item.id)),
    [allItems, visibleIds],
  );

  return (
    <PanelShell
      title={t("Dashboard")}
      contentPadding="0 16px 0"
      actions={
        <DashboardLayoutMenu
          activePreset={activePreset}
          hidden={hidden}
          canUndo={canUndo}
          onApplyPreset={applyPreset}
          onToggleTile={toggleTile}
          onReset={resetAll}
          onUndo={undo}
        />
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
