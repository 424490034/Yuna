import { t } from '../../../i18n';
import { useCallback, useMemo, useRef, useState } from 'react';
import type {
  BatchReAddTaskResponse,
  BatchStopSeedingResponse,
} from '../../../../../apis/aria2/task';
import type { CheckTaskFileExistsResponse } from '../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../types';
import {
  buildConfirmContent,
  buildConfirmTitle,
  buildRemoveRequest as buildRemoveState,
} from '../utils/confirmDialogs';
import {
  buildBatchReAddItems,
  buildBatchStopSeedingItems,
  resolveRedownloadGuard,
  summarizeBatchReAdd,
  summarizeBatchStopSeeding,
} from '../utils/taskActionFeedback';
import type {
  ConfirmRequest,
  DownloadsMessageApi,
} from './downloadsPageTypes';
import type { DownloadsOverlayState } from './useDownloadsOverlayState';

/** 确认对话框参数 */
export interface UseDownloadsConfirmDialogOptions {
  /** 当前任务列表 */
  tasks: DownloadTaskView[];
  /** 可清理任务数量 */
  purgeableCount: number;
  /** 消息提示 */
  message: DownloadsMessageApi;
  /** 任务名称解析 */
  resolveName: (gid: string) => string;
  /** 移除单个任务 */
  removeTask: (gid: string, status: string) => Promise<unknown>;
  /** 删除任务与文件 */
  deleteTasks: (gids: string[], deleteFiles: boolean) => Promise<unknown>;
  /** 重新下载单个任务 */
  redownloadTask: (gid: string, overwrite?: boolean) => Promise<unknown>;
  /** 批量重新下载 */
  redownloadTasks: (
    gids: string[],
    overwrite?: boolean,
  ) => Promise<BatchReAddTaskResponse>;
  /** 批量停止做种 */
  stopSeedingTasks: (gids: string[]) => Promise<BatchStopSeedingResponse>;
  /** 检查重新下载目标 */
  checkRedownloadTarget: (gid: string) => Promise<CheckTaskFileExistsResponse>;
  /** 清理已完成记录 */
  purge: (options: { data: null }) => Promise<unknown>;
  /** 清空选择 */
  clearSelection: () => void;
  /** 展示批量结果 */
  presentActionResult: DownloadsOverlayState['presentActionResult'];
}

/** 确认对话框状态 */
export type DownloadsConfirmDialog = ReturnType<
  typeof useDownloadsConfirmDialog
>;

/**
 * 下载页确认对话框
 * 处理重新下载、批量重新下载、移除任务与清理记录的确认流程
 * @param options 确认参数
 * @returns 确认状态与动作
 */
export const useDownloadsConfirmDialog = ({
  tasks,
  purgeableCount,
  message,
  resolveName,
  removeTask,
  deleteTasks,
  redownloadTask,
  redownloadTasks,
  stopSeedingTasks,
  checkRedownloadTarget,
  purge,
  clearSelection,
  presentActionResult,
}: UseDownloadsConfirmDialogOptions) => {
  // 待确认操作
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null,
  );
  // 确认操作处理中
  const [confirmLoading, setConfirmLoading] = useState(false);
  // 确认操作同步锁，防止快速重复提交
  const confirmLoadingRef = useRef(false);

  // 重新下载前检查目标文件并按需确认覆盖
  const requestRedownload = useCallback(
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

  // 打开移除任务确认
  const openRemove = useCallback(
    (task: DownloadTaskView, deleteFiles: boolean) => {
      setConfirmRequest({
        kind: deleteFiles ? 'remove-files' : 'remove',
        task,
      });
    },
    [],
  );

  // 打开批量移除确认
  const openBatchRemove = useCallback(
    (gids: string[], deleteFiles: boolean) => {
      setConfirmRequest({
        kind: deleteFiles ? 'batch-remove-files' : 'batch-remove',
        gids,
      });
    },
    [],
  );

  // 打开批量重新下载确认
  const openBatchRedownload = useCallback(
    (gids: string[], existingPaths: string[]) => {
      setConfirmRequest({ kind: 'batch-redownload', gids, existingPaths });
    },
    [],
  );

  // 打开停止做种确认
  const requestStopSeeding = useCallback((gids: string[]) => {
    if (gids.length === 0) {
      return;
    }
    setConfirmRequest({ kind: 'stop-seeding', gids: [...new Set(gids)] });
  }, []);

  // 打开清理记录确认
  const openPurge = useCallback(() => {
    setConfirmRequest({ kind: 'purge' });
  }, []);

  // 关闭确认对话框
  const closeConfirm = useCallback(() => {
    if (!confirmLoading) {
      setConfirmRequest(null);
    }
  }, [confirmLoading]);

  // 确认对话框标题
  const confirmTitle = useMemo(
    () => buildConfirmTitle(confirmRequest),
    [confirmRequest],
  );

  // 确认对话框说明
  const confirmContent = useMemo(
    () => buildConfirmContent(confirmRequest, purgeableCount),
    [confirmRequest, purgeableCount],
  );

  // 确认操作
  const handleConfirm = useCallback(async () => {
    if (!confirmRequest || confirmLoadingRef.current) {
      return;
    }
    confirmLoadingRef.current = true;
    setConfirmLoading(true);
    try {
      if (confirmRequest.kind === 'redownload') {
        await redownloadTask(confirmRequest.task.id, true);
        message.success(t("Re-download started"));
      } else if (confirmRequest.kind === 'batch-redownload') {
        const response = await redownloadTasks(confirmRequest.gids, true);
        const items = buildBatchReAddItems(
          response,
          resolveName,
          t("Re-download"),
        );
        presentActionResult(
          t("Batch re-download result"),
          items,
          summarizeBatchReAdd(response, t("Re-download")),
        );
      } else if (confirmRequest.kind === 'stop-seeding') {
        const response = await stopSeedingTasks(confirmRequest.gids);
        const items = buildBatchStopSeedingItems(response, resolveName);
        presentActionResult(
          t("Batch stop seeding result"),
          items,
          summarizeBatchStopSeeding(response),
        );
      } else if (confirmRequest.kind === 'purge') {
        await purge({ data: null });
        message.success(t("Cleared completed records"));
      }
      setConfirmRequest(null);
    } catch (err) {
      message.error((err as Error).message || t("Operation failed"));
    } finally {
      confirmLoadingRef.current = false;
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
    stopSeedingTasks,
  ]);

  // 移除任务对话框状态
  const removeRequest = useMemo(
    () => buildRemoveState(confirmRequest, tasks),
    [confirmRequest, tasks],
  );

  // 确认移除任务并按需删除文件
  const handleRemoveConfirm = useCallback(
    async (deleteFiles: boolean) => {
      if (confirmLoadingRef.current) {
        return;
      }
      if (!removeRequest || removeRequest.tasks.length === 0) {
        setConfirmRequest(null);
        return;
      }
      const gids = removeRequest.tasks.map((task) => task.id);
      confirmLoadingRef.current = true;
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
        confirmLoadingRef.current = false;
        setConfirmLoading(false);
      }
    },
    [clearSelection, deleteTasks, message, removeRequest, removeTask],
  );

  return {
    confirmRequest,
    confirmLoading,
    confirmTitle,
    confirmContent,
    removeRequest,
    requestRedownload,
    openRemove,
    openBatchRemove,
    openBatchRedownload,
    requestStopSeeding,
    openPurge,
    closeConfirm,
    handleConfirm,
    handleRemoveConfirm,
  };
};
