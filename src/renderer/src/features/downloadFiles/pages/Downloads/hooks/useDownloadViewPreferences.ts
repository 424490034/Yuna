import { useCallback, useEffect, useMemo, useState } from 'react';
import { Storage } from '../../../../../utils/storage';
import { DEFAULT_COLUMNS } from '../utils';
import type {
  DownloadColumn,
  DownloadColumnId,
  DownloadSortColumn,
  DownloadSortDirection,
  DownloadViewPreferences,
} from '../types';

/** 偏好存储键 */
const STORAGE_KEY = 'download-center:view-preferences';

/** 默认偏好 */
const DEFAULT_PREFERENCES: DownloadViewPreferences = {
  columns: DEFAULT_COLUMNS.map((column) => ({ ...column })),
  sortColumn: 'createdAt',
  sortDirection: 'desc',
  inspectorVisible: false,
};

/**
 * 读取持久化偏好
 * @returns 视图偏好
 */
const readPreferences = (): DownloadViewPreferences => {
  const stored = Storage.get<DownloadViewPreferences | null>(STORAGE_KEY, null);
  if (!stored || !Array.isArray(stored.columns)) {
    return DEFAULT_PREFERENCES;
  }
  return {
    columns: DEFAULT_PREFERENCES.columns.map((column) => {
      const matched = stored.columns.find((item) => item.id === column.id);
      return matched
        ? { ...column, visible: matched.visible, width: matched.width }
        : column;
    }),
    sortColumn: stored.sortColumn ?? 'createdAt',
    sortDirection: stored.sortDirection ?? 'desc',
    inspectorVisible: Boolean(stored.inspectorVisible),
  };
};

/**
 * 下载列表视图偏好
 * @returns 偏好与更新方法
 */
export const useDownloadViewPreferences = () => {
  // 当前偏好
  const [preferences, setPreferences] = useState<DownloadViewPreferences>(
    () => readPreferences(),
  );

  // 持久化偏好
  useEffect(() => {
    Storage.set(STORAGE_KEY, preferences);
  }, [preferences]);

  // 可见列
  const visibleColumns = useMemo<DownloadColumn[]>(
    () => preferences.columns.filter((column) => column.visible),
    [preferences.columns],
  );

  // 切换列可见性
  const toggleColumn = useCallback((id: DownloadColumnId) => {
    setPreferences((prev) => ({
      ...prev,
      columns: prev.columns.map((column) =>
        column.id === id ? { ...column, visible: !column.visible } : column,
      ),
    }));
  }, []);

  // 调整列宽
  const setColumnWidth = useCallback((id: DownloadColumnId, width: number) => {
    setPreferences((prev) => ({
      ...prev,
      columns: prev.columns.map((column) =>
        column.id === id
          ? {
              ...column,
              width: Math.max(column.minWidth, Math.round(width)),
            }
          : column,
      ),
    }));
  }, []);

  // 恢复默认列
  const resetColumns = useCallback(() => {
    setPreferences((prev) => ({
      ...prev,
      columns: DEFAULT_COLUMNS.map((column) => ({ ...column })),
    }));
  }, []);

  // 设置排序
  const setSort = useCallback(
    (column: DownloadSortColumn, direction?: DownloadSortDirection) => {
      setPreferences((prev) => {
        const nextDirection =
          direction ??
          (prev.sortColumn === column
            ? prev.sortDirection === 'asc'
              ? 'desc'
              : 'asc'
            : 'asc');
        return {
          ...prev,
          sortColumn: column,
          sortDirection: nextDirection,
        };
      });
    },
    [],
  );

  // 切换检查器
  const setInspectorVisible = useCallback((visible: boolean) => {
    setPreferences((prev) => ({ ...prev, inspectorVisible: visible }));
  }, []);

  return {
    preferences,
    visibleColumns,
    toggleColumn,
    setColumnWidth,
    resetColumns,
    setSort,
    setInspectorVisible,
  };
};
