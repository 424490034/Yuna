import { useDownloadsBulkActions } from './useDownloadsBulkActions';
import { useDownloadsQueueActions } from './useDownloadsQueueActions';
import type { DownloadsDialogsController } from './useDownloadsDialogs';
import type { DownloadsPageState } from './useDownloadsPageState';

/** 批量操作参数 */
export interface UseDownloadsBatchActionsOptions {
  /** 页面状态 */
  page: DownloadsPageState;
  /** 对话框控制器 */
  dialogs: DownloadsDialogsController;
}

/**
 * 下载页批量与队列操作
 * 组合队列操作与全量批量操作
 * @param options 批量操作参数
 * @returns 批量操作状态与动作
 */
export const useDownloadsBatchActions = ({
  page,
  dialogs,
}: UseDownloadsBatchActionsOptions) => {
  // 队列操作
  const queue = useDownloadsQueueActions({ page, dialogs });
  // 全量操作
  const bulk = useDownloadsBulkActions({ page, dialogs });

  return { ...queue, ...bulk };
};
