import { t } from '../../../i18n';
import { useCallback } from 'react';
import {
  usePauseAllTask,
  useResumeAllTask,
} from '../../../../../apis/aria2/task';
import type { DownloadsDialogsController } from './useDownloadsDialogs';
import type { DownloadsPageState } from './useDownloadsPageState';

/** 全量操作参数 */
export interface UseDownloadsBulkActionsOptions {
  /** 页面状态 */
  page: DownloadsPageState;
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
}

/**
 * 下载页全量与批量选择操作
 * 覆盖全部暂停恢复、清理记录、所选暂停恢复与批量移除
 * @param options 全量操作参数
 * @returns 全量操作动作
 */
export const useDownloadsBulkActions = ({
  page,
  dialogs,
}: UseDownloadsBulkActionsOptions) => {
  // 任务操作方法
  const { pauseTasks, resumeTasks } = page.taskActions;
  // 全部暂停
  const [, pauseAll] = usePauseAllTask();
  // 全部恢复
  const [, resumeAll] = useResumeAllTask();

  // 全部暂停
  const handlePauseAll = useCallback(async () => {
    page.setBulkBusy(true);
    try {
      await pauseAll();
    } catch (err) {
      page.message.error((err as Error).message || t("Pause failed"));
    } finally {
      page.setBulkBusy(false);
    }
  }, [page, pauseAll]);

  // 全部恢复
  const handleResumeAll = useCallback(async () => {
    page.setBulkBusy(true);
    try {
      await resumeAll();
    } catch (err) {
      page.message.error((err as Error).message || t("Resume failed"));
    } finally {
      page.setBulkBusy(false);
    }
  }, [page, resumeAll]);

  // 打开清理确认
  const handlePurge = useCallback(() => {
    dialogs.openPurge();
  }, [dialogs]);

  // 批量暂停所选任务
  const handlePauseSelected = useCallback(async () => {
    if (page.selectedIds.length === 0) {
      return;
    }
    page.setBulkBusy(true);
    try {
      await pauseTasks(page.selectedIds);
    } catch (err) {
      page.message.error((err as Error).message || t("Pause failed"));
    } finally {
      page.setBulkBusy(false);
    }
  }, [page, pauseTasks]);

  // 批量恢复所选任务
  const handleResumeSelected = useCallback(async () => {
    if (page.selectedIds.length === 0) {
      return;
    }
    page.setBulkBusy(true);
    try {
      await resumeTasks(page.selectedIds);
    } catch (err) {
      page.message.error((err as Error).message || t("Resume failed"));
    } finally {
      page.setBulkBusy(false);
    }
  }, [page, resumeTasks]);

  // 批量删除
  const handleBatchDelete = useCallback(() => {
    if (page.selectedIds.length === 0) {
      return;
    }
    dialogs.openBatchRemove([...page.selectedIds], false);
  }, [dialogs, page.selectedIds]);

  // 批量删除任务与文件
  const handleBatchDeleteFiles = useCallback(() => {
    if (page.selectedIds.length === 0) {
      return;
    }
    dialogs.openBatchRemove([...page.selectedIds], true);
  }, [dialogs, page.selectedIds]);

  return {
    handlePauseAll,
    handleResumeAll,
    handlePurge,
    handlePauseSelected,
    handleResumeSelected,
    handleBatchDelete,
    handleBatchDeleteFiles,
  };
};
