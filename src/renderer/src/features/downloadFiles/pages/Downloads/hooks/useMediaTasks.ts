import { t } from '../../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useCancelMediaDownload,
  useClearMediaDownloads,
  useListMediaDownloads,
  usePauseMediaDownload,
  useResumeMediaDownload,
  useRetryMediaDownload,
  type MediaDownloadTask,
} from '../../../../../apis/aria2/media';

/** 媒体任务轮询间隔 */
const POLL_INTERVAL_MS = 2500;

/** 媒体任务数据 */
export interface MediaTasksState {
  /** 任务列表 */
  tasks: MediaDownloadTask[];
  /** 错误信息 */
  error: string;
  /** 取消中的任务 */
  pendingIds: string[];
  /** 取消任务 */
  cancelTask: (id: string) => Promise<boolean>;
  /** 暂停任务 */
  pauseTask: (id: string) => Promise<boolean>;
  /** 恢复任务 */
  resumeTask: (id: string) => Promise<boolean>;
  /** Retry a failed or cancelled media task */
  retryTask: (id: string) => Promise<boolean>;
  /** Whether finished tasks are being cleared */
  clearing: boolean;
  /** Clear finished media tasks */
  clearFinished: () => Promise<boolean>;
  /** 立即刷新 */
  refresh: () => Promise<void>;
}

/**
 * 媒体下载任务数据
 * 轮询媒体下载接口，提供取消与刷新能力
 * @returns 媒体任务状态
 */
export const useMediaTasks = (): MediaTasksState => {
  const [, fetchList] = useListMediaDownloads();
  const [, cancelRequest] = useCancelMediaDownload();
  const [, pauseRequest] = usePauseMediaDownload();
  const [, resumeRequest] = useResumeMediaDownload();
  const [, retryRequest] = useRetryMediaDownload();
  const [, clearRequest] = useClearMediaDownloads();
  const [tasks, setTasks] = useState<MediaDownloadTask[]>([]);
  const [error, setError] = useState('');
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [clearing, setClearing] = useState(false);
  // 组件是否仍挂载
  const mountedRef = useRef(true);

  // 同步挂载状态
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 拉取媒体任务
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const response = await fetchList();
      const next = response?.data?.tasks;
      if (mountedRef.current && Array.isArray(next)) {
        setTasks(next);
        setError('');
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(
          (err as Error).message || t('Failed to load media downloads'),
        );
      }
    }
  }, [fetchList]);

  // 轮询媒体任务
  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;

    // 安排下一次轮询
    function schedule(): void {
      if (disposed) {
        return;
      }
      timer = window.setTimeout(() => {
        void tick();
      }, POLL_INTERVAL_MS);
    }

    // 执行一次轮询
    async function tick(): Promise<void> {
      if (!disposed && document.visibilityState !== 'hidden') {
        await refresh();
      }
      schedule();
    }

    void tick();
    return () => {
      disposed = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [refresh]);

  // 取消媒体任务
  const cancelTask = useCallback(
    async (id: string): Promise<boolean> => {
      setPendingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      try {
        const response = await cancelRequest({ data: { id } });
        if (mountedRef.current) {
          const next = response?.data?.tasks;
          if (Array.isArray(next)) {
            setTasks(next);
          }
          setError('');
        }
        return Boolean(response?.data?.ok);
      } catch (err) {
        if (mountedRef.current) {
          setError(
            (err as Error).message || t('Failed to cancel media download'),
          );
        }
        return false;
      } finally {
        if (mountedRef.current) {
          setPendingIds((prev) => prev.filter((item) => item !== id));
        }
      }
    },
    [cancelRequest],
  );

  // 暂停媒体下载
  const pauseTask = useCallback(
    async (id: string): Promise<boolean> => {
      setPendingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      try {
        const response = await pauseRequest({ data: { id } });
        if (mountedRef.current) {
          const next = response?.data?.tasks;
          if (Array.isArray(next)) {
            setTasks(next);
          }
          setError('');
        }
        return Boolean(response?.data?.ok);
      } catch (err) {
        if (mountedRef.current) {
          setError(
            (err as Error).message || t('Failed to pause media download'),
          );
        }
        return false;
      } finally {
        if (mountedRef.current) {
          setPendingIds((prev) => prev.filter((item) => item !== id));
        }
      }
    },
    [pauseRequest],
  );

  // 恢复媒体下载
  const resumeTask = useCallback(
    async (id: string): Promise<boolean> => {
      setPendingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      try {
        const response = await resumeRequest({ data: { id } });
        if (mountedRef.current) {
          const next = response?.data?.tasks;
          if (Array.isArray(next)) {
            setTasks(next);
          }
          setError('');
        }
        return Boolean(response?.data?.ok);
      } catch (err) {
        if (mountedRef.current) {
          setError(
            (err as Error).message || t('Failed to resume media download'),
          );
        }
        return false;
      } finally {
        if (mountedRef.current) {
          setPendingIds((prev) => prev.filter((item) => item !== id));
        }
      }
    },
    [resumeRequest],
  );

  // 重试失败或取消的媒体下载
  const retryTask = useCallback(
    async (id: string): Promise<boolean> => {
      setPendingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      try {
        const response = await retryRequest({ data: { id } });
        if (mountedRef.current) {
          const next = response?.data?.tasks;
          if (Array.isArray(next)) {
            setTasks(next);
          }
          setError('');
        }
        return Boolean(response?.data?.ok);
      } catch (err) {
        if (mountedRef.current) {
          setError((err as Error).message || t('Failed to retry'));
        }
        return false;
      } finally {
        if (mountedRef.current) {
          setPendingIds((prev) => prev.filter((item) => item !== id));
        }
      }
    },
    [retryRequest],
  );

  // 清理已结束媒体任务
  const clearFinished = useCallback(async (): Promise<boolean> => {
    setClearing(true);
    try {
      const response = await clearRequest({ data: null });
      if (mountedRef.current) {
        const next = response?.data?.tasks;
        if (Array.isArray(next)) {
          setTasks(next);
        }
        setError('');
      }
      return true;
    } catch (err) {
      if (mountedRef.current) {
        setError((err as Error).message || t('Failed to clear tasks'));
      }
      return false;
    } finally {
      if (mountedRef.current) {
        setClearing(false);
      }
    }
  }, [clearRequest]);

  return {
    tasks,
    error,
    pendingIds,
    cancelTask,
    pauseTask,
    resumeTask,
    retryTask,
    clearing,
    clearFinished,
    refresh,
  };
};
