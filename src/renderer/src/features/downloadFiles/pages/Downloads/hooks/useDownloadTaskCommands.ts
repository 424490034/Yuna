import { useEffect } from 'react';
import { useDownloadCommandUi } from '../../../commands/DownloadCommandProvider';
import { registerCommandHandler } from '../../../commands/registry';
import type { DownloadsDialogsController } from './useDownloadsDialogs';
import type { DownloadsPageState } from './useDownloadsPageState';
import type { DownloadsRowActions } from './useDownloadsRowActions';

/** 任务命令参数 */
export interface UseDownloadTaskCommandsOptions {
  /** 页面状态 */
  page: DownloadsPageState;
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
  /** 行操作 */
  row: DownloadsRowActions;
}

/**
 * 注册下载任务命令
 * 将命令目录中的任务命令连接到真实行操作
 * @param options 任务命令参数
 */
export const useDownloadTaskCommands = ({
  page,
  dialogs,
  row,
}: UseDownloadTaskCommandsOptions): void => {
  const { setTaskContext } = useDownloadCommandUi();
  const task = page.selectedTask;
  const { inspectorVisible, selectAll, setInspectorVisible } = page;

  // 发布任务启用上下文
  useEffect(() => {
    setTaskContext({
      hasTask: Boolean(task),
      selectedCount: page.selectedIds.length,
      visibleCount: page.sorted.length,
      canPause: task?.status === 'active',
      canResume: task?.status === 'paused' || task?.status === 'waiting',
      canRetry: task?.status === 'error',
      canReseed: task?.status === 'complete' && Boolean(task.isBitTorrent),
      canStopSeeding: Boolean(task?.isSeeding),
    });
    return () => {
      setTaskContext(null);
    };
  }, [page.selectedIds.length, page.sorted.length, setTaskContext, task]);

  // 注册面向下载页与任务的命令处理器
  useEffect(() => {
    const disposers = [
      registerCommandHandler('app.toggle-inspector', () =>
        setInspectorVisible(!inspectorVisible),
      ),
      registerCommandHandler('app.select-all', selectAll),
    ];
    if (task) {
      disposers.push(
        registerCommandHandler('task.pause', () =>
          void row.handleAction('pause', task),
        ),
        registerCommandHandler('task.resume', () =>
          void row.handleAction('resume', task),
        ),
        registerCommandHandler('task.retry', () =>
          void row.handleAction('retry', task),
        ),
        registerCommandHandler('task.reseed', () =>
          void row.handleAction('reseed', task),
        ),
        registerCommandHandler('task.stop-seeding', () =>
          void row.handleAction('stop-seeding', task),
        ),
        registerCommandHandler('task.copy-link', () =>
          void row.handleAction('copy-link', task),
        ),
        registerCommandHandler('task.open-folder', () =>
          void row.handleAction('open-folder', task),
        ),
        registerCommandHandler('task.remove', () =>
          dialogs.openRemove(task, false),
        ),
        registerCommandHandler('task.remove-files', () =>
          dialogs.openRemove(task, true),
        ),
      );
    }
    return () => disposers.forEach((dispose) => dispose());
  }, [
    dialogs,
    inspectorVisible,
    row,
    selectAll,
    setInspectorVisible,
    task,
  ]);
};
