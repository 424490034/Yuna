import { t } from '../../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useCancelMediaDownload,
  useListMediaDownloads,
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
  const [tasks, setTasks] = useState<MediaDownloadTask[]>([]);
  const [error, setError] = useState('');
  const [pendingIds, setPendingIds] = useState<string[]>([]);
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

  return { tasks, error, pendingIds, cancelTask, refresh };
};
