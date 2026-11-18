import { t } from '../../../i18n';
import { useCallback, useMemo } from 'react';
import type { MenuProps } from 'antd';
import { filterRetryParamTasks } from '../utils/retryParams';
import {
  buildBatchReAddItems,
  buildBatchStopSeedingItems,
  buildMoveResultItems,
  collectExistingRedownloadPaths,
  summarizeBatchReAdd,
  summarizeBatchStopSeeding,
  summarizeMoveResult,
} from '../utils/taskActionFeedback';
import type { DownloadsDialogsController } from './useDownloadsDialogs';
import type { DownloadsPageState } from './useDownloadsPageState';

/** 队列操作参数 */
export interface UseDownloadsQueueActionsOptions {
  /** 页面状态 */
  page: DownloadsPageState;
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
}

/** 队列移动方向 */
export type DownloadsMoveDirection = 'up' | 'down' | 'top' | 'bottom';

/** 队列操作状态 */
export type DownloadsQueueActions = ReturnType<
  typeof useDownloadsQueueActions
>;

/**
 * 下载页队列与批量重新添加操作
 * 覆盖队列移动、批量重试、重新下载、重新做种与停止做种
 * @param options 队列操作参数
 * @returns 队列操作状态与动作
 */
export const useDownloadsQueueActions = ({
  page,
  dialogs,
}: UseDownloadsQueueActionsOptions) => {
  // 任务操作方法
  const {
    moveTasks,
    retryTasks,
    reseedTasks,
    stopSeedingTasks,
    redownloadTasks,
    checkRedownloadTarget,
  } = page.taskActions;

  // 执行队列移动
  const handleMoveRequest = useCallback(
    async (gids: string[], direction: DownloadsMoveDirection) => {
      if (gids.length === 0) {
        return;
      }
      page.setBulkBusy(true);
      try {
        const response = await moveTasks(gids, direction);
        const items = buildMoveResultItems(response, page.resolveName);
        dialogs.presentActionResult(
          gids.length > 1 ? t("Queue move result") : t("Queue move"),
          items,
          summarizeMoveResult(response),
        );
      } catch (err) {
        page.message.error((err as Error).message || t("Queue move failed"));
      } finally {
        page.setBulkBusy(false);
      }
    },
    [dialogs, moveTasks, page],
  );

  // 批量重新下载前检查目标文件并按需确认覆盖
  const handleRedownloadSelected = useCallback(async () => {
    const gids = [...page.selectedIds];
    if (gids.length === 0) {
      return;
    }
    page.setBulkBusy(true);
    try {
      const targets = await Promise.all(
        gids.map(async (gid) => ({
          gid,
          target: await checkRedownloadTarget(gid).catch(() => null),
        })),
      );
      const existingPaths = collectExistingRedownloadPaths(targets);
      if (existingPaths.length > 0) {
        dialogs.openBatchRedownload(gids, existingPaths);
        return;
      }
      const response = await redownloadTasks(gids, false);
      const items = buildBatchReAddItems(
        response,
        page.resolveName,
        t("Re-download"),
      );
      dialogs.presentActionResult(
        t("Batch re-download result"),
        items,
        summarizeBatchReAdd(response, t("Re-download")),
      );
    } catch (err) {
      page.message.error((err as Error).message || t("Re-download failed"));
    } finally {
      page.setBulkBusy(false);
    }
  }, [checkRedownloadTarget, dialogs, page, redownloadTasks]);

  // 批量重试或重新做种
  const handleBatchReAdd = useCallback(
    async (mode: 'retry' | 'reseed') => {
      const gids = [...page.selectedIds];
      if (gids.length === 0) {
        return;
      }
      const label = mode === 'retry' ? t("Retry") : t("Seed again");
      page.setBulkBusy(true);
      try {
        const response =
          mode === 'retry' ? await retryTasks(gids) : await reseedTasks(gids);
        const items = buildBatchReAddItems(response, page.resolveName, label);
        dialogs.presentActionResult(
          t("Batch {0} result", { "0": label }),
          items,
          summarizeBatchReAdd(response, label),
        );
      } catch (err) {
        page.message.error(
          (err as Error).message || t("{0} failed", { "0": label }),
        );
      } finally {
        page.setBulkBusy(false);
      }
    },
    [dialogs, page, reseedTasks, retryTasks],
  );

  // 批量停止做种
  const handleBatchStopSeeding = useCallback(async () => {
    const gids = [...page.selectedIds];
    if (gids.length === 0) {
      return;
    }
    page.setBulkBusy(true);
    try {
      const response = await stopSeedingTasks(gids);
      const items = buildBatchStopSeedingItems(response, page.resolveName);
      dialogs.presentActionResult(
        t("Batch stop seeding result"),
        items,
        summarizeBatchStopSeeding(response),
      );
    } catch (err) {
      page.message.error((err as Error).message || t("Failed to stop seeding"));
    } finally {
      page.setBulkBusy(false);
    }
  }, [dialogs, page, stopSeedingTasks]);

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
          const matches = filterRetryParamTasks(page.selected);
          if (matches.length === 0) {
            page.message.warning(
              t("No selected tasks support retrying with parameters"),
            );
            break;
          }
          dialogs.openRetryParams(matches);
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
          void handleMoveRequest([...page.selectedIds], 'top');
          break;
        case 'move-up':
          void handleMoveRequest([...page.selectedIds], 'up');
          break;
        case 'move-down':
          void handleMoveRequest([...page.selectedIds], 'down');
          break;
        case 'move-bottom':
          void handleMoveRequest([...page.selectedIds], 'bottom');
          break;
        default:
          break;
      }
    },
    [
      dialogs,
      handleBatchReAdd,
      handleBatchStopSeeding,
      handleMoveRequest,
      handleRedownloadSelected,
      page,
    ],
  );

  return {
    handleMoveRequest,
    batchActionItems,
    handleBatchAction,
  };
};
