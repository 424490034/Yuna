import { useCallback, useMemo, useState } from 'react';
import { Storage } from '../../../../../utils/storage';
import {
  DASHBOARD_HIDDEN_KEY,
  DEFAULT_DASHBOARD_LAYOUT,
  canAddTile,
  canRemoveTile,
  getVisibleTileIds,
  isDashboardTileId,
  type DashboardLayoutItem,
  type DashboardPresetId,
  type DashboardTileId,
} from '../constants';
import {
  PRESETS,
  buildPresetLayout,
  matchDashboardPreset,
} from '../presets';
import { useDashboardLayout } from './useDashboardLayout';

/** 布局快照 */
interface DashboardLayoutSnapshot {
  /** 隐藏磁贴 */
  hidden: DashboardTileId[];
  /** 布局 */
  layout: DashboardLayoutItem[];
}

/** 撤销历史上限 */
const HISTORY_LIMIT = 20;

/**
 * 读取隐藏磁贴
 * @returns 隐藏磁贴
 */
const readHidden = (): DashboardTileId[] => {
  const raw: unknown = Storage.get(DASHBOARD_HIDDEN_KEY, []);
  if (!Array.isArray(raw)) {
    return [];
  }
  const hidden = Array.from(
    new Set(
      raw.filter(
        (entry): entry is DashboardTileId =>
          typeof entry === 'string' && isDashboardTileId(entry),
      ),
    ),
  );
  // 全部隐藏会导致仪表盘空白，回退到全部显示
  return hidden.length >= PRESETS.all.visible.length ? [] : hidden;
};

/**
 * 仪表盘布局状态
 * 统一管理可见性、预设、撤销与几何布局
 * @returns 布局状态与操作方法
 */
export const useDashboardLayoutState = () => {
  const { layout, handleLayoutChange, replaceLayout } = useDashboardLayout();
  const [hidden, setHidden] = useState<DashboardTileId[]>(readHidden);
  const [history, setHistory] = useState<DashboardLayoutSnapshot[]>([]);

  // 持久化隐藏磁贴
  const persistHidden = useCallback((next: DashboardTileId[]) => {
    const cloned = [...next];
    setHidden(cloned);
    Storage.set(DASHBOARD_HIDDEN_KEY, cloned);
  }, []);

  // 记录操作快照
  const pushHistory = useCallback(() => {
    setHistory((previous) => [
      ...previous.slice(-(HISTORY_LIMIT - 1)),
      { hidden: [...hidden], layout: layout.map((item) => ({ ...item })) },
    ]);
  }, [hidden, layout]);

  // 应用布局预设
  const applyPreset = useCallback(
    (presetId: DashboardPresetId) => {
      const preset = PRESETS[presetId];
      if (!preset) {
        return;
      }
      pushHistory();
      const visibleSet = new Set(preset.visible);
      persistHidden(PRESETS.all.visible.filter((id) => !visibleSet.has(id)));
      replaceLayout(buildPresetLayout(presetId));
    },
    [persistHidden, pushHistory, replaceLayout],
  );

  // 切换磁贴可见性
  const toggleTile = useCallback(
    (id: DashboardTileId) => {
      if (!isDashboardTileId(id)) {
        return;
      }
      if (hidden.includes(id)) {
        if (!canAddTile(hidden, id)) {
          return;
        }
        pushHistory();
        persistHidden(hidden.filter((item) => item !== id));
        return;
      }
      if (!canRemoveTile(hidden, id)) {
        return;
      }
      pushHistory();
      persistHidden([...hidden, id]);
    },
    [hidden, persistHidden, pushHistory],
  );

  // 重置布局与可见性
  const resetAll = useCallback(() => {
    pushHistory();
    persistHidden([]);
    replaceLayout(DEFAULT_DASHBOARD_LAYOUT.map((item) => ({ ...item })));
  }, [persistHidden, pushHistory, replaceLayout]);

  // 撤销上一步布局操作
  const undo = useCallback(() => {
    const last = history[history.length - 1];
    if (!last) {
      return;
    }
    setHistory(history.slice(0, -1));
    persistHidden(last.hidden);
    replaceLayout(last.layout);
  }, [history, persistHidden, replaceLayout]);

  // 可见磁贴
  const visibleIds = useMemo(() => getVisibleTileIds(hidden), [hidden]);

  // 当前匹配的预设
  const activePreset = useMemo(
    () => matchDashboardPreset(layout, visibleIds),
    [layout, visibleIds],
  );

  // 判断磁贴是否可添加
  const canAdd = useCallback(
    (id: DashboardTileId) => canAddTile(hidden, id),
    [hidden],
  );

  // 判断磁贴是否可移除
  const canRemove = useCallback(
    (id: DashboardTileId) => canRemoveTile(hidden, id),
    [hidden],
  );

  return {
    layout,
    hidden,
    visibleIds,
    activePreset,
    canUndo: history.length > 0,
    canAdd,
    canRemove,
    applyPreset,
    toggleTile,
    resetAll,
    undo,
    handleLayoutChange,
  };
};
