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

  // 列表键盘选中
  const handleSelect = useCallback(
    (taskId: string) => {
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
      dialogs.openRemove(task, false);
    },
    [dialogs],
  );

  // 键盘移除任务与文件
  const handleRemoveFiles = useCallback(
    (task: DownloadTaskView) => {
      dialogs.openRemove(task, true);
    },
    [dialogs],
  );

  // 键盘复制链接
  const handleCopyLink = useCallback(
    (task: DownloadTaskView) => {
      void row.handleAction('copy-link', task);
    },
    [row],
  );

  // 键盘暂停任务
  const handlePause = useCallback(
    (task: DownloadTaskView) => {
      void row.handleAction('pause', task);
    },
    [row],
  );

  // 键盘恢复任务
  const handleResume = useCallback(
    (task: DownloadTaskView) => {
      void row.handleAction('resume', task);
    },
    [row],
  );

  // 键盘重试任务
  const handleRetry = useCallback(
    (task: DownloadTaskView) => {
      void row.handleAction('retry', task);
    },
    [row],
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
      void row.handleAction('open-folder', task);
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
