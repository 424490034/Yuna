import { t } from '../../../i18n';
import { useCallback } from 'react';
import type React from 'react';
import { useGetTaskFiles } from '../../../../../apis/aria2/query';
import { useOpenTaskFolder } from '../../../../../apis/aria2/app';
import { copyText } from '../../../../../utils/copy';
import { resolveMagnetCopy } from '../utils/taskActionFeedback';
import { buildTaskErrorReport, mergeTaskLinks } from '../utils/taskLinks';
import type { DownloadRowAction } from '../components/DownloadRow';
import type { DownloadTaskView } from '../types';
import type { DownloadsDialogsController } from './useDownloadsDialogs';
import type { DownloadsPageState } from './useDownloadsPageState';

/** 队列移动方向 */
export type DownloadsMoveDirection = 'up' | 'down' | 'top' | 'bottom';

/** 行操作参数 */
export interface UseDownloadsRowActionsOptions {
  /** 页面状态 */
  page: DownloadsPageState;
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
  /** 队列移动方法 */
  handleMoveRequest: (
    gids: string[],
    direction: DownloadsMoveDirection,
  ) => Promise<void>;
}

/** 行操作状态 */
export type DownloadsRowActions = ReturnType<typeof useDownloadsRowActions>;

/**
 * 下载页行操作
 * 覆盖单项暂停、恢复、重试、移除、复制、定位与队列移动
 * @param options 行操作参数
 * @returns 行操作回调
 */
export const useDownloadsRowActions = ({
  page,
  dialogs,
  handleMoveRequest,
}: UseDownloadsRowActionsOptions) => {
  // 任务操作方法
  const {
    pauseTask,
    forcePauseTask,
    resumeTask,
    retryTask,
    reseedTask,
    stopSeedingTask,
    openTaskFile,
    fetchTaskMagnet,
  } = page.taskActions;
  // 任务文件查询
  const [, fetchFiles] = useGetTaskFiles({ gid: '' });
  // 打开任务目录
  const [, openTaskFolder] = useOpenTaskFolder();

  // 行操作
  const handleAction = useCallback(
    async (action: DownloadRowAction, task: DownloadTaskView) => {
      try {
        switch (action) {
          case 'pause':
            await pauseTask(task.id);
            break;
          case 'force-pause':
            await forcePauseTask(task.id);
            break;
          case 'resume':
            await resumeTask(task.id);
            break;
          case 'retry':
            await retryTask(task.id);
            break;
          case 'retry-with-params':
            dialogs.openRetryParams([task]);
            break;
          case 'redownload':
            await dialogs.requestRedownload(task);
            break;
          case 'open-file': {
            const result = await openTaskFile(task.id);
            if (!result || !result.opened) {
              page.message.error(result?.error || t("Failed to open file"));
            }
            break;
          }
          case 'copy-magnet': {
            const result = await fetchTaskMagnet(task.id);
            const copyResult = resolveMagnetCopy(result);
            if (copyResult.text) {
              copyText(copyResult.text);
              page.message.success(t("Magnet link copied"));
            } else {
              page.message.error(copyResult.error);
            }
            break;
          }
          case 'reseed':
            await reseedTask(task.id);
            page.message.success(t("Seeding restarted"));
            break;
          case 'stop-seeding':
            await stopSeedingTask(task.id);
            page.message.success(t("Stopped seeding"));
            break;
          case 'bt-move':
            dialogs.requestBtStorage(task, 'move');
            break;
          case 'bt-locate':
            dialogs.requestBtStorage(task, 'locate');
            break;
          case 'bt-recheck':
            dialogs.requestBtStorage(task, 'recheck');
            break;
          case 'remove':
            dialogs.openRemove(task, false);
            break;
          case 'open-folder': {
            const target = task.filePath || task.dir;
            if (!target) {
              page.message.error(t("Failed to open folder"));
              break;
            }
            const result = await openTaskFolder({
              data: {
                path: target,
                select: Boolean(task.filePath),
              },
            });
            if (!result.data?.opened) {
              page.message.error(
                result.data?.error || t("Failed to open folder"),
              );
            }
            break;
          }
          case 'copy-path':
            copyText(task.dir);
            break;
          case 'copy-error': {
            const report = buildTaskErrorReport(task);
            if (!report) {
              page.message.warning(t("No error information"));
              break;
            }
            copyText(report);
            page.message.success(t("Error report copied"));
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
              page.message.warning(t("No available links to copy"));
              break;
            }
            copyText(links.join('\n'));
            page.message.success(t("Link copied"));
            break;
          }
          case 'details':
            page.setInspectorVisible(true);
            break;
          default:
            break;
        }
      } catch (err) {
        page.message.error((err as Error).message || t("Operation failed"));
      }
    },
    [
      dialogs,
      fetchFiles,
      fetchTaskMagnet,
      handleMoveRequest,
      openTaskFile,
      openTaskFolder,
      page,
      pauseTask,
      forcePauseTask,
      reseedTask,
      retryTask,
      resumeTask,
      stopSeedingTask,
    ],
  );

  // 行点击
  const handleRowClick = useCallback(
    (task: DownloadTaskView, event: React.MouseEvent) => {
      page.handleRowSelect(task, event);
      page.setInspectorVisible(true);
    },
    [page],
  );

  return { handleAction, handleRowClick };
};
