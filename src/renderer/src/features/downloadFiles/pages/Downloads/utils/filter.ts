import { useMemo } from 'react';
import type {
  DownloadSortColumn,
  DownloadSortDirection,
  DownloadStatusCounts,
  DownloadStatusFilter,
  DownloadTaskType,
  DownloadTaskView,
  DownloadTypeCounts,
} from '../types';

/** 全部状态筛选项 */
export const DOWNLOAD_STATUS_FILTERS: readonly DownloadStatusFilter[] = [
  'active',
  'completed',
  'error',
];

/** 全部类型筛选项 */
export const DOWNLOAD_TYPE_FILTERS: readonly DownloadTaskType[] = [
  'http',
  'ftp',
  'bt',
  'magnet',
  'metalink',
];

/** 过滤条件 */
interface FilterOptions {
  /** 任务列表 */
  tasks: DownloadTaskView[];
  /** 状态筛选（空表示全部） */
  statusFilters?: DownloadStatusFilter[];
  /** 类型筛选（空表示全部） */
  typeFilters?: DownloadTaskType[];
  /** 搜索词 */
  search: string;
  /** 排序列 */
  sortColumn: DownloadSortColumn;
  /** 排序方向 */
  sortDirection: DownloadSortDirection;
}

/**
 * 判断任务是否属于某个状态筛选
 * @param task 任务
 * @param status 状态筛选
 * @returns 是否匹配
 */
const matchesSingleStatus = (
  task: DownloadTaskView,
  status: DownloadStatusFilter,
): boolean => {
  switch (status) {
    case 'active':
      return (
        task.status === 'active' ||
        task.status === 'waiting' ||
        task.status === 'paused'
      );
    case 'completed':
      return task.status === 'complete';
    case 'error':
      return task.status === 'error';
    default:
      return false;
  }
};

/**
 * 判断任务是否属于某个状态筛选
 * @param task 任务或批次父行
 * @param status 状态筛选
 * @returns 是否匹配
 */
export const matchesStatus = (
  task: DownloadTaskView,
  status: DownloadStatusFilter,
): boolean => {
  if (task.isGroup) {
    return (task.children ?? []).some((child) =>
      matchesSingleStatus(child, status),
    );
  }
  return matchesSingleStatus(task, status);
};

/**
 * 判断任务是否属于状态筛选集合（多选 OR，空集合表示全部）
 * @param task 任务
 * @param filters 状态筛选集合
 * @returns 是否匹配
 */
export const matchesStatusFilter = (
  task: DownloadTaskView,
  filters: readonly DownloadStatusFilter[],
): boolean => {
  if (filters.length === 0) {
    return task.status !== 'removed';
  }
  return filters.some((status) => matchesStatus(task, status));
};

/**
 * 判断任务是否属于类型筛选集合（多选 OR，空集合表示全部）
 * @param task 任务
 * @param filters 类型筛选集合
 * @returns 是否匹配
 */
export const matchesTypeFilter = (
  task: DownloadTaskView,
  filters: readonly DownloadTaskType[],
): boolean => {
  if (filters.length === 0) {
    return true;
  }
  if (task.isGroup) {
    return (task.children ?? []).some((child) =>
      filters.includes(child.type),
    );
  }
  return filters.includes(task.type);
};

/**
 * 获取排序数值
 * @param task 任务
 * @param column 排序列
 * @returns 数值
 */
const getSortValue = (task: DownloadTaskView, column: DownloadSortColumn) => {
  switch (column) {
    case 'size':
      return task.totalBytes;
    case 'progress':
      return task.totalBytes > 0
        ? task.completedBytes / task.totalBytes
        : 0;
    case 'status':
      return task.status;
    case 'down':
      return task.downloadSpeed;
    case 'up':
      return task.uploadSpeed;
    case 'eta':
      return task.etaSeconds ?? Number.MAX_SAFE_INTEGER;
    case 'connections':
      return task.connections;
    case 'createdAt':
      return task.createdAt;
    case 'finishedAt':
      return task.finishedAt;
    case 'name':
    default:
      return task.name;
  }
};

/**
 * 统计状态筛选计数
 * @param tasks 任务列表
 * @returns 各状态计数
 */
const countStatus = (tasks: DownloadTaskView[]): DownloadStatusCounts => ({
  all: tasks.filter((task) => task.status !== 'removed').length,
  active: tasks.filter((task) => matchesStatus(task, 'active')).length,
  completed: tasks.filter((task) => matchesStatus(task, 'completed')).length,
  error: tasks.filter((task) => matchesStatus(task, 'error')).length,
});

/**
 * 统计类型筛选计数
 * @param tasks 任务列表
 * @returns 各类型计数
 */
const countType = (tasks: DownloadTaskView[]): DownloadTypeCounts => {
  const visible = tasks.filter((task) => task.status !== 'removed');
  return {
    all: visible.length,
    http: visible.filter((task) => task.type === 'http').length,
    ftp: visible.filter((task) => task.type === 'ftp').length,
    bt: visible.filter((task) => task.type === 'bt').length,
    magnet: visible.filter((task) => task.type === 'magnet').length,
    metalink: visible.filter((task) => task.type === 'metalink').length,
  };
};

/**
 * 判断任务是否命中搜索词
 * @param task 任务或批次父行
 * @param search 标准化搜索词
 * @returns 是否命中
 */
const matchesSearch = (task: DownloadTaskView, search: string): boolean => {
  if (!search) {
    return true;
  }
  const matchSingle = (item: DownloadTaskView): boolean =>
    item.name.toLowerCase().includes(search) ||
    item.dir.toLowerCase().includes(search) ||
    item.uris.some((uri) => uri.toLowerCase().includes(search));
  if (task.isGroup) {
    return (
      task.name.toLowerCase().includes(search) ||
      (task.children ?? []).some(matchSingle)
    );
  }
  return matchSingle(task);
};

/**
 * 过滤并排序任务
 * @param options 过滤条件
 * @returns 可见任务与计数
 */
export const filterAndSortTasks = (options: FilterOptions) => {
  const {
    tasks,
    statusFilters = [],
    typeFilters = [],
    search,
    sortColumn,
    sortDirection,
  } = options;
  const normalizedSearch = search.trim().toLowerCase();

  const filtered = tasks.filter((task) => {
    if (!matchesStatusFilter(task, statusFilters)) {
      return false;
    }
    if (!matchesTypeFilter(task, typeFilters)) {
      return false;
    }
    return matchesSearch(task, normalizedSearch);
  });

  const sorted = [...filtered].sort((left, right) => {
    const leftValue = getSortValue(left, sortColumn);
    const rightValue = getSortValue(right, sortColumn);
    if (typeof leftValue === 'string' && typeof rightValue === 'string') {
      return sortDirection === 'asc'
        ? leftValue.localeCompare(rightValue)
        : rightValue.localeCompare(leftValue);
    }
    const leftNumber = Number(leftValue);
    const rightNumber = Number(rightValue);
    return sortDirection === 'asc'
      ? leftNumber - rightNumber
      : rightNumber - leftNumber;
  });

  return {
    sorted,
    counts: countStatus(tasks),
    typeCounts: countType(tasks),
  };
};

/**
 * 任务计数
 * @param tasks 任务列表
 * @returns 各筛选计数
 */
export const useDownloadCounts = (tasks: DownloadTaskView[]) =>
  useMemo(() => countStatus(tasks), [tasks]);
