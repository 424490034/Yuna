import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderButton } from '../../components/ui/Button';
import { DownloaderEmpty } from '../../components/ui/Feedback';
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
import type { DownloadRowAction } from './components/DownloadRow';
import type { DownloadTaskView } from './types';
import { useGetTaskFiles } from '../../../../apis/aria2/query';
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
  | { kind: 'batch-remove'; gids: string[] }
  | { kind: 'batch-remove-files'; gids: string[] };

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
  const { filter, setFilter, focusTaskId, setFocusTaskId } =
    useDownloadCenterNav();
  const { tasks, isLoading } = useDownloadTasks();
  const stats = useDownloadStats();
  const [search, setSearch] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [inspectorVisible, setInspectorVisible] = useState(false);
  // 待确认的操作
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null,
  );
  // 确认操作处理中
  const [confirmLoading, setConfirmLoading] = useState(false);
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
  } = useDownloadsSelection(tasks);
  const {
    pendingIds,
    pauseTask,
    resumeTask,
    restartTask,
    removeTask,
    pauseTasks,
    resumeTasks,
    deleteTasks,
  } = useTaskActions();
  const [, fetchFiles] = useGetTaskFiles({ gid: '' });
  const [, openExplorer] = useProjectOpenExplorer();
  const [, pauseAll] = usePauseAllTask();
  const [, resumeAll] = useResumeAllTask();
  const [, purge] = usePurgeTaskResult(true);
  const message = useMessage();
  const { height, ref } = useResizeDetector();

  // 过滤与排序
  const { sorted, counts } = useMemo(
    () =>
      filterAndSortTasks({
        tasks,
        filter,
        search,
        sortColumn: preferences.sortColumn,
        sortDirection: preferences.sortDirection,
      }),
    [tasks, filter, search, preferences.sortColumn, preferences.sortDirection],
  );

  // 聚焦来自通知的任务
  useEffect(() => {
    if (!focusTaskId) {
      return;
    }
    const target = tasks.find((task) => task.id === focusTaskId);
    if (!target) {
      return;
    }
    setFilter('all');
    setSelectedIds([focusTaskId]);
    setInspectorVisible(true);
    setFocusTaskId(null);
  }, [focusTaskId, setFilter, setFocusTaskId, setSelectedIds, tasks]);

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
            await restartTask(task.id);
            break;
          case 'remove':
            setConfirmRequest({ kind: 'remove', task });
            break;
          case 'open-folder':
            await openExplorer({
              data: { projectLocalPath: `${task.dir}\\`, isSelect: true },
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
    [fetchFiles, message, openExplorer, pauseTask, restartTask, resumeTask],
  );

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
      return `确定删除「${confirmRequest.task.name}」及其本地文件？此操作不可恢复。`;
    }
    if (confirmRequest.kind === 'batch-remove') {
      return `确定移除 ${confirmRequest.gids.length} 个任务？已下载文件不会被删除。`;
    }
    return `确定删除 ${confirmRequest.gids.length} 个任务及其本地文件？此操作不可恢复。`;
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
  }, [clearSelection, confirmRequest, deleteTasks, message, removeTask]);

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
                  onClick={() => pauseTasks(selectedIds)}
                >
                  暂停
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  loading={bulkBusy}
                  onClick={() => resumeTasks(selectedIds)}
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
            empty={
              <DownloaderEmpty
                title="暂无下载任务"
                description="点击侧栏“新建任务”或拖入链接开始下载"
              />
            }
          />
        </TableArea>
        <Inspector
          task={selectedTask}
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
    </PageRoot>
  );
};
