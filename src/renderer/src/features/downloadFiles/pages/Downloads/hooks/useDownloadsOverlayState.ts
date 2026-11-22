import { useCallback, useState } from 'react';
import type { BtStorageMode } from '../components/BtStorageDialog';
import type { DownloadTaskView } from '../types';
import type { TaskActionFeedback } from '../utils/taskActionFeedback';
import type {
  BatchResultState,
  BtStorageRequest,
  DownloadsMessageApi,
} from './downloadsPageTypes';

/** 附加对话框参数 */
export interface UseDownloadsOverlayStateOptions {
  /** 消息提示 */
  message: DownloadsMessageApi;
  /** 刷新任务列表 */
  refreshTasks: () => void;
}

/** 附加对话框状态 */
export type DownloadsOverlayState = ReturnType<
  typeof useDownloadsOverlayState
>;

/**
 * 下载页附加对话框状态
 * 维护批量结果、重试参数与 BT 存储操作
 * @param options 对话框参数
 * @returns 附加对话框状态
 */
export const useDownloadsOverlayState = ({
  message,
  refreshTasks,
}: UseDownloadsOverlayStateOptions) => {
  // BT 存储操作
  const [btStorageRequest, setBtStorageRequest] =
    useState<BtStorageRequest | null>(null);
  // 批量操作结果明细
  const [batchResult, setBatchResult] = useState<BatchResultState | null>(null);
  // 带参数重试任务队列
  const [retryParamsTasks, setRetryParamsTasks] = useState<
    DownloadTaskView[] | null
  >(null);

  // 按色调展示操作反馈
  const showFeedback = useCallback(
    (feedback: TaskActionFeedback) => {
      if (feedback.tone === 'success') {
        message.success(feedback.text);
      } else if (feedback.tone === 'warning') {
        message.warning(feedback.text);
      } else if (feedback.tone === 'error') {
        message.error(feedback.text);
      } else {
        message.info(feedback.text);
      }
    },
    [message],
  );

  // 展示批量操作反馈与失败明细
  const presentActionResult = useCallback(
    (
      title: string,
      items: BatchResultState['items'],
      feedback: TaskActionFeedback,
    ) => {
      showFeedback(feedback);
      if (feedback.needsDetail && items.length > 0) {
        setBatchResult({ title, items });
      }
    },
    [showFeedback],
  );

  // 打开带参数重试对话框
  const openRetryParams = useCallback((items: DownloadTaskView[]) => {
    setRetryParamsTasks(items);
  }, []);

  // 打开 BT 存储操作
  const requestBtStorage = useCallback(
    (task: DownloadTaskView, mode: BtStorageMode) => {
      setBtStorageRequest({ task, mode });
    },
    [],
  );

  // 关闭重试参数对话框
  const closeRetryParams = useCallback(() => {
    setRetryParamsTasks(null);
  }, []);

  // 关闭 BT 存储对话框
  const closeBtStorage = useCallback(() => {
    setBtStorageRequest(null);
  }, []);

  // 关闭批量结果对话框
  const closeBatchResult = useCallback(() => {
    setBatchResult(null);
  }, []);

  // BT 存储操作成功后刷新任务列表
  const handleBtStorageSuccess = useCallback(() => {
    refreshTasks();
  }, [refreshTasks]);

  return {
    btStorageRequest,
    batchResult,
    retryParamsTasks,
    presentActionResult,
    openRetryParams,
    requestBtStorage,
    closeRetryParams,
    closeBtStorage,
    closeBatchResult,
    handleBtStorageSuccess,
  };
};
