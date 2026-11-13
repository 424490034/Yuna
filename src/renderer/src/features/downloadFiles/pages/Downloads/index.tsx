import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderButton } from '../../components/ui/Button';
import { Alert, DownloaderEmpty } from '../../components/ui/Feedback';
import { formatBytes, formatSpeed } from './utils';
import { filterAndSortTasks } from './utils/filter';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { useDownloadTasks } from './hooks/useDownloadTasks';
import { useDownloadStats } from './hooks/useDownloadStats';
import { useDownloadViewPreferences } from './hooks/useDownloadViewPreferences';
import { useDownloadsSelection } from './hooks/useDownloadsSelection';
import { useTaskActions } from './hooks/useTaskActions';
import { DownloadTable } from './components/DownloadTable';
import { DownloadsTitle, DownloadsToolbar } from './components/DownloadsToolbar';
import { Inspector } from './components/Inspector';
import { ConfirmDialog } from './components/ConfirmDialog';
import { BtStorageDialog } from './components/BtStorageDialog';
import type { BtStorageMode } from './components/BtStorageDialog';
import type { DownloadRowAction } from './components/DownloadRow';
import type { DownloadTaskView, DownloadTypeFilter } from './types';
import {
  useChangeTaskPosition,
  useGetTaskFiles,
} from '../../../../apis/aria2/query';
import { useProjectOpenExplorer } from '../../../../apis/basicsOrder';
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
  | { kind: 'redownload'; task: DownloadTaskView }
  | { kind: 'batch-remove'; gids: string[] }
  | { kind: 'batch-remove-files'; gids: string[] };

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
  const stats = useDownloadStats();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<DownloadTypeFilter>('all');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [inspectorVisible, setInspectorVisible] = useState(false);
  // 待确认的操作
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null,
  );
  // 确认操作处理中
  const [confirmLoading, setConfirmLoading] = useState(false);
  // BT 存储操作
  const [btStorageRequest, setBtStorageRequest] =
    useState<BtStorageRequest | null>(null);
  const {
    preferences,
    visibleColumns,
    toggleColumn,
    setColumnWidth,
    resetColumns,
    setSort,
  } = useDownloadViewPreferences();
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
  } = useDownloadsSelection(tasks);
  const {
    pendingIds,
    pauseTask,
    resumeTask,
    retryTask,
    removeTask,
    redownloadTask,
    reseedTask,
    stopSeedingTask,
    pauseTasks,
    resumeTasks,
    deleteTasks,
  } = useTaskActions();
  const [, fetchFiles] = useGetTaskFiles({ gid: '' });
  const [, changePosition] = useChangeTaskPosition({
    gid: '',
    pos: 0,
    how: 'POS_SET',
  });
  const [, openExplorer] = useProjectOpenExplorer();
  const [, pauseAll] = usePauseAllTask();
  const [, resumeAll] = useResumeAllTask();
  const [, purge] = usePurgeTaskResult(true);
  const message = useMessage();
  const { height, ref } = useResizeDetector();

  // 过滤与排序
  const { sorted, counts, typeCounts } = useMemo(
    () =>
      filterAndSortTasks({
        tasks,
        filter,
        typeFilter,
        search,
        sortColumn: preferences.sortColumn,
        sortDirection: preferences.sortDirection,
      }),
    [
      tasks,
      filter,
      typeFilter,
      search,
      preferences.sortColumn,
      preferences.sortDirection,
    ],
  );

  // 空态与错误态
  const emptyState = useMemo(() => {
    if (error) {
      return (
        <DownloaderEmpty
          title={offline ? '下载引擎未连接' : '读取任务失败'}
          description={error}
        >
          <DownloaderButton size="xs" variant="outline" onClick={retry}>
            重试
          </DownloaderButton>
        </DownloaderEmpty>
      );
    }
    if (search.trim().length > 0) {
      return (
        <DownloaderEmpty
          title="没有匹配的任务"
          description={`没有找到包含「${search.trim()}」的任务`}
        >
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={() => setSearch('')}
          >
            清除搜索
          </DownloaderButton>
        </DownloaderEmpty>
      );
    }
    if (typeFilter !== 'all' && tasks.length > 0) {
      return (
        <DownloaderEmpty
          title="当前类型无任务"
          description="切换任务类型查看其他下载任务"
        >
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={() => setTypeFilter('all')}
          >
            查看全部类型
          </DownloaderButton>
        </DownloaderEmpty>
      );
    }
    if (filter !== 'all' && tasks.length > 0) {
      return (
        <DownloaderEmpty
          title="当前筛选无任务"
          description="切换筛选条件查看其他下载任务"
        />
      );
    }
    return (
      <DownloaderEmpty
        title="暂无下载任务"
        description="点击侧栏“新建任务”或拖入链接开始下载"
      />
    );
  }, [error, filter, offline, retry, search, tasks.length, typeFilter]);

  // 聚焦来自通知的任务
  useEffect(() => {
    if (!focusTaskId) {
      return;
    }
    const target = tasks.find((task) => task.id === focusTaskId);
    if (!target) {
      setFocusTaskId(null);
      message.warning('关联任务已移除');
      return;
    }
    setFilter('all');
    setSelectedIds([focusTaskId]);
    setInspectorVisible(true);
    setFocusTaskId(null);
  }, [focusTaskId, message, setFilter, setFocusTaskId, setSelectedIds, tasks]);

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
          case 'redownload':
            setConfirmRequest({ kind: 'redownload', task });
            break;
          case 'reseed':
            await reseedTask(task.id);
            message.success('已重新做种');
            break;
          case 'stop-seeding':
            await stopSeedingTask(task.id);
            message.success('已停止做种');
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
            copyText(task.errorMessage || '无错误信息');
            break;
          case 'move-top':
            await changePosition({
              data: { gid: task.id, pos: 0, how: 'POS_SET' },
            });
            break;
          case 'move-up':
            await changePosition({
              data: { gid: task.id, pos: -1, how: 'POS_CUR' },
            });
            break;
          case 'move-down':
            await changePosition({
              data: { gid: task.id, pos: 1, how: 'POS_CUR' },
            });
            break;
          case 'move-bottom':
            await changePosition({
              data: { gid: task.id, pos: 0, how: 'POS_END' },
            });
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
        message.error((err as Error).message || '操作失败');
      }
    },
    [
      changePosition,
      fetchFiles,
      message,
      openExplorer,
      pauseTask,
      reseedTask,
      retryTask,
      resumeTask,
      stopSeedingTask,
    ],
  );

  // 列表键盘操作
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectAll();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'i') {
        event.preventDefault();
        setInspectorVisible((prev) => !prev);
        return;
      }
      if (modifier && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        openAddTask();
        return;
      }
      if (modifier && event.key === ',') {
        event.preventDefault();
        navigate('settings');
        return;
      }

      const currentIndex = sorted.findIndex((task) => task.id === focusedId);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (sorted.length === 0) {
          return;
        }
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          currentIndex < 0
            ? 0
            : Math.min(sorted.length - 1, Math.max(0, currentIndex + delta));
        const nextTask = sorted[nextIndex];
        setSelectedIds([nextTask.id]);
        setFocusedId(nextTask.id);
        return;
      }

      if (!focusedId) {
        return;
      }
      const focusedTask = sorted.find((task) => task.id === focusedId);
      if (!focusedTask) {
        return;
      }
      if (event.key === 'Delete') {
        event.preventDefault();
        setConfirmRequest({ kind: 'remove', task: focusedTask });
        return;
      }
      if (modifier && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        void handleAction('copy-link', focusedTask);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    focusedId,
    handleAction,
    navigate,
    openAddTask,
    selectAll,
    setFocusedId,
    setSelectedIds,
    sorted,
  ]);

  // 行点击
  const handleRowClick = useCallback(
    (task: DownloadTaskView, event: React.MouseEvent) => {
      handleRowSelect(task, event);
      setInspectorVisible(true);
    },
    [handleRowSelect],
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
      message.error((err as Error).message || '暂停失败');
    } finally {
      setBulkBusy(false);
    }
  }, [message, pauseAll]);
  const handleResumeAll = useCallback(async () => {
    setBulkBusy(true);
    try {
      await resumeAll();
    } catch (err) {
      message.error((err as Error).message || '继续失败');
    } finally {
      setBulkBusy(false);
    }
  }, [message, resumeAll]);
  const handlePurge = useCallback(async () => {
    setBulkBusy(true);
    try {
      await purge({ data: null });
      message.success('已清理完成记录');
    } catch (err) {
      message.error((err as Error).message || '清理失败');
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
      message.error((err as Error).message || '暂停失败');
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
      message.error((err as Error).message || '继续失败');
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
        return '移除任务';
      case 'remove-files':
        return '移除并删除文件';
      case 'redownload':
        return '重新下载';
      case 'batch-remove':
        return '移除所选任务';
      case 'batch-remove-files':
        return '移除所选任务并删除文件';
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
      return `确定移除「${confirmRequest.task.name}」？已下载文件不会被删除。`;
    }
    if (confirmRequest.kind === 'remove-files') {
      return `确定删除「${confirmRequest.task.name}」及其本地文件？文件将按设置移入回收站或永久删除。`;
    }
    if (confirmRequest.kind === 'redownload') {
      return `确定重新下载「${confirmRequest.task.name}」？将使用原任务链接重新开始下载。`;
    }
    if (confirmRequest.kind === 'batch-remove') {
      return `确定移除 ${confirmRequest.gids.length} 个任务？已下载文件不会被删除。`;
    }
    return `确定删除 ${confirmRequest.gids.length} 个任务及其本地文件？文件将按设置移入回收站或永久删除。`;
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
        message.success('任务已移除');
      } else if (confirmRequest.kind === 'remove-files') {
        await deleteTasks([confirmRequest.task.id], true);
        message.success('任务与文件已删除');
      } else if (confirmRequest.kind === 'redownload') {
        await redownloadTask(confirmRequest.task.id);
        message.success('已开始重新下载');
      } else if (confirmRequest.kind === 'batch-remove') {
        await deleteTasks(confirmRequest.gids, false);
        clearSelection();
        message.success('任务已移除');
      } else {
        await deleteTasks(confirmRequest.gids, true);
        clearSelection();
        message.success('任务与文件已删除');
      }
      setConfirmRequest(null);
    } catch (err) {
      message.error((err as Error).message || '操作失败');
    } finally {
      setConfirmLoading(false);
    }
  }, [
    clearSelection,
    confirmRequest,
    deleteTasks,
    message,
    redownloadTask,
    removeTask,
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
            filter={filter}
            counts={counts}
            visibleCount={sorted.length}
            onChangeFilter={setFilter}
          />
        }
        actions={
          <DownloadsToolbar
            search={search}
            onChangeSearch={setSearch}
            typeFilter={typeFilter}
            typeCounts={typeCounts}
            onChangeTypeFilter={setTypeFilter}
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
            onToggleInspector={() => setInspectorVisible((prev) => !prev)}
          />
        }
        footer={
          <>
            <FooterStats>
              <span>↓ {formatSpeed(stats.downloadSpeed)}</span>
              <span>↑ {formatSpeed(stats.uploadSpeed)}</span>
              <span>活跃 {stats.activeCount}</span>
              <span>已选 {selectedIds.length}</span>
            </FooterStats>
            {selectedIds.length > 1 ? (
              <SelectionActions>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  loading={bulkBusy}
                  onClick={handlePauseSelected}
                >
                  暂停
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  loading={bulkBusy}
                  onClick={handleResumeSelected}
                >
                  继续
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  onClick={handleBatchDelete}
                >
                  移除
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  onClick={handleBatchDeleteFiles}
                >
                  删除文件
                </DownloaderButton>
              </SelectionActions>
            ) : (
              <span>
                总计 {sorted.length} 个任务 · {formatBytes(
                  sorted.reduce((sum, task) => sum + task.totalBytes, 0),
                )}
              </span>
            )}
          </>
        }
        contentPadding="0 24px 12px"
      >
        <TableArea ref={ref}>
          {error && tasks.length > 0 ? (
            <StateBanner $tone="error">
              <span>{error}</span>
              <DownloaderButton size="xs" variant="outline" onClick={retry}>
                重试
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
    </PageRoot>
  );
};
