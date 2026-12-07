import { useCallback } from 'react';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import { useDownloadsKeyboard } from './useDownloadsKeyboard';
import type { DownloadsDialogsController } from './useDownloadsDialogs';
import type { DownloadsPageState } from './useDownloadsPageState';
import type { DownloadsRowActions } from './useDownloadsRowActions';
import type { DownloadTaskView } from '../types';

/** 键盘操作参数 */
export interface UseDownloadsKeyboardActionsOptions {
  /** 页面状态 */
  page: DownloadsPageState;
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
  /** 行操作 */
  row: DownloadsRowActions;
}

/**
 * 下载页键盘交互
 * 将页面状态与列表快捷键连接
 * @param options 键盘操作参数
 */
export const useDownloadsKeyboardActions = ({
  page,
  dialogs,
  row,
}: UseDownloadsKeyboardActionsOptions) => {
  const { navKey } = useDownloadCenterNav();

  // 列表键盘选中，批次父行展开为子任务
  const handleSelect = useCallback(
    (taskId: string) => {
      const entry = page.sorted.find((task) => task.id === taskId);
      if (entry?.isGroup) {
        page.setSelectedIds((entry.children ?? []).map((child) => child.id));
        return;
      }
      page.setSelectedIds([taskId]);
    },
    [page],
  );

  // 键盘切换检查器
  const handleToggleInspector = useCallback(() => {
    page.setInspectorVisible(!page.preferences.inspectorVisible);
  }, [page]);

  // 键盘打开设置
  const handleOpenSettings = useCallback(() => {
    page.navigate('settings');
  }, [page]);

  // 键盘移除任务
  const handleRemove = useCallback(
    (task: DownloadTaskView) => {
      if (task.isGroup) {
        const gids = (task.children ?? []).map((child) => child.id);
        if (gids.length > 0) dialogs.openBatchRemove(gids, false);
        return;
      }
      dialogs.openRemove(task, false);
    },
    [dialogs],
  );

  // 键盘移除任务与文件
  const handleRemoveFiles = useCallback(
    (task: DownloadTaskView) => {
      if (task.isGroup) {
        const gids = (task.children ?? []).map((child) => child.id);
        if (gids.length > 0) dialogs.openBatchRemove(gids, true);
        return;
      }
      dialogs.openRemove(task, true);
    },
    [dialogs],
  );

  // 键盘复制链接
  const handleCopyLink = useCallback(
    (task: DownloadTaskView) => {
      const target = task.isGroup ? task.children?.[0] : task;
      if (target) {
        void row.handleAction('copy-link', target);
      }
    },
    [row],
  );

  // 键盘暂停任务
  const handlePause = useCallback(
    (task: DownloadTaskView) => {
      if (task.isGroup) {
        const gids = (task.children ?? [])
          .filter(
            (child) =>
              child.status === 'active' || child.status === 'waiting',
          )
          .map((child) => child.id);
        void page.taskActions.pauseTasks(gids);
        return;
      }
      void row.handleAction('pause', task);
    },
    [page.taskActions, row],
  );

  // 键盘恢复任务
  const handleResume = useCallback(
    (task: DownloadTaskView) => {
      if (task.isGroup) {
        const gids = (task.children ?? [])
          .filter((child) => child.status === 'paused')
          .map((child) => child.id);
        void page.taskActions.resumeTasks(gids);
        return;
      }
      void row.handleAction('resume', task);
    },
    [page.taskActions, row],
  );

  // 键盘重试任务
  const handleRetry = useCallback(
    (task: DownloadTaskView) => {
      if (task.isGroup) {
        const gids = (task.children ?? [])
          .filter((child) => child.status === 'error')
          .map((child) => child.id);
        void page.taskActions.retryTasksAsNewGroup(gids);
        return;
      }
      void row.handleAction('retry', task);
    },
    [page.taskActions, row],
  );

  // 键盘重新做种
  const handleReseed = useCallback(
    (task: DownloadTaskView) => {
      void row.handleAction('reseed', task);
    },
    [row],
  );

  // 键盘停止做种
  const handleStopSeeding = useCallback(
    (task: DownloadTaskView) => {
      void row.handleAction('stop-seeding', task);
    },
    [row],
  );

  // 键盘打开任务目录
  const handleOpenFolder = useCallback(
    (task: DownloadTaskView) => {
      const target = task.isGroup
        ? (task.children ?? []).find((child) => child.filePath || child.dir)
        : task;
      if (target) {
        void row.handleAction('open-folder', target);
      }
    },
    [row],
  );

  useDownloadsKeyboard({
    tasks: page.sorted,
    focusedId: page.focusedId,
    active: navKey === 'downloads',
    onSelectAll: page.selectAll,
    onSelect: handleSelect,
    onFocus: page.setFocusedId,
    onToggleInspector: handleToggleInspector,
    onOpenAddTask: page.openAddTask,
    onOpenSettings: handleOpenSettings,
    onRequestRemove: handleRemove,
    onRequestRemoveFiles: handleRemoveFiles,
    onCopyLink: handleCopyLink,
    onPauseTask: handlePause,
    onResumeTask: handleResume,
    onRetryTask: handleRetry,
    onReseedTask: handleReseed,
    onStopSeedingTask: handleStopSeeding,
    onOpenFolderTask: handleOpenFolder,
  });
};
