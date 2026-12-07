import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../../i18n';
import { useResizeDetector } from 'react-resize-detector';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import { useMessage } from '../../../../../hooks/useMessage';
import { usePurgeTaskResult } from '../../../../../apis/aria2/query';
import { filterAndSortTasks } from '../utils/filter';
import type { DownloadTaskView } from '../types';
import { countPurgeableTasks } from '../utils/purge';
import { useDownloadTasks } from './useDownloadTasks';
import { useDownloadStats } from './useDownloadStats';
import { useDownloadViewPreferences } from './useDownloadViewPreferences';
import {
  useDownloadDeepLink,
  useDownloadDeepLinkFocus,
} from './useDownloadDeepLink';
import { useDownloadsSelection } from './useDownloadsSelection';
import { useMagnetMetadataSelection } from './useMagnetMetadataSelection';
import { useTaskActions } from './useTaskActions';
import { usePluginOperationActions } from './usePluginOperationActions';
import { useMediaTasks } from './useMediaTasks';
import { useRetryQueue } from './useRetryQueue';

/** 页面状态 */
export type DownloadsPageState = ReturnType<typeof useDownloadsPageState>;

/**
 * 下载页数据与视图状态
 * 汇总任务、筛选、选择、任务操作与深链同步
 * @returns 页面状态
 */
export const useDownloadsPageState = () => {
  // 下载中心导航
  const {
    filter,
    setFilter,
    focusTaskId,
    setFocusTaskId,
    focusGroupId,
    setFocusGroupId,
    openAddTask,
    navigate,
  } = useDownloadCenterNav();
  // 任务数据
  const { tasks, groupedTasks, isLoading, error, offline, retry } =
    useDownloadTasks();
  // 任务操作
  const taskActions = useTaskActions();
  // 插件操作
  const pluginOperations = usePluginOperationActions({ refreshTasks: retry });
  // 媒体任务
  const mediaTasks = useMediaTasks();
  // 磁力元数据选择
  const magnetSelection = useMagnetMetadataSelection();
  // 全局统计
  const stats = useDownloadStats();
  // 搜索词
  const [search, setSearch] = useState('');
  // 批量操作进行中
  const [bulkBusy, setBulkBusy] = useState(false);
  // 视图偏好
  const {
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
  } = useDownloadViewPreferences();
  // 检查器是否可见
  const inspectorVisible = preferences.inspectorVisible;

  useDownloadDeepLink({
    search,
    statusFilters: preferences.statusFilters,
    typeFilters: preferences.typeFilters,
    focusTaskId,
    focusGroupId,
    onSearch: setSearch,
    onStatus: (value) => {
      setStatusFilters(value);
      if (value.length === 1) {
        setFilter(value[0]);
      }
    },
    onType: setTypeFilters,
    onFocusTask: setFocusTaskId,
    onFocusGroup: setFocusGroupId,
  });

  // 当前筛选与排序后的可见任务，选择与批量操作只能作用于该范围
  const { sorted, counts, typeCounts } = useMemo(
    () =>
      filterAndSortTasks({
        tasks: groupedTasks,
        statusFilters: preferences.statusFilters,
        typeFilters: preferences.typeFilters,
        search,
        sortColumn: preferences.sortColumn,
        sortDirection: preferences.sortDirection,
      }),
    [
      groupedTasks,
      preferences.statusFilters,
      preferences.typeFilters,
      search,
      preferences.sortColumn,
      preferences.sortDirection,
    ],
  );

  // 当前可见行包含的可选择任务
  const selectableIds = useMemo(
    () =>
      sorted.flatMap((entry) =>
        entry.isGroup
          ? (entry.children ?? []).map((child) => child.id)
          : [entry.id],
      ),
    [sorted],
  );

  // 可清理的已完成、失败与已移除任务数量
  const purgeableCount = useMemo(() => countPurgeableTasks(tasks), [tasks]);

  // 焦点任务删除或隐藏后同步深链参数，保持地址栏与当前焦点一致
  const handleFocusedTaskLost = useCallback(
    (nextId: string | null) => {
      setFocusTaskId(nextId);
    },
    [setFocusTaskId],
  );

  // 选择状态
  const {
    selectedIds,
    selected,
    focusedId,
    allSelected,
    partiallySelected,
    handleRowSelect,
    toggleTask,
    toggleGroup,
    selectAll,
    clearSelection,
    setSelectedIds,
    setFocusedId,
  } = useDownloadsSelection(tasks, {
    entries: sorted,
    selectableIds,
    onFocusedTaskLost: handleFocusedTaskLost,
  });

  // 当前打开的批次
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  // 当前打开的批次父行
  const selectedGroup = useMemo(
    () =>
      openGroupId
        ? groupedTasks.find((task) => task.groupId === openGroupId) ?? null
        : null,
    [groupedTasks, openGroupId],
  );
  // 批次父行消失后关闭抽屉
  useEffect(() => {
    if (openGroupId && !selectedGroup) {
      setOpenGroupId(null);
    }
  }, [openGroupId, selectedGroup]);

  // 外部批次聚焦时打开对应抽屉
  useEffect(() => {
    if (
      focusGroupId &&
      groupedTasks.some((task) => task.groupId === focusGroupId)
    ) {
      setOpenGroupId(focusGroupId);
    }
  }, [focusGroupId, groupedTasks]);

  // 打开批次抽屉
  const handleOpenGroup = useCallback(
    (group: DownloadTaskView) => {
      setFocusGroupId(null);
      setOpenGroupId(group.groupId ?? null);
    },
    [setFocusGroupId],
  );

  // 关闭批次抽屉
  const handleCloseGroup = useCallback(() => {
    setFocusGroupId(null);
    setOpenGroupId(null);
  }, [setFocusGroupId]);

  // 框选父行时展开为子任务标识
  const expandSelectionIds = useCallback(
    (ids: string[]) => {
      const entryMap = new Map(sorted.map((entry) => [entry.id, entry]));
      return ids.flatMap((id) => {
        const entry = entryMap.get(id);
        if (entry?.isGroup) {
          return (entry.children ?? []).map((child) => child.id);
        }
        return entry ? [id] : [];
      });
    },
    [sorted],
  );

  // 清理已完成记录请求
  const [, purge] = usePurgeTaskResult(true);
  // 消息提示
  const message = useMessage();
  // 表格尺寸测量
  const { height, ref: tableRef } = useResizeDetector();

  // 外部导航筛选变化时同步到多选状态筛选
  const previousNavFilter = useRef(filter);
  useEffect(() => {
    if (previousNavFilter.current === filter) {
      return;
    }
    previousNavFilter.current = filter;
    setStatusFilters(filter === 'all' ? [] : [filter]);
  }, [filter, setStatusFilters]);

  // 失败任务自动重试队列
  const retryQueue = useRetryQueue({ tasks, retryTask: taskActions.retryTask });

  // 任务名称映射
  const taskNameById = useMemo(
    () => new Map(tasks.map((task) => [task.id, task.name])),
    [tasks],
  );

  // 解析任务名称
  const resolveName = useCallback(
    (gid: string) => taskNameById.get(gid) ?? gid,
    [taskNameById],
  );

  // 命中深链任务后选中并聚焦，触发虚拟列表滚动与焦点描边
  const handleDeepLinkFocus = useCallback(
    (taskId: string) => {
      const target = tasks.find((task) => task.id === taskId);
      if (target?.group) {
        setOpenGroupId(target.group.id);
      } else {
        setInspectorVisible(true);
      }
      setSelectedIds([taskId]);
      setFocusedId(taskId);
    },
    [setFocusedId, setInspectorVisible, setSelectedIds, tasks],
  );

  // 深链任务已删除时提示并清理参数
  const handleDeepLinkMissing = useCallback(() => {
    setFocusTaskId(null);
    message.warning(t("The linked task was removed"));
  }, [message, setFocusTaskId]);

  // 加载完成后应用深链任务，保留 URL 中的 task 参数以便刷新复现
  useDownloadDeepLinkFocus({
    focusTaskId,
    tasks,
    loading: isLoading,
    onFocus: handleDeepLinkFocus,
    onMissing: handleDeepLinkMissing,
  });

  // 当前选中任务
  const selectedTask = selected[0] ?? null;
  // 检查器是否可用
  const inspectorEnabled = Boolean(selectedTask);

  return {
    filter,
    setFilter,
    focusTaskId,
    setFocusTaskId,
    openAddTask,
    navigate,
    tasks,
    groupedTasks,
    isLoading,
    error,
    offline,
    retry,
    taskActions,
    pluginOperations,
    mediaTasks,
    magnetSelection,
    stats,
    search,
    setSearch,
    bulkBusy,
    setBulkBusy,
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
    inspectorVisible,
    sorted,
    selectableIds,
    counts,
    typeCounts,
    purgeableCount,
    openGroupId,
    selectedGroup,
    handleOpenGroup,
    handleCloseGroup,
    expandSelectionIds,
    selectedIds,
    selected,
    focusedId,
    allSelected,
    partiallySelected,
    handleRowSelect,
    toggleTask,
    toggleGroup,
    selectAll,
    clearSelection,
    setSelectedIds,
    setFocusedId,
    purge,
    message,
    height,
    tableRef,
    retryQueue,
    resolveName,
    selectedTask,
    inspectorEnabled,
  };
};
