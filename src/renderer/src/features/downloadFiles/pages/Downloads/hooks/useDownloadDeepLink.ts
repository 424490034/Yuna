import { useEffect, useRef, useState } from 'react';
import type {
  DownloadStatusFilter,
  DownloadTaskType,
  DownloadTaskView,
} from '../types';

/** 深链参数 */
export interface DownloadDeepLinkOptions {
  /** 当前搜索词 */
  search: string;
  /** 当前状态筛选 */
  statusFilters: DownloadStatusFilter[];
  /** 当前类型筛选 */
  typeFilters: DownloadTaskType[];
  /** 当前聚焦任务 */
  focusTaskId: string | null;
  /** 当前聚焦批次 */
  focusGroupId?: string | null;
  /** 更新搜索词 */
  onSearch: (value: string) => void;
  /** 更新状态筛选 */
  onStatus: (value: DownloadStatusFilter[]) => void;
  /** 更新类型筛选 */
  onType: (value: DownloadTaskType[]) => void;
  /** 更新聚焦任务 */
  onFocusTask: (value: string | null) => void;
  /** 更新聚焦批次 */
  onFocusGroup?: (value: string | null) => void;
}

/** 支持的状态筛选 */
const STATUS_FILTERS = new Set<DownloadStatusFilter>([
  'active',
  'completed',
  'error',
]);

/** 支持的类型筛选 */
const TYPE_FILTERS = new Set<DownloadTaskType>([
  'http',
  'ftp',
  'bt',
  'magnet',
  'metalink',
]);

/**
 * 将单值或逗号列表解析为合法筛选值
 * @param raw 原始参数
 * @param allowed 允许值
 * @returns 筛选值
 */
const readFilter = <T extends string>(
  raw: string | null,
  allowed: Set<T>,
): T[] => {
  if (!raw) {
    return [];
  }
  return [
    ...new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter((item): item is T => allowed.has(item as T)),
    ),
  ];
};

/**
 * 同步下载页深链参数
 * @param options 当前值与更新函数
 */
export const useDownloadDeepLink = (options: DownloadDeepLinkOptions): void => {
  const [ready, setReady] = useState(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // 首次进入时读取 URL 参数
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const current = optionsRef.current;
    const query = params.get('q');
    if (query) {
      current.onSearch(query);
    }
    const type = readFilter(params.get('type'), TYPE_FILTERS);
    if (type.length > 0) {
      current.onType(type);
    }
    const status = readFilter(params.get('status'), STATUS_FILTERS);
    if (status.length > 0) {
      current.onStatus(status);
    }
    const task = params.get('task');
    if (task) {
      current.onFocusTask(task);
    }
    const group = params.get('group');
    if (group) {
      current.onFocusGroup?.(group);
    }
    setReady(true);
  }, []);

  // 当前状态变化后回写 URL
  useEffect(() => {
    if (!ready) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const setOrDelete = (key: string, value: string): void => {
      if (value) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
    };
    setOrDelete('q', options.search.trim());
    setOrDelete(
      'status',
      options.statusFilters.length > 0 ? options.statusFilters.join(',') : '',
    );
    setOrDelete(
      'type',
      options.typeFilters.length > 0 ? options.typeFilters.join(',') : '',
    );
    setOrDelete('task', options.focusTaskId ?? '');
    setOrDelete('group', options.focusGroupId ?? '');
    const query = params.toString();
    const next = `${window.location.pathname}${query ? `?${query}` : ''}${
      window.location.hash
    }`;
    window.history.replaceState(window.history.state, '', next);
  }, [
    options.focusGroupId,
    options.focusTaskId,
    options.search,
    options.statusFilters,
    options.typeFilters,
    ready,
  ]);
};

/** 深链任务聚焦参数 */
export interface DownloadDeepLinkFocusOptions {
  /** 待聚焦任务标识 */
  focusTaskId: string | null;
  /** 当前任务列表 */
  tasks: DownloadTaskView[];
  /** 任务是否加载中 */
  loading: boolean;
  /** 命中任务后的聚焦回调 */
  onFocus: (taskId: string) => void;
  /** 任务已不存在时的回调 */
  onMissing: () => void;
}

/**
 * 应用深链任务聚焦
 * 加载完成前不判定任务缺失，命中后只应用一次，避免任务刷新覆盖用户选择
 * @param options 聚焦参数
 */
export const useDownloadDeepLinkFocus = (
  options: DownloadDeepLinkFocusOptions,
): void => {
  // 最新参数引用
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // 已应用的焦点任务
  const appliedRef = useRef<string | null>(null);

  // 监听焦点任务与加载状态
  useEffect(() => {
    const { focusTaskId, tasks, loading } = optionsRef.current;
    if (!focusTaskId) {
      appliedRef.current = null;
      return;
    }
    if (appliedRef.current === focusTaskId) {
      return;
    }
    if (loading) {
      return;
    }
    const target = tasks.find((task) => task.id === focusTaskId);
    appliedRef.current = focusTaskId;
    if (!target) {
      optionsRef.current.onMissing();
      return;
    }
    optionsRef.current.onFocus(focusTaskId);
  }, [options.focusTaskId, options.tasks, options.loading]);
};
