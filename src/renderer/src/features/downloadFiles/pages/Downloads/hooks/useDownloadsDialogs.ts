import {
  useDownloadsConfirmDialog,
  type UseDownloadsConfirmDialogOptions,
} from './useDownloadsConfirmDialog';
import { useDownloadsOverlayState } from './useDownloadsOverlayState';

/** 对话框参数 */
export interface UseDownloadsDialogsOptions
  extends Omit<UseDownloadsConfirmDialogOptions, 'presentActionResult'> {
  /** 刷新任务列表 */
  refreshTasks: () => void;
}

/** 对话框控制器 */
export type DownloadsDialogsController = ReturnType<typeof useDownloadsDialogs>;

/**
 * 下载页对话框编排
 * 组合确认对话框与附加对话框状态
 * @param options 对话框参数
 * @returns 对话框状态与动作
 */
export const useDownloadsDialogs = (options: UseDownloadsDialogsOptions) => {
  // 附加对话框状态
  const overlay = useDownloadsOverlayState({
    message: options.message,
    refreshTasks: options.refreshTasks,
  });
  // 确认对话框状态
  const confirm = useDownloadsConfirmDialog({
    ...options,
    presentActionResult: overlay.presentActionResult,
  });

  return { ...confirm, ...overlay };
};
