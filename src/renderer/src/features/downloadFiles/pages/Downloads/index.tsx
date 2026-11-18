import { t } from '../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import type { MenuProps } from 'antd';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderButton } from '../../components/ui/Button';
import { DownloaderDropdown } from '../../components/ui/Menu';
import { Alert, DownloaderEmpty } from '../../components/ui/Feedback';
import { formatBytes, formatSpeed } from './utils';
import { filterAndSortTasks } from './utils/filter';
import { countPurgeableTasks } from './utils/purge';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { useDownloadTasks } from './hooks/useDownloadTasks';
import { useMediaTasks } from './hooks/useMediaTasks';
import { useDownloadStats } from './hooks/useDownloadStats';
import { useDownloadViewPreferences } from './hooks/useDownloadViewPreferences';
import {
  useDownloadDeepLink,
  useDownloadDeepLinkFocus,
} from './hooks/useDownloadDeepLink';
import { useDownloadsSelection } from './hooks/useDownloadsSelection';
import { useMagnetMetadataSelection } from './hooks/useMagnetMetadataSelection';
import { useTaskActions } from './hooks/useTaskActions';
import { useDownloadsKeyboard } from './hooks/useDownloadsKeyboard';
import { usePluginOperationActions } from './hooks/usePluginOperationActions';
import {
  DEFAULT_RETRY_MAX_ATTEMPTS,
  useRetryQueue,
} from './hooks/useRetryQueue';
import { DownloadTable } from './components/DownloadTable';
import { MediaTaskPanel } from './components/MediaTaskPanel';
import { DownloadsTitle } from './components/DownloadsTitle';
import { DownloadsToolbar } from './components/DownloadsToolbar';
import { RetryQueuePanel } from './components/RetryQueuePanel';
import { StatusBar } from './components/StatusBar';
import { Inspector } from './components/Inspector';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { BtStorageDialog } from './components/BtStorageDialog';
import { MagnetFileSelectionDialog } from './components/MagnetFileSelectionDialog';
import { TaskBatchResultDialog } from './components/TaskBatchResultDialog';
import { PluginOperationDialog } from './components/PluginOperationDialog';
import { RemoveTasksDialog } from './components/RemoveTasksDialog';
import { RetryWithParamsDialog } from './components/RetryWithParamsDialog';
import type { BtStorageMode } from './components/BtStorageDialog';
import type { DownloadRowAction } from './components/DownloadRow';
import type { DownloadTaskView } from './types';
import { useGetTaskFiles } from '../../../../apis/aria2/query';
import { useOpenTaskFolder } from '../../../../apis/aria2/app';
import { filterRetryParamTasks } from './utils/retryParams';
import {
  buildBatchReAddItems,
  buildBatchStopSeedingItems,
  buildMoveResultItems,
  collectExistingRedownloadPaths,
  resolveMagnetCopy,
  resolveRedownloadGuard,
  summarizeBatchReAdd,
  summarizeBatchStopSeeding,
  summarizeMoveResult,
} from './utils/taskActionFeedback';
import {
  buildTaskErrorReport,
  mergeTaskLinks,
} from './utils/taskLinks';
import type {
  TaskActionFeedback,
  TaskActionFeedbackTone,
  TaskActionResultItem,
} from './utils/taskActionFeedback';
import {
  usePauseAllTask,
  useResumeAllTask,
} from '../../../../apis/aria2/task';
import { usePurgeTaskResult } from '../../../../apis/aria2/query';
import { copyText } from '../../../../utils/copy';
import { useMessage } from '../../../../hooks/useMessage';
import { DownloaderTheme } from '../../styles/tokens';

/** 确认操作类型 */
type ConfirmRequest =
  | { kind: 'remove'; task: DownloadTaskView }
  | { kind: 'remove-files'; task: DownloadTaskView }
  | { kind: 'redownload'; task: DownloadTaskView; existingPaths: string[] }
  | { kind: 'batch-remove'; gids: string[] }
  | { kind: 'batch-remove-files'; gids: string[] }
  | { kind: 'batch-redownload'; gids: string[]; existingPaths: string[] }
  | { kind: 'purge' };

/** 批量操作结果 */
interface BatchResultState {
  /** 标题 */
  title: string;
  /** 逐项结果 */
  items: TaskActionResultItem[];
}

/** BT 存储操作请求 */
interface BtStorageRequest {
  /** 目标任务 */
  task: DownloadTaskView;
  /** 操作模式 */
  mode: BtStorageMode;
}

/** 页面根元素 */
const PageRoot = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
`;

/** 表格容器 */
const TableArea = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
`;

/** 状态提示条 */
const StateBanner = styled(Alert)`
  margin-bottom: 8px;
  align-items: center;
  justify-content: space-between;
`;

/** 底部统计 */
const FooterStats = styled.div`
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 底部选择操作 */
const SelectionActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/**
 * 下载列表页
 * @returns 下载列表页元素
 */
export const DownloadsPage: React.FC = () => {
  const {
    filter,
    setFilter,
    focusTaskId,
    setFocusTaskId,
    openAddTask,
    navigate,
  } = useDownloadCenterNav();
  const { tasks, isLoading, error, offline, retry } = useDownloadTasks();
  const pluginOperations = usePluginOperationActions({ refreshTasks: retry });
  const mediaTasks = useMediaTasks();
  const magnetSelection = useMagnetMetadataSelection();
  const stats = useDownloadStats();
  const [search, setSearch] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  // 待确认的操作
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null,
  );
  // 确认操作处理中
  const [confirmLoading, setConfirmLoading] = useState(false);
  // BT 存储操作
  const [btStorageRequest, setBtStorageRequest] =
    useState<BtStorageRequest | null>(null);
  // 批量操作结果明细
  const [batchResult, setBatchResult] = useState<BatchResultState | null>(null);
  // 带参数重试任务队列
  const [retryParamsTasks, setRetryParamsTasks] = useState<
    DownloadTaskView[] | null
  >(null);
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
  const inspectorVisible = preferences.inspectorVisible;

  useDownloadDeepLink({
    search,
    statusFilters: preferences.statusFilters,
    typeFilters: preferences.typeFilters,
    focusTaskId,
    onSearch: setSearch,
    onStatus: (value) => {
      setStatusFilters(value);
      if (value.length === 1) {
        setFilter(value[0]);
      }
    },
    onType: setTypeFilters,
    onFocusTask: setFocusTaskId,
  });

  // 当前筛选与排序后的可见任务，选择与批量操作只能作用于该范围
  const { sorted, counts, typeCounts } = useMemo(
    () =>
      filterAndSortTasks({
        tasks,
        statusFilters: preferences.statusFilters,
        typeFilters: preferences.typeFilters,
        search,
        sortColumn: preferences.sortColumn,
        sortDirection: preferences.sortDirection,
      }),
    [
      tasks,
      preferences.statusFilters,
      preferences.typeFilters,
      search,
      preferences.sortColumn,
      preferences.sortDirection,
    ],
  );

  // 可清理的已完成、失败与已移除任务数量
  const purgeableCount = useMemo(
    () => countPurgeableTasks(tasks),
    [tasks],
  );

  const {
    selectedIds,
    selected,
    focusedId,
    allSelected,
    partiallySelected,
    handleRowSelect,
    toggleTask,
    selectAll,
    clearSelection,
    setSelectedIds,
    setFocusedId,
  } = useDownloadsSelection(sorted);
  const {
    pendingIds,
    pauseTask,
    resumeTask,
    retryTask,
    removeTask,
    redownloadTask,
    reseedTask,
    stopSeedingTask,
    checkRedownloadTarget,
    openTaskFile,
    fetchTaskMagnet,
    fetchTaskPrefill,
    pauseTasks,
    resumeTasks,
    retryTasks,
    retryTaskWithParams,
    redownloadTasks,
    reseedTasks,
    stopSeedingTasks,
    moveTasks,
    deleteTasks,
  } = useTaskActions();
  const [, fetchFiles] = useGetTaskFiles({ gid: '' });
  const [, openTaskFolder] = useOpenTaskFolder();
  const [, pauseAll] = usePauseAllTask();
  const [, resumeAll] = useResumeAllTask();
  const [, purge] = usePurgeTaskResult(true);
  const message = useMessage();
  const { height, ref } = useResizeDetector();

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
  const retryQueue = useRetryQueue({ tasks, retryTask });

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

  // 按色调展示操作反馈
  const showFeedback = useCallback(
    (feedback: TaskActionFeedback) => {
      const show = (tone: TaskActionFeedbackTone, text: string) => {
        if (tone === 'success') {
          message.success(text);
        } else if (tone === 'warning') {
          message.warning(text);
        } else if (tone === 'error') {
          message.error(text);
        } else {
          message.info(text);
        }
      };
      show(feedback.tone, feedback.text);
    },
    [message],
  );

  // 展示批量操作反馈与失败明细
  const presentActionResult = useCallback(
    (
      title: string,
      items: TaskActionResultItem[],
      feedback: TaskActionFeedback,
    ) => {
      showFeedback(feedback);
      if (feedback.needsDetail && items.length > 0) {
        setBatchResult({ title, items });
      }
    },
    [showFeedback],
  );

  // 执行队列移动
  const handleMoveRequest = useCallback(
    async (
      gids: string[],
      direction: 'up' | 'down' | 'top' | 'bottom',
    ) => {
      if (gids.length === 0) {
        return;
      }
      setBulkBusy(true);
      try {
        const response = await moveTasks(gids, direction);
        const items = buildMoveResultItems(response, resolveName);
        presentActionResult(
          gids.length > 1 ? t("Queue move result") : t("Queue move"),
          items,
          summarizeMoveResult(response),
        );
      } catch (err) {
        message.error((err as Error).message || t("Queue move failed"));
      } finally {
        setBulkBusy(false);
      }
    },
    [message, moveTasks, presentActionResult, resolveName],
  );

  // 重新下载前检查目标文件并按需确认覆盖
  const handleRedownloadRequest = useCallback(
    async (task: DownloadTaskView) => {
      try {
        const target = await checkRedownloadTarget(task.id);
        const guard = resolveRedownloadGuard(target);
        if (guard.requiresConfirm) {
          setConfirmRequest({
            kind: 'redownload',
            task,
            existingPaths: guard.existingPaths,
          });
          return;
        }
        await redownloadTask(task.id, false);
        message.success(t("Re-download started"));
      } catch (err) {
        message.error((err as Error).message || t("Re-download failed"));
      }
    },
    [checkRedownloadTarget, message, redownloadTask],
  );

  // 批量重新下载前检查目标文件并按需确认覆盖
  const handleRedownloadSelected = useCallback(async () => {
    const gids = [...selectedIds];
    if (gids.length === 0) {
      return;
    }
    setBulkBusy(true);
    try {
      const targets = await Promise.all(
        gids.map(async (gid) => ({
          gid,
          target: await checkRedownloadTarget(gid).catch(() => null),
        })),
      );
      const existingPaths = collectExistingRedownloadPaths(targets);
      if (existingPaths.length > 0) {
        setConfirmRequest({ kind: 'batch-redownload', gids, existingPaths });
        return;
      }
      const response = await redownloadTasks(gids, false);
      const items = buildBatchReAddItems(response, resolveName, t("Re-download"));
      presentActionResult(
        t("Batch re-download result"),
        items,
        summarizeBatchReAdd(response, t("Re-download")),
      );
    } catch (err) {
      message.error((err as Error).message || t("Re-download failed"));
    } finally {
      setBulkBusy(false);
    }
  }, [
    checkRedownloadTarget,
    message,
    presentActionResult,
    redownloadTasks,
    resolveName,
    selectedIds,
  ]);

  // 批量重试或重新做种
  const handleBatchReAdd = useCallback(
    async (mode: 'retry' | 'reseed') => {
      const gids = [...selectedIds];
      if (gids.length === 0) {
        return;
      }
      const label = mode === 'retry' ? t("Retry") : t("Seed again");
      setBulkBusy(true);
      try {
        const response =
          mode === 'retry' ? await retryTasks(gids) : await reseedTasks(gids);
        const items = buildBatchReAddItems(response, resolveName, label);
        presentActionResult(
          t("Batch {0} result", { "0": label }),
          items,
          summarizeBatchReAdd(response, label),
        );
      } catch (err) {
        message.error((err as Error).message || t("{0} failed", { "0": label }));
      } finally {
        setBulkBusy(false);
      }
    },
    [
      message,
      presentActionResult,
      reseedTasks,
      resolveName,
      retryTasks,
      selectedIds,
    ],
  );

  // 批量停止做种
  const handleBatchStopSeeding = useCallback(async () => {
    const gids = [...selectedIds];
    if (gids.length === 0) {
      return;
    }
    setBulkBusy(true);
    try {
      const response = await stopSeedingTasks(gids);
      const items = buildBatchStopSeedingItems(response, resolveName);
      presentActionResult(
        t("Batch stop seeding result"),
        items,
        summarizeBatchStopSeeding(response),
      );
    } catch (err) {
      message.error((err as Error).message || t("Failed to stop seeding"));
    } finally {
      setBulkBusy(false);
    }
  }, [
    message,
    presentActionResult,
    resolveName,
    selectedIds,
    stopSeedingTasks,
  ]);

  // 批量操作菜单项
  const batchActionItems: MenuProps['items'] = useMemo(
    () => [
      { key: 'retry', label: t("Retry") },
      { key: 'retry-with-params', label: t("Retry with parameters") },
      { key: 'redownload', label: t("Re-download") },
      { key: 'reseed', label: t("Seed again") },
      { key: 'stop-seeding', label: t("Stop seeding") },
      { type: 'divider' },
      { key: 'move-top', label: t("Move to start") },
      { key: 'move-up', label: t("Move up one") },
      { key: 'move-down', label: t("Move down one") },
      { key: 'move-bottom', label: t("Move to end") },
    ],
    [],
  );

  // 批量操作菜单点击
  const handleBatchAction = useCallback(
    (key: string) => {
      switch (key) {
        case 'retry':
          void handleBatchReAdd('retry');
          break;
        case 'retry-with-params': {
          const matches = filterRetryParamTasks(selected);
          if (matches.length === 0) {
            message.warning(
              t("No selected tasks support retrying with parameters"),
            );
            break;
          }
          setRetryParamsTasks(matches);
          break;
        }
        case 'redownload':
          void handleRedownloadSelected();
          break;
        case 'reseed':
          void handleBatchReAdd('reseed');
          break;
        case 'stop-seeding':
          void handleBatchStopSeeding();
          break;
        case 'move-top':
          void handleMoveRequest([...selectedIds], 'top');
          break;
        case 'move-up':
          void handleMoveRequest([...selectedIds], 'up');
          break;
        case 'move-down':
          void handleMoveRequest([...selectedIds], 'down');
          break;
        case 'move-bottom':
          void handleMoveRequest([...selectedIds], 'bottom');
          break;
        default:
          break;
      }
    },
    [
      handleBatchReAdd,
      handleBatchStopSeeding,
      handleMoveRequest,
      handleRedownloadSelected,
      message,
      selected,
      selectedIds,
    ],
  );


  // 空态与错误态
  const emptyState = useMemo(() => {
    if (error) {
      return (
        <DownloaderEmpty
          title={offline ? t("Download engine not connected") : t("Failed to load task")}
          description={error}
        >
          <DownloaderButton size="xs" variant="outline" onClick={retry}>
            {t("Retry")}
          </DownloaderButton>
        </DownloaderEmpty>
      );
    }
    if (search.trim().length > 0) {
      return (
        <DownloaderEmpty
          title={t("No matching tasks")}
          description={t("No tasks found containing \"{0}\"", { "0": search.trim() })}
        >
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={() => setSearch('')}
          >
            {t("Clear search")}
          </DownloaderButton>
        </DownloaderEmpty>
      );
    }
    if (preferences.typeFilters.length > 0 && tasks.length > 0) {
      return (
        <DownloaderEmpty
          title={t("No tasks of this type")}
          description={t("Switch task type to view other downloads")}
        >
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={() => setTypeFilters([])}
          >
            {t("View all types")}
          </DownloaderButton>
        </DownloaderEmpty>
      );
    }
    if (preferences.statusFilters.length > 0 && tasks.length > 0) {
      return (
        <DownloaderEmpty
          title={t("No tasks match the current filter")}
          description={t("Change filters to view other downloads")}
        />
      );
    }
    return (
      <DownloaderEmpty
        title={t("No downloads")}
        description={t("Click \"New task\" in the sidebar or drop a link to start downloading")}
      />
    );
  }, [
    error,
    offline,
    preferences.statusFilters.length,
    preferences.typeFilters.length,
    retry,
    search,
    setTypeFilters,
    tasks.length,
  ]);

  // 命中深链任务后选中并聚焦，触发虚拟列表滚动与焦点描边
  const handleDeepLinkFocus = useCallback(
    (taskId: string) => {
      setSelectedIds([taskId]);
      setFocusedId(taskId);
      setInspectorVisible(true);
    },
    [setFocusedId, setInspectorVisible, setSelectedIds],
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

  const selectedTask = selected[0] ?? null;
  const inspectorEnabled = Boolean(selectedTask);

  // 行操作
  const handleAction = useCallback(
    async (action: DownloadRowAction, task: DownloadTaskView) => {
      try {
        switch (action) {
          case 'pause':
            await pauseTask(task.id);
            break;
          case 'resume':
            await resumeTask(task.id);
            break;
          case 'retry':
            await retryTask(task.id);
            break;
          case 'retry-with-params':
            setRetryParamsTasks([task]);
            break;
          case 'redownload':
            await handleRedownloadRequest(task);
            break;
          case 'open-file': {
            const result = await openTaskFile(task.id);
            if (!result || !result.opened) {
              message.error(result?.error || t("Failed to open file"));
            }
            break;
          }
          case 'copy-magnet': {
            const result = await fetchTaskMagnet(task.id);
            const copyResult = resolveMagnetCopy(result);
            if (copyResult.text) {
              copyText(copyResult.text);
              message.success(t("Magnet link copied"));
            } else {
              message.error(copyResult.error);
            }
            break;
          }
          case 'reseed':
            await reseedTask(task.id);
            message.success(t("Seeding restarted"));
            break;
          case 'stop-seeding':
            await stopSeedingTask(task.id);
            message.success(t("Stopped seeding"));
            break;
          case 'bt-move':
            setBtStorageRequest({ task, mode: 'move' });
            break;
          case 'bt-locate':
            setBtStorageRequest({ task, mode: 'locate' });
            break;
          case 'bt-recheck':
            setBtStorageRequest({ task, mode: 'recheck' });
            break;
          case 'remove':
            setConfirmRequest({ kind: 'remove', task });
            break;
          case 'open-folder': {
            const target = task.filePath || task.dir;
            if (!target) {
              message.error(t("Failed to open folder"));
              break;
            }
            const result = await openTaskFolder({
              data: {
                path: target,
                select: Boolean(task.filePath),
              },
            });
            if (!result.data?.opened) {
              message.error(result.data?.error || t("Failed to open folder"));
            }
            break;
          }
          case 'copy-path':
            copyText(task.dir);
            break;
          case 'copy-error': {
            const report = buildTaskErrorReport(task);
            if (!report) {
              message.warning(t("No error information"));
              break;
            }
            copyText(report);
            message.success(t("Error report copied"));
            break;
          }
          case 'move-top':
            await handleMoveRequest([task.id], 'top');
            break;
          case 'move-up':
            await handleMoveRequest([task.id], 'up');
            break;
          case 'move-down':
            await handleMoveRequest([task.id], 'down');
            break;
          case 'move-bottom':
            await handleMoveRequest([task.id], 'bottom');
            break;
          case 'copy-link': {
            const [filesResult, magnetResult] = await Promise.allSettled([
              fetchFiles({ data: { gid: task.id } }),
              task.isBitTorrent
                ? fetchTaskMagnet(task.id)
                : Promise.resolve(null),
            ]);
            const fileUris =
              filesResult.status === 'fulfilled'
                ? (filesResult.value.data ?? []).flatMap((file) =>
                    (file.uris ?? []).map((item) => item.uri),
                  )
                : [];
            const magnet =
              magnetResult.status === 'fulfilled'
                ? magnetResult.value?.magnet ?? ''
                : '';
            const links = mergeTaskLinks({
              taskUris: task.uris,
              fileUris,
              magnet,
            });
            if (links.length === 0) {
              message.warning(t("No available links to copy"));
              break;
            }
            copyText(links.join('\n'));
            message.success(t("Link copied"));
            break;
          }
          case 'details':
            setInspectorVisible(true);
            break;
          default:
            break;
        }
      } catch (err) {
        message.error((err as Error).message || t("Operation failed"));
      }
    },
    [
      fetchFiles,
      fetchTaskMagnet,
      handleMoveRequest,
      handleRedownloadRequest,
      message,
      openTaskFile,
      openTaskFolder,
      pauseTask,
      reseedTask,
      retryTask,
      resumeTask,
      setInspectorVisible,
      stopSeedingTask,
    ],
  );

  // 列表键盘操作
  const handleKeyboardSelect = useCallback(
    (taskId: string) => {
      setSelectedIds([taskId]);
    },
    [setSelectedIds],
  );
  const handleKeyboardToggleInspector = useCallback(() => {
    setInspectorVisible(!preferences.inspectorVisible);
  }, [preferences.inspectorVisible, setInspectorVisible]);
  const handleKeyboardOpenSettings = useCallback(() => {
    navigate('settings');
  }, [navigate]);
  const handleKeyboardRemove = useCallback((task: DownloadTaskView) => {
    setConfirmRequest({ kind: 'remove', task });
  }, []);
  const handleKeyboardRemoveFiles = useCallback((task: DownloadTaskView) => {
    setConfirmRequest({ kind: 'remove-files', task });
  }, []);
  const handleKeyboardCopyLink = useCallback(
    (task: DownloadTaskView) => {
      void handleAction('copy-link', task);
    },
    [handleAction],
  );

  useDownloadsKeyboard({
    tasks: sorted,
    focusedId,
    onSelectAll: selectAll,
    onSelect: handleKeyboardSelect,
    onFocus: setFocusedId,
    onToggleInspector: handleKeyboardToggleInspector,
    onOpenAddTask: openAddTask,
    onOpenSettings: handleKeyboardOpenSettings,
    onRequestRemove: handleKeyboardRemove,
    onRequestRemoveFiles: handleKeyboardRemoveFiles,
    onCopyLink: handleKeyboardCopyLink,
  });

  // 行点击
  const handleRowClick = useCallback(
    (task: DownloadTaskView, event: React.MouseEvent) => {
      handleRowSelect(task, event);
      setInspectorVisible(true);
    },
    [handleRowSelect, setInspectorVisible],
  );

  // 批量删除
  const handleBatchDelete = useCallback(() => {
    if (selectedIds.length === 0) {
      return;
    }
    setConfirmRequest({ kind: 'batch-remove', gids: [...selectedIds] });
  }, [selectedIds]);

  // 批量删除任务与文件
  const handleBatchDeleteFiles = useCallback(() => {
    if (selectedIds.length === 0) {
      return;
    }
    setConfirmRequest({ kind: 'batch-remove-files', gids: [...selectedIds] });
  }, [selectedIds]);

  // 全部暂停/继续/清理
  const handlePauseAll = useCallback(async () => {
    setBulkBusy(true);
    try {
      await pauseAll();
    } catch (err) {
      message.error((err as Error).message || t("Pause failed"));
    } finally {
      setBulkBusy(false);
    }
  }, [message, pauseAll]);
  const handleResumeAll = useCallback(async () => {
    setBulkBusy(true);
    try {
      await resumeAll();
    } catch (err) {
      message.error((err as Error).message || t("Resume failed"));
    } finally {
      setBulkBusy(false);
    }
  }, [message, resumeAll]);
  const handlePurge = useCallback(() => {
    setConfirmRequest({ kind: 'purge' });
  }, []);

  // 批量暂停所选任务
  const handlePauseSelected = useCallback(async () => {
    if (selectedIds.length === 0) {
      return;
    }
    setBulkBusy(true);
    try {
      await pauseTasks(selectedIds);
    } catch (err) {
      message.error((err as Error).message || t("Pause failed"));
    } finally {
      setBulkBusy(false);
    }
  }, [message, pauseTasks, selectedIds]);

  // 批量恢复所选任务
  const handleResumeSelected = useCallback(async () => {
    if (selectedIds.length === 0) {
      return;
    }
    setBulkBusy(true);
    try {
      await resumeTasks(selectedIds);
    } catch (err) {
      message.error((err as Error).message || t("Resume failed"));
    } finally {
      setBulkBusy(false);
    }
  }, [message, resumeTasks, selectedIds]);

  // 确认对话框标题
  const confirmTitle = useMemo(() => {
    if (!confirmRequest) {
      return '';
    }
    switch (confirmRequest.kind) {
      case 'redownload':
        return t("Re-download");
      case 'batch-redownload':
        return t("Batch re-download");
      case 'purge':
        return t("Clear finished task records");
      default:
        return '';
    }
  }, [confirmRequest]);

  // 确认对话框说明
  const confirmContent = useMemo(() => {
    if (!confirmRequest) {
      return '';
    }
    if (confirmRequest.kind === 'redownload') {
      const path = confirmRequest.existingPaths[0];
      return t("The target file already exists{0}. Overwrite and re-download \"{1}\"? Existing files will be replaced.", { "0": path ? `：${path}` : '', "1": confirmRequest.task.name });
    }
    if (confirmRequest.kind === 'batch-redownload') {
      const count = confirmRequest.existingPaths.length;
      return t("{0} target files in the selected tasks already exist. Overwrite and re-download {1} tasks? Existing files will be replaced.", { "0": count, "1": confirmRequest.gids.length });
    }
    if (confirmRequest.kind === 'purge') {
      return t("{0} completed, failed, and removed task records will be cleared. Downloaded files will be kept. Current filters do not limit this action. This cannot be undone.", {
        "0": purgeableCount,
      });
    }
    return '';
  }, [confirmRequest, purgeableCount]);

  // 确认操作
  const handleConfirm = useCallback(async () => {
    if (!confirmRequest) {
      return;
    }
    setConfirmLoading(true);
    try {
      if (confirmRequest.kind === 'redownload') {
        await redownloadTask(confirmRequest.task.id, true);
        message.success(t("Re-download started"));
      } else if (confirmRequest.kind === 'batch-redownload') {
        const response = await redownloadTasks(
          confirmRequest.gids,
          true,
        );
        const items = buildBatchReAddItems(response, resolveName, t("Re-download"));
        presentActionResult(
          t("Batch re-download result"),
          items,
          summarizeBatchReAdd(response, t("Re-download")),
        );
      } else if (confirmRequest.kind === 'purge') {
        await purge({ data: null });
        message.success(t("Cleared completed records"));
      }
      setConfirmRequest(null);
    } catch (err) {
      message.error((err as Error).message || t("Operation failed"));
    } finally {
      setConfirmLoading(false);
    }
  }, [
    confirmRequest,
    message,
    presentActionResult,
    purge,
    redownloadTask,
    redownloadTasks,
    resolveName,
  ]);

  // 移除任务对话框状态
  const removeRequest = useMemo(() => {
    if (!confirmRequest) {
      return null;
    }
    if (
      confirmRequest.kind === 'remove' ||
      confirmRequest.kind === 'remove-files'
    ) {
      return {
        tasks: [confirmRequest.task],
        defaultDeleteFiles: confirmRequest.kind === 'remove-files',
        batch: false,
      };
    }
    if (
      confirmRequest.kind === 'batch-remove' ||
      confirmRequest.kind === 'batch-remove-files'
    ) {
      const idSet = new Set(confirmRequest.gids);
      return {
        tasks: tasks.filter((task) => idSet.has(task.id)),
        defaultDeleteFiles: confirmRequest.kind === 'batch-remove-files',
        batch: true,
      };
    }
    return null;
  }, [confirmRequest, tasks]);

  // 确认移除任务并按需删除文件
  const handleRemoveConfirm = useCallback(
    async (deleteFiles: boolean) => {
      if (!removeRequest || removeRequest.tasks.length === 0) {
        setConfirmRequest(null);
        return;
      }
      const gids = removeRequest.tasks.map((task) => task.id);
      setConfirmLoading(true);
      try {
        if (deleteFiles) {
          await deleteTasks(gids, true);
          message.success(t("Task and files deleted"));
        } else if (gids.length === 1) {
          await removeTask(gids[0], removeRequest.tasks[0].status);
          message.success(t("Task removed"));
        } else {
          await deleteTasks(gids, false);
          message.success(t("Task removed"));
        }
        if (removeRequest.batch) {
          clearSelection();
        }
        setConfirmRequest(null);
      } catch (err) {
        message.error((err as Error).message || t("Operation failed"));
      } finally {
        setConfirmLoading(false);
      }
    },
    [
      clearSelection,
      deleteTasks,
      message,
      removeRequest,
      removeTask,
    ],
  );

  // 关闭 BT 存储对话框
  const handleBtStorageClose = useCallback(() => {
    setBtStorageRequest(null);
  }, []);

  // BT 存储操作成功后刷新任务列表
  const handleBtStorageSuccess = useCallback(() => {
    retry();
  }, [retry]);

  return (
    <PageRoot>
      <PanelShell
        title={
          <DownloadsTitle
            statusFilters={preferences.statusFilters}
            counts={counts}
            visibleCount={sorted.length}
            onToggleStatus={toggleStatusFilter}
            onClearStatus={() => setStatusFilters([])}
          />
        }
        actions={
          <DownloadsToolbar
            search={search}
            onChangeSearch={setSearch}
            typeFilters={preferences.typeFilters}
            typeCounts={typeCounts}
            onToggleType={toggleTypeFilter}
            onClearTypes={() => setTypeFilters([])}
            onPauseAll={handlePauseAll}
            onResumeAll={handleResumeAll}
            onPurge={handlePurge}
            columns={preferences.columns}
            onToggleColumn={toggleColumn}
            onResetColumns={resetColumns}
            sortColumn={preferences.sortColumn}
            onSort={(column) => setSort(column)}
            onResetSort={resetSort}
            inspectorEnabled={inspectorEnabled}
            inspectorVisible={inspectorVisible}
            busy={bulkBusy}
            onToggleInspector={() => setInspectorVisible(!inspectorVisible)}
          />
        }
        footer={
          <>
            <FooterStats>
              <span>↓ {formatSpeed(stats.downloadSpeed)}</span>
              <span>↑ {formatSpeed(stats.uploadSpeed)}</span>
              <span>{t("Active")} {stats.activeCount}</span>
              <span>{t("Selected")} {selectedIds.length}</span>
            </FooterStats>
            {selectedIds.length > 1 ? (
              <SelectionActions>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  loading={bulkBusy}
                  onClick={handlePauseSelected}
                >
                  {t("Pause")}
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  loading={bulkBusy}
                  onClick={handleResumeSelected}
                >
                  {t("Resume")}
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  onClick={handleBatchDelete}
                >
                  {t("Remove")}
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  onClick={handleBatchDeleteFiles}
                >
                  {t("Delete files")}
                </DownloaderButton>
                <DownloaderDropdown
                  trigger={
                    <DownloaderButton
                      size="xs"
                      variant="outline"
                      loading={bulkBusy}
                      disabled={bulkBusy}
                    >
                      {t("Batch operations")}
                    </DownloaderButton>
                  }
                  items={batchActionItems}
                  onSelect={handleBatchAction}
                  disabled={bulkBusy}
                />
              </SelectionActions>
            ) : (
              <span>
                {t("Total")} {sorted.length} {t("tasks ·")} {formatBytes(
                  sorted.reduce((sum, task) => sum + task.totalBytes, 0),
                )}
              </span>
            )}
          </>
        }
        contentPadding="0 24px 12px"
      >
        <StatusBar />
        <RetryQueuePanel
          entries={retryQueue.entries}
          paused={retryQueue.paused}
          retryingIds={retryQueue.retryingIds}
          pendingCount={retryQueue.pendingCount}
          exhaustedCount={retryQueue.exhaustedCount}
          maxAttempts={DEFAULT_RETRY_MAX_ATTEMPTS}
          onPause={retryQueue.pause}
          onResume={retryQueue.resume}
          onClear={retryQueue.clear}
        />
        <MediaTaskPanel
          tasks={mediaTasks.tasks}
          pendingIds={mediaTasks.pendingIds}
          error={mediaTasks.error}
          onRefresh={() => void mediaTasks.refresh()}
          onCancel={(id) => void mediaTasks.cancelTask(id)}
          onPause={(id) => void mediaTasks.pauseTask(id)}
          onResume={(id) => void mediaTasks.resumeTask(id)}
          onRetry={(id) => void mediaTasks.retryTask(id)}
          clearing={mediaTasks.clearing}
          onClear={() => void mediaTasks.clearFinished()}
          onCreateTask={openAddTask}
        />
        <TableArea ref={ref}>
          {error && tasks.length > 0 ? (
            <StateBanner $tone="error">
              <span>{error}</span>
              <DownloaderButton size="xs" variant="outline" onClick={retry}>
                {t("Retry")}
              </DownloaderButton>
            </StateBanner>
          ) : null}
          <DownloadTable
            tasks={sorted}
            columns={visibleColumns}
            allColumns={preferences.columns}
            sortColumn={preferences.sortColumn}
            sortDirection={preferences.sortDirection}
            onSort={(column) => setSort(column)}
            onResizeColumn={setColumnWidth}
            onToggleColumn={toggleColumn}
            onMoveColumn={moveColumn}
            selectedIds={selectedIds}
            focusedId={focusedId}
            allSelected={allSelected}
            partiallySelected={partiallySelected}
            onSelectAll={() =>
              allSelected ? clearSelection() : selectAll()
            }
            onRowClick={handleRowClick}
            onToggleRow={toggleTask}
            onAction={handleAction}
            pluginOperations={pluginOperations.plugins}
            onPluginOperation={pluginOperations.handleOperation}
            pendingIds={pendingIds}
            height={Math.max(120, (height ?? 360) - 4)}
            loading={isLoading}
            empty={emptyState}
          />
        </TableArea>
        <Inspector
          task={selectedTask}
          selectedTasks={selected}
          visible={inspectorVisible && inspectorEnabled}
          onClose={() => setInspectorVisible(false)}
          onAction={handleAction}
        />
      </PanelShell>
      <ConfirmDialog
        open={Boolean(confirmRequest) && !removeRequest}
        title={confirmTitle}
        content={confirmContent}
        danger={confirmRequest?.kind === 'purge'}
        loading={confirmLoading}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!confirmLoading) {
            setConfirmRequest(null);
          }
        }}
      />
      {removeRequest ? (
        <RemoveTasksDialog
          open
          tasks={removeRequest.tasks}
          defaultDeleteFiles={removeRequest.defaultDeleteFiles}
          loading={confirmLoading}
          onConfirm={(deleteFiles) => void handleRemoveConfirm(deleteFiles)}
          onCancel={() => {
            if (!confirmLoading) {
              setConfirmRequest(null);
            }
          }}
        />
      ) : null}
      {retryParamsTasks ? (
        <RetryWithParamsDialog
          open
          tasks={retryParamsTasks}
          loadPrefill={fetchTaskPrefill}
          retry={retryTaskWithParams}
          onRetried={retry}
          onClose={() => setRetryParamsTasks(null)}
        />
      ) : null}
      {btStorageRequest ? (
        <BtStorageDialog
          key={`${btStorageRequest.task.id}-${btStorageRequest.mode}`}
          open
          task={btStorageRequest.task}
          mode={btStorageRequest.mode}
          onClose={handleBtStorageClose}
          onSuccess={handleBtStorageSuccess}
        />
      ) : null}
      <TaskBatchResultDialog
        open={Boolean(batchResult)}
        title={batchResult?.title ?? ''}
        items={batchResult?.items ?? []}
        onClose={() => setBatchResult(null)}
      />
      <MagnetFileSelectionDialog
        session={magnetSelection.session}
        onClose={magnetSelection.dismiss}
        onConfirmed={magnetSelection.dismiss}
      />
      <PluginOperationDialog
        open={Boolean(pluginOperations.request)}
        request={pluginOperations.request}
        submitting={pluginOperations.submitting}
        onCancel={pluginOperations.cancel}
        onSubmit={(params) => void pluginOperations.submit(params)}
      />
    </PageRoot>
  );
};
