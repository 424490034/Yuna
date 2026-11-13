import { useMemo } from 'react';
import type {
  DownloadFilterKey,
  DownloadSortColumn,
  DownloadSortDirection,
  DownloadTaskType,
  DownloadTaskView,
  DownloadTypeFilter,
} from '../types';

/** 过滤条件 */
interface FilterOptions {
  /** 任务列表 */
  tasks: DownloadTaskView[];
  /** 筛选键 */
  filter: DownloadFilterKey;
  /** 类型筛选 */
  typeFilter?: DownloadTypeFilter;
  /** 搜索词 */
  search: string;
  /** 排序列 */
  sortColumn: DownloadSortColumn;
  /** 排序方向 */
  sortDirection: DownloadSortDirection;
}

/**
 * 判断任务是否属于筛选
 * @param task 任务
 * @param filter 筛选键
 * @returns 是否匹配
 */
const matchesFilter = (task: DownloadTaskView, filter: DownloadFilterKey) => {
  switch (filter) {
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
    case 'all':
    default:
      return task.status !== 'removed';
  }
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
 * 过滤并排序任务
 * @param options 过滤条件
 * @returns 可见任务与计数
 */
export const filterAndSortTasks = (options: FilterOptions) => {
  const {
    tasks,
    filter,
    typeFilter = 'all',
    search,
    sortColumn,
    sortDirection,
  } = options;
  const normalizedSearch = search.trim().toLowerCase();

  const filtered = tasks.filter((task) => {
    if (!matchesFilter(task, filter)) {
      return false;
    }
    if (typeFilter !== 'all' && task.type !== typeFilter) {
      return false;
    }
    if (!normalizedSearch) {
      return true;
    }
    return (
      task.name.toLowerCase().includes(normalizedSearch) ||
      task.dir.toLowerCase().includes(normalizedSearch) ||
      task.uris.some((uri) =>
        uri.toLowerCase().includes(normalizedSearch),
      )
    );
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
    counts: {
      all: tasks.filter((task) => task.status !== 'removed').length,
      active: tasks.filter((task) =>
        matchesFilter(task, 'active'),
      ).length,
      completed: tasks.filter((task) => matchesFilter(task, 'completed'))
        .length,
      error: tasks.filter((task) => matchesFilter(task, 'error')).length,
    },
    typeCounts: {
      all: tasks.filter((task) => task.status !== 'removed').length,
      http: tasks.filter((task) => task.type === 'http').length,
      ftp: tasks.filter((task) => task.type === 'ftp').length,
      bt: tasks.filter((task) => task.type === 'bt').length,
      magnet: tasks.filter((task) => task.type === 'magnet').length,
      metalink: tasks.filter((task) => task.type === 'metalink').length,
    } satisfies Record<DownloadTaskType | 'all', number>,
  };
};

/**
 * 任务计数
 * @param tasks 任务列表
 * @returns 各筛选计数
 */
export const useDownloadCounts = (tasks: DownloadTaskView[]) =>
  useMemo(
    () => ({
      all: tasks.filter((task) => task.status !== 'removed').length,
      active: tasks.filter((task) =>
        matchesFilter(task, 'active'),
      ).length,
      completed: tasks.filter((task) => matchesFilter(task, 'completed'))
        .length,
      error: tasks.filter((task) => matchesFilter(task, 'error')).length,
    }),
    [tasks],
  );
