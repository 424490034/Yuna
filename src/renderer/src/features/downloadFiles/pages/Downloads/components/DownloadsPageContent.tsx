import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import { PanelShell } from '../../../components/Shell/PanelShell';
import { DownloaderButton } from '../../../components/ui/Button';
import { DEFAULT_RETRY_MAX_ATTEMPTS } from '../hooks/useRetryQueue';
import { useDownloadsPageState } from '../hooks/useDownloadsPageState';
import { useDownloadsDialogs } from '../hooks/useDownloadsDialogs';
import { useDownloadsBatchActions } from '../hooks/useDownloadsBatchActions';
import { useDownloadsRowActions } from '../hooks/useDownloadsRowActions';
import { useDownloadsKeyboardActions } from '../hooks/useDownloadsKeyboardActions';
import { useDownloadTaskCommands } from '../hooks/useDownloadTaskCommands';
import { useDownloadCommandUi } from '../../../commands/DownloadCommandProvider';
import { DownloadTable } from './DownloadTable';
import type { DownloadRowAction } from './DownloadRow';
import { GroupDrawer } from './GroupDrawer';
import { useDownloadGroupActions } from '../hooks/useDownloadGroupActions';
import type { DownloadTaskView } from '../types';
import { DownloadsEmptyState } from './DownloadsEmptyState';
import { DownloadsFooter } from './DownloadsFooter';
import { DownloadsOverlays } from './DownloadsOverlays';
import { DownloadsTitle } from './DownloadsTitle';
import { DownloadsToolbar } from './DownloadsToolbar';
import { Inspector } from './Inspector';
import { MediaTaskPanel } from './MediaTaskPanel';
import { RetryQueuePanel } from './RetryQueuePanel';
import { StatusBar } from './StatusBar';
import { PageRoot, StateBanner, TableArea } from './DownloadsPage.styles';

/**
 * 下载列表页内容
 * 组装页头、工具栏、列表、检查器、底部栏与对话框
 * @returns 下载列表页内容
 */
export const DownloadsPageContent: React.FC = () => {
  // 命令界面
  const commandUi = useDownloadCommandUi();
  // 页面状态
  const page = useDownloadsPageState();
  // 批次操作
  const groupActions = useDownloadGroupActions(page.taskActions);
  // 对话框编排
  const dialogs = useDownloadsDialogs({
    tasks: page.tasks,
    purgeableCount: page.purgeableCount,
    message: page.message,
    resolveName: page.resolveName,
    removeTask: page.taskActions.removeTask,
    deleteTasks: page.taskActions.deleteTasks,
    redownloadTask: page.taskActions.redownloadTask,
    redownloadTasks: page.taskActions.redownloadTasks,
    stopSeedingTasks: page.taskActions.stopSeedingTasks,
    purge: page.purge,
    clearSelection: page.clearSelection,
    refreshTasks: page.retry,
  });
  // 批次父行操作
  const handleGroupAction = useCallback(
    async (action: DownloadRowAction, group: DownloadTaskView) => {
      try {
        if (action === 'pause') {
          await groupActions.pauseGroup(group);
        } else if (action === 'resume') {
          await groupActions.resumeGroup(group);
        } else if (action === 'retry') {
          await groupActions.retryGroup(group);
        } else if (action === 'open-folder') {
          await groupActions.openGroupFolder(group);
        } else if (action === 'remove') {
          const gids = (group.children ?? []).map((task) => task.id);
          if (gids.length > 0) {
            dialogs.openBatchRemove(gids, false);
          }
        }
      } catch (error) {
        page.message.error(
          (error as Error).message || t('Operation failed'),
        );
      }
    },
    [dialogs, groupActions, page.message],
  );

  // 批量与队列操作
  const batch = useDownloadsBatchActions({ page, dialogs });
  // 行操作与键盘交互
  const row = useDownloadsRowActions({
    page,
    dialogs,
    handleMoveRequest: batch.handleMoveRequest,
  });
  // 列表键盘交互
  useDownloadsKeyboardActions({ page, dialogs, row });
  // 任务命令注册
  useDownloadTaskCommands({ page, dialogs, row });

  // 可见任务总字节数
  const totalBytes = useMemo(
    () => page.sorted.reduce((sum, task) => sum + task.totalBytes, 0),
    [page.sorted],
  );
  // 活跃批次数
  const activeBatchCount = useMemo(
    () =>
      page.groupedTasks.filter((task) =>
        ['active', 'waiting', 'paused'].includes(task.status),
      ).length,
    [page.groupedTasks],
  );

  return (
    <PageRoot>
      <PanelShell
        title={
          <DownloadsTitle
            statusFilters={page.preferences.statusFilters}
            counts={page.counts}
            visibleCount={page.sorted.length}
            onToggleStatus={page.toggleStatusFilter}
            onClearStatus={() => page.setStatusFilters([])}
          />
        }
        actions={
          <DownloadsToolbar
            search={page.search}
            onChangeSearch={page.setSearch}
            typeFilters={page.preferences.typeFilters}
            typeCounts={page.typeCounts}
            onToggleType={page.toggleTypeFilter}
            onClearTypes={() => page.setTypeFilters([])}
            onPauseAll={batch.handlePauseAll}
            onResumeAll={batch.handleResumeAll}
            onPurge={batch.handlePurge}
            columns={page.preferences.columns}
            onToggleColumn={page.toggleColumn}
            onResetColumns={page.resetColumns}
            sortColumn={page.preferences.sortColumn}
            onSort={(column) => page.setSort(column)}
            onResetSort={page.resetSort}
            inspectorEnabled={page.inspectorEnabled}
            inspectorVisible={page.inspectorVisible}
            busy={page.bulkBusy}
            onToggleInspector={() =>
              page.setInspectorVisible(!page.inspectorVisible)
            }
            onOpenCommandPalette={commandUi.openPalette}
            onOpenShortcuts={commandUi.openShortcuts}
          />
        }
        footer={
          <DownloadsFooter
            downloadSpeed={page.stats.downloadSpeed}
            uploadSpeed={page.stats.uploadSpeed}
            activeCount={activeBatchCount}
            statsLoading={page.stats.loading}
            statsError={page.stats.error}
            statsEmpty={page.stats.empty}
            selectedCount={page.selectedIds.length}
            visibleCount={page.sorted.length}
            totalBytes={totalBytes}
            bulkBusy={page.bulkBusy}
            batchActionItems={batch.batchActionItems}
            onBatchAction={batch.handleBatchAction}
            onPauseSelected={batch.handlePauseSelected}
            onResumeSelected={batch.handleResumeSelected}
            onRemoveSelected={batch.handleBatchDelete}
            onDeleteFilesSelected={batch.handleBatchDeleteFiles}
          />
        }
        contentPadding="0 24px 12px"
      >
        <StatusBar />
        <RetryQueuePanel
          entries={page.retryQueue.entries}
          paused={page.retryQueue.paused}
          retryingIds={page.retryQueue.retryingIds}
          pendingCount={page.retryQueue.pendingCount}
          exhaustedCount={page.retryQueue.exhaustedCount}
          maxAttempts={DEFAULT_RETRY_MAX_ATTEMPTS}
          onPause={page.retryQueue.pause}
          onResume={page.retryQueue.resume}
          onClear={page.retryQueue.clear}
        />
        <MediaTaskPanel
          tasks={page.mediaTasks.tasks}
          pendingIds={page.mediaTasks.pendingIds}
          error={page.mediaTasks.error}
          onRefresh={() => void page.mediaTasks.refresh()}
          onCancel={(id) => page.mediaTasks.cancelTask(id)}
          onPause={(id) => void page.mediaTasks.pauseTask(id)}
          onResume={(id) => void page.mediaTasks.resumeTask(id)}
          onRetry={(id) => void page.mediaTasks.retryTask(id)}
          clearing={page.mediaTasks.clearing}
          onClear={() => page.mediaTasks.clearFinished()}
          onCreateTask={page.openAddTask}
        />
        <TableArea ref={page.tableRef}>
          {page.error && page.tasks.length > 0 ? (
            <StateBanner $tone="error">
              <span>{page.error}</span>
              <DownloaderButton
                size="xs"
                variant="outline"
                onClick={page.retry}
              >
                {t("Retry")}
              </DownloaderButton>
            </StateBanner>
          ) : null}
          <DownloadTable
            tasks={page.sorted}
            columns={page.visibleColumns}
            allColumns={page.preferences.columns}
            sortColumn={page.preferences.sortColumn}
            sortDirection={page.preferences.sortDirection}
            onSort={(column) => page.setSort(column)}
            onResizeColumn={page.setColumnWidth}
            onToggleColumn={page.toggleColumn}
            onMoveColumn={page.moveColumn}
            selectedIds={page.selectedIds}
            focusedId={page.focusedId}
            allSelected={page.allSelected}
            partiallySelected={page.partiallySelected}
            onSelectAll={() =>
              page.allSelected ? page.clearSelection() : page.selectAll()
            }
            onRowClick={row.handleRowClick}
            onToggleRow={page.toggleTask}
            onAction={row.handleAction}
            onOpenGroup={page.handleOpenGroup}
            onToggleGroup={page.toggleGroup}
            onGroupAction={handleGroupAction}
            onMarqueeSelect={(ids) =>
              page.setSelectedIds(page.expandSelectionIds(ids))
            }
            pluginOperations={page.pluginOperations.plugins}
            onPluginOperation={page.pluginOperations.handleOperation}
            pendingIds={page.taskActions.pendingIds}
            height={Math.max(120, (page.height ?? 360) - 4)}
            loading={page.isLoading}
            empty={
              <DownloadsEmptyState
                error={page.error}
                offline={page.offline}
                search={page.search}
                hasTasks={page.tasks.length > 0}
                hasTypeFilters={page.preferences.typeFilters.length > 0}
                hasStatusFilters={page.preferences.statusFilters.length > 0}
                onRetry={page.retry}
                onClearSearch={() => page.setSearch('')}
                onClearTypeFilters={() => page.setTypeFilters([])}
              />
            }
          />
        </TableArea>
        <GroupDrawer
          open={Boolean(page.selectedGroup)}
          group={page.selectedGroup}
          selectedIds={page.selectedIds}
          focusedId={page.focusedId}
          pendingIds={page.taskActions.pendingIds}
          onClose={page.handleCloseGroup}
          onToggleChild={page.toggleTask}
          onChildClick={(task, event) => page.handleRowSelect(task, event)}
          onAction={row.handleAction}
          onGroupAction={handleGroupAction}
        />
        <Inspector
          task={page.selectedTask}
          selectedTasks={page.selected}
          visible={page.inspectorVisible && page.inspectorEnabled}
          onClose={() => page.setInspectorVisible(false)}
          onAction={row.handleAction}
        />
      </PanelShell>
      <DownloadsOverlays
        dialogs={dialogs}
        pluginOperations={page.pluginOperations}
        magnetSelection={page.magnetSelection}
        loadPrefill={page.taskActions.fetchTaskPrefill}
        retryTaskWithParams={page.taskActions.retryTaskWithParams}
        onRetried={page.retry}
      />
    </PageRoot>
  );
};
