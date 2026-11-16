import { useCallback, useEffect, useMemo, useState } from 'react';
import { Storage } from '../../../../../utils/storage';
import { DEFAULT_COLUMNS } from '../utils';
import { DOWNLOAD_STATUS_FILTERS, DOWNLOAD_TYPE_FILTERS } from '../utils/filter';
import type {
  DownloadColumn,
  DownloadColumnId,
  DownloadSortColumn,
  DownloadSortDirection,
  DownloadStatusFilter,
  DownloadTaskType,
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
  statusFilters: [],
  typeFilters: [],
};

/**
 * 读取合法筛选值集合
 * @param value 原始值
 * @param allowed 允许值
 * @returns 去重后的合法值
 */
const readFilterList = <T extends string>(
  value: unknown,
  allowed: readonly T[],
): T[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: T[] = [];
  value.forEach((item) => {
    if (
      typeof item === 'string' &&
      (allowed as readonly string[]).includes(item) &&
      !result.includes(item as T)
    ) {
      result.push(item as T);
    }
  });
  return result;
};

/**
 * 读取持久化偏好
 * @returns 视图偏好
 */
const readPreferences = (): DownloadViewPreferences => {
  const stored = Storage.get<DownloadViewPreferences | null>(STORAGE_KEY, null);
  if (!stored) {
    return DEFAULT_PREFERENCES;
  }
  return {
    columns: DEFAULT_PREFERENCES.columns.map((column) => {
      const matched = Array.isArray(stored.columns)
        ? stored.columns.find((item) => item.id === column.id)
        : undefined;
      return matched
        ? { ...column, visible: matched.visible, width: matched.width }
        : column;
    }),
    sortColumn: stored.sortColumn ?? 'createdAt',
    sortDirection: stored.sortDirection ?? 'desc',
    inspectorVisible: Boolean(stored.inspectorVisible),
    statusFilters: readFilterList(
      stored.statusFilters,
      DOWNLOAD_STATUS_FILTERS,
    ),
    typeFilters: readFilterList(stored.typeFilters, DOWNLOAD_TYPE_FILTERS),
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

  // 设置状态筛选
  const setStatusFilters = useCallback(
    (next: DownloadStatusFilter[]) => {
      setPreferences((prev) => ({ ...prev, statusFilters: [...new Set(next)] }));
    },
    [],
  );

  // 切换状态筛选（多选 OR）
  const toggleStatusFilter = useCallback((status: DownloadStatusFilter) => {
    setPreferences((prev) => ({
      ...prev,
      statusFilters: prev.statusFilters.includes(status)
        ? prev.statusFilters.filter((item) => item !== status)
        : [...prev.statusFilters, status],
    }));
  }, []);

  // 设置类型筛选
  const setTypeFilters = useCallback((next: DownloadTaskType[]) => {
    setPreferences((prev) => ({ ...prev, typeFilters: [...new Set(next)] }));
  }, []);

  // 切换类型筛选（多选 OR）
  const toggleTypeFilter = useCallback((type: DownloadTaskType) => {
    setPreferences((prev) => ({
      ...prev,
      typeFilters: prev.typeFilters.includes(type)
        ? prev.typeFilters.filter((item) => item !== type)
        : [...prev.typeFilters, type],
    }));
  }, []);

  // 清空全部筛选
  const clearFilters = useCallback(() => {
    setPreferences((prev) => ({ ...prev, statusFilters: [], typeFilters: [] }));
  }, []);

  return {
    preferences,
    visibleColumns,
    toggleColumn,
    setColumnWidth,
    resetColumns,
    setSort,
    setInspectorVisible,
    setStatusFilters,
    toggleStatusFilter,
    setTypeFilters,
    toggleTypeFilter,
    clearFilters,
  };
};
