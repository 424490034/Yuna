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

/** 读取合法筛选值集合 */
const readFilterList = <T extends string>(
  value: unknown,
  allowed: readonly T[],
): T[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          (value as unknown[]).filter(
            (item): item is T =>
              typeof item === 'string' &&
              (allowed as readonly string[]).includes(item),
          ),
        ),
      ]
    : [];

/** 按存储顺序恢复列，未知列忽略，缺失列追加并去重 */
const readColumns = (value: unknown): DownloadColumn[] => {
  // 默认列定义
  const defaults: DownloadColumn[] = DEFAULT_COLUMNS.map((column) => ({
    ...column,
  }));
  // 默认列索引
  const byId = new Map(defaults.map((column) => [column.id, column] as const));
  // 已使用列标识
  const used = new Set<DownloadColumnId>();
  // 存储列列表
  const stored: unknown[] = Array.isArray(value) ? value : [];
  const result = stored.reduce<DownloadColumn[]>((columns, item) => {
    if (!item || typeof item !== 'object') {
      return columns;
    }
    const record = item as { id?: unknown; visible?: unknown; width?: unknown };
    if (typeof record.id !== 'string') {
      return columns;
    }
    const base = byId.get(record.id as DownloadColumnId);
    if (!base || used.has(base.id)) {
      return columns;
    }
    used.add(base.id);
    columns.push({
      ...base,
      visible:
        typeof record.visible === 'boolean' ? record.visible : base.visible,
      width:
        typeof record.width === 'number' && Number.isFinite(record.width)
          ? Math.max(base.minWidth, Math.round(record.width))
          : base.width,
    });
    return columns;
  }, []);
  return [
    ...result,
    ...defaults
      .filter((column) => !used.has(column.id))
      .map((column) => ({ ...column })),
  ];
};

/** 读取持久化偏好 */
const readPreferences = (): DownloadViewPreferences => {
  const stored = Storage.get<DownloadViewPreferences | null>(STORAGE_KEY, null);
  if (!stored) {
    return DEFAULT_PREFERENCES;
  }
  return {
    columns: readColumns(stored.columns),
    sortColumn: stored.sortColumn ?? 'createdAt',
    sortDirection: stored.sortDirection ?? 'desc',
    inspectorVisible: Boolean(stored.inspectorVisible),
    statusFilters: readFilterList(stored.statusFilters, DOWNLOAD_STATUS_FILTERS),
    typeFilters: readFilterList(stored.typeFilters, DOWNLOAD_TYPE_FILTERS),
  };
};

/** 下载列表视图偏好 */
export const useDownloadViewPreferences = () => {
  // 当前偏好
  const [preferences, setPreferences] = useState<DownloadViewPreferences>(
    readPreferences,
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
          ? { ...column, width: Math.max(column.minWidth, Math.round(width)) }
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

  // 移动列顺序
  const moveColumn = useCallback(
    (source: DownloadColumnId, target: DownloadColumnId) => {
      if (source === target || source === 'name' || target === 'name') {
        return;
      }
      setPreferences((prev) => {
        const columns = [...prev.columns];
        const from = columns.findIndex((column) => column.id === source);
        const to = columns.findIndex((column) => column.id === target);
        if (from < 0 || to < 0) {
          return prev;
        }
        const [moved] = columns.splice(from, 1);
        columns.splice(to, 0, moved);
        return { ...prev, columns };
      });
    },
    [],
  );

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

  // 恢复默认排序
  const resetSort = useCallback(() => {
    setPreferences((prev) => ({
      ...prev,
      sortColumn: 'createdAt',
      sortDirection: 'desc',
    }));
  }, []);

  // 切换检查器
  const setInspectorVisible = useCallback((visible: boolean) => {
    setPreferences((prev) => ({ ...prev, inspectorVisible: visible }));
  }, []);

  // 设置状态筛选
  const setStatusFilters = useCallback((next: DownloadStatusFilter[]) => {
    setPreferences((prev) => ({ ...prev, statusFilters: [...new Set(next)] }));
  }, []);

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
    moveColumn,
    setSort,
    resetSort,
    setInspectorVisible,
    setStatusFilters,
    toggleStatusFilter,
    setTypeFilters,
    toggleTypeFilter,
    clearFilters,
  };
};
