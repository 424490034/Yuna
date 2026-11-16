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
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { useDownloadTasks } from './hooks/useDownloadTasks';
import { useMediaTasks } from './hooks/useMediaTasks';
import { useDownloadStats } from './hooks/useDownloadStats';
import { useDownloadViewPreferences } from './hooks/useDownloadViewPreferences';
import { useDownloadsSelection } from './hooks/useDownloadsSelection';
import { useMagnetMetadataSelection } from './hooks/useMagnetMetadataSelection';
import { useTaskActions } from './hooks/useTaskActions';
import { useDownloadsKeyboard } from './hooks/useDownloadsKeyboard';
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
import { ConfirmDialog } from './components/ConfirmDialog';
import { BtStorageDialog } from './components/BtStorageDialog';
import { MagnetFileSelectionDialog } from './components/MagnetFileSelectionDialog';
import { TaskBatchResultDialog } from './components/TaskBatchResultDialog';
import type { BtStorageMode } from './components/BtStorageDialog';
import type { DownloadRowAction } from './components/DownloadRow';
import type { DownloadTaskView } from './types';
import { useGetTaskFiles } from '../../../../apis/aria2/query';
import { useProjectOpenExplorer } from '../../../../apis/basicsOrder';
import { buildTaskPrefill } from '../../components/AddTaskDialog/prefill';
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
  | { kind: 'batch-redownload'; gids: string[]; existingPaths: string[] };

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
    openAddTaskWithPrefill,
    navigate,
  } = useDownloadCenterNav();
  const { tasks, isLoading, error, offline, retry } = useDownloadTasks();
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
  const {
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
  } = useDownloadViewPreferences();
  const inspectorVisible = preferences.inspectorVisible;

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
    redownloadTasks,
    reseedTasks,
    stopSeedingTasks,
    moveTasks,
    deleteTasks,
  } = useTaskActions();
  const [, fetchFiles] = useGetTaskFiles({ gid: '' });
  const [, openExplorer] = useProjectOpenExplorer();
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

  // 聚焦来自通知的任务
  useEffect(() => {
    if (!focusTaskId) {
      return;
    }
    const target = tasks.find((task) => task.id === focusTaskId);
    if (!target) {
      setFocusTaskId(null);
      message.warning(t("The linked task was removed"));
      return;
    }
    setFilter('all');
    clearFilters();
    setSelectedIds([focusTaskId]);
    setInspectorVisible(true);
    setFocusTaskId(null);
  }, [
    clearFilters,
    focusTaskId,
    message,
    setFilter,
    setFocusTaskId,
    setInspectorVisible,
    setSelectedIds,
    tasks,
  ]);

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
          case 'retry-with-params': {
            const prefill = await fetchTaskPrefill(task.id);
            if (!prefill) {
              throw new Error(t("Failed to get retry parameters"));
            }
            openAddTaskWithPrefill(buildTaskPrefill(prefill));
            break;
          }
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
          case 'open-folder':
            await openExplorer({
              data: { projectLocalPath: `${task.dir}\\`, isSelect: true },
            });
            break;
          case 'copy-path':
            copyText(task.dir);
            break;
          case 'copy-error':
            copyText(task.errorMessage || t("No error information"));
            break;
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
          case 'remove-files':
            setConfirmRequest({ kind: 'remove-files', task });
            break;
          case 'copy-link': {
            const result = await fetchFiles({ data: { gid: task.id } });
            const files = result.data ?? [];
            const uris = files.flatMap((file) =>
              (file.uris ?? []).map((item) => item.uri),
            );
            copyText([...new Set(uris)].join('\n'));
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
      fetchTaskPrefill,
      handleMoveRequest,
      handleRedownloadRequest,
      message,
      openAddTaskWithPrefill,
      openExplorer,
      openTaskFile,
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
  const handlePurge = useCallback(async () => {
    setBulkBusy(true);
    try {
      await purge({ data: null });
      message.success(t("Cleared completed records"));
    } catch (err) {
      message.error((err as Error).message || t("Cleanup failed"));
    } finally {
      setBulkBusy(false);
    }
  }, [message, purge]);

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
      case 'remove':
        return t("Remove task");
      case 'remove-files':
        return t("Remove and delete files");
      case 'redownload':
        return t("Re-download");
      case 'batch-remove':
        return t("Remove selected tasks");
      case 'batch-remove-files':
        return t("Remove selected tasks and delete files");
      case 'batch-redownload':
        return t("Batch re-download");
      default:
        return '';
    }
  }, [confirmRequest]);

  // 确认对话框说明
  const confirmContent = useMemo(() => {
    if (!confirmRequest) {
      return '';
    }
    if (confirmRequest.kind === 'remove') {
      return t("Remove \"{0}\"? Downloaded files will not be deleted.", { "0": confirmRequest.task.name });
    }
    if (confirmRequest.kind === 'remove-files') {
      return t("Delete \"{0}\" and its local files? Files will be moved to trash or deleted permanently according to settings.", { "0": confirmRequest.task.name });
    }
    if (confirmRequest.kind === 'redownload') {
      const path = confirmRequest.existingPaths[0];
      return t("The target file already exists{0}. Overwrite and re-download \"{1}\"? Existing files will be replaced.", { "0": path ? `：${path}` : '', "1": confirmRequest.task.name });
    }
    if (confirmRequest.kind === 'batch-redownload') {
      const count = confirmRequest.existingPaths.length;
      return t("{0} target files in the selected tasks already exist. Overwrite and re-download {1} tasks? Existing files will be replaced.", { "0": count, "1": confirmRequest.gids.length });
    }
    if (confirmRequest.kind === 'batch-remove') {
      return t("Remove {0} tasks? Downloaded files will not be deleted.", { "0": confirmRequest.gids.length });
    }
    return t("Delete {0} tasks and their local files? Files will be moved to trash or deleted permanently according to settings.", { "0": confirmRequest.gids.length });
  }, [confirmRequest]);

  // 确认操作
  const handleConfirm = useCallback(async () => {
    if (!confirmRequest) {
      return;
    }
    setConfirmLoading(true);
    try {
      if (confirmRequest.kind === 'remove') {
        await removeTask(confirmRequest.task.id, confirmRequest.task.status);
        message.success(t("Task removed"));
      } else if (confirmRequest.kind === 'remove-files') {
        await deleteTasks([confirmRequest.task.id], true);
        message.success(t("Task and files deleted"));
      } else if (confirmRequest.kind === 'redownload') {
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
      } else if (confirmRequest.kind === 'batch-remove') {
        await deleteTasks(confirmRequest.gids, false);
        clearSelection();
        message.success(t("Task removed"));
      } else {
        await deleteTasks(confirmRequest.gids, true);
        clearSelection();
        message.success(t("Task and files deleted"));
      }
      setConfirmRequest(null);
    } catch (err) {
      message.error((err as Error).message || t("Operation failed"));
    } finally {
      setConfirmLoading(false);
    }
  }, [
    clearSelection,
    confirmRequest,
    deleteTasks,
    message,
    presentActionResult,
    redownloadTask,
    redownloadTasks,
    removeTask,
    resolveName,
  ]);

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
        open={Boolean(confirmRequest)}
        title={confirmTitle}
        content={confirmContent}
        danger={
          confirmRequest?.kind === 'remove-files' ||
          confirmRequest?.kind === 'batch-remove-files'
        }
        loading={confirmLoading}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!confirmLoading) {
            setConfirmRequest(null);
          }
        }}
      />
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
    </PageRoot>
  );
};
