import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Storage } from '../../../../../utils/storage';
import {
  buildRetryKey,
  computeRetryDelay,
  DEFAULT_BASE_DELAY_MS,
  DEFAULT_MAX_DELAY_MS,
  DEFAULT_RETRY_MAX_ATTEMPTS,
  isAutoRetryable,
  readRetryQueue,
  RETRY_QUEUE_STORAGE_KEY,
  RETRY_QUEUE_TICK_MS,
} from '../utils/retryQueue';
import type {
  PersistedRetryQueue,
  RetryQueueEntry,
} from '../utils/retryQueue';
import type { DownloadTaskView } from '../types';

export { DEFAULT_RETRY_MAX_ATTEMPTS } from '../utils/retryQueue';
export type { RetryQueueEntry } from '../utils/retryQueue';

/** 重试队列参数 */
export interface UseRetryQueueOptions {
  /** 当前任务列表 */
  tasks: DownloadTaskView[];
  /** 单任务重试方法 */
  retryTask: (gid: string) => Promise<unknown>;
  /** 最大自动重试次数 */
  maxAttempts?: number;
  /** 首次重试延迟 */
  baseDelayMs?: number;
  /** 最大重试延迟 */
  maxDelayMs?: number;
  /** 当前时间 */
  now?: () => number;
}

/**
 * 失败任务自动重试队列
 * 持久化条目并在刷新、重启后按退避计划继续重试
 * @param options 队列参数
 * @returns 队列状态与操作
 */
export const useRetryQueue = ({
  tasks,
  retryTask,
  maxAttempts = DEFAULT_RETRY_MAX_ATTEMPTS,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_DELAY_MS,
  now = Date.now,
}: UseRetryQueueOptions) => {
  // 初始队列
  const initialRef = useRef<PersistedRetryQueue | null>(null);
  if (initialRef.current === null) {
    initialRef.current = readRetryQueue();
  }
  // 是否暂停
  const [paused, setPaused] = useState(initialRef.current.paused);
  // 队列条目
  const [entries, setEntries] = useState<RetryQueueEntry[]>(
    initialRef.current.entries,
  );
  // 请求中的任务
  const [retryingIds, setRetryingIds] = useState<string[]>([]);
  // 最新任务映射
  const taskMapRef = useRef(new Map<string, DownloadTaskView>());
  // 最新队列
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  // 最新暂停状态
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  // 请求中的任务集合
  const retryingRef = useRef(new Set<string>());
  // 最新时间函数
  const nowRef = useRef(now);
  nowRef.current = now;

  // 任务映射
  const taskMap = useMemo(
    () => new Map(tasks.map((task) => [task.id, task])),
    [tasks],
  );
  taskMapRef.current = taskMap;

  // 持久化队列
  useEffect(() => {
    Storage.set(RETRY_QUEUE_STORAGE_KEY, { paused, entries });
  }, [entries, paused]);

  // 同步任务失败状态与队列
  // 重试会以新 GID 重新添加任务，因此按稳定标识重绑条目并保留重试次数
  useEffect(() => {
    setEntries((prev) => {
      let changed = false;
      const taskByKey = new Map(
        tasks.map((task) => [buildRetryKey(task), task]),
      );
      const next: RetryQueueEntry[] = [];
      prev.forEach((entry) => {
        const task = taskMap.get(entry.gid) ?? taskByKey.get(entry.key);
        if (
          !task ||
          task.status === 'complete' ||
          task.status === 'removed'
        ) {
          changed = true;
          return;
        }
        const taskKey = buildRetryKey(task);
        if (
          task.id !== entry.gid ||
          task.name !== entry.name ||
          entry.key !== taskKey
        ) {
          changed = true;
          next.push({ ...entry, gid: task.id, name: task.name, key: taskKey });
          return;
        }
        next.push(entry);
      });
      const known = new Set(next.map((entry) => entry.key));
      tasks.forEach((task) => {
        if (known.has(buildRetryKey(task)) || !isAutoRetryable(task)) {
          return;
        }
        known.add(buildRetryKey(task));
        changed = true;
        next.push({
          gid: task.id,
          key: buildRetryKey(task),
          name: task.name,
          attempts: 0,
          nextAttemptAt: nowRef.current() + baseDelayMs,
          lastError: task.errorMessage,
          exhausted: false,
        });
      });
      return changed ? next : prev;
    });
  }, [baseDelayMs, taskMap, tasks]);

  // 执行一次自动重试
  const performRetry = useCallback(
    async (gid: string) => {
      if (retryingRef.current.has(gid)) {
        return;
      }
      retryingRef.current.add(gid);
      setRetryingIds((prev) => [...prev, gid]);
      let errorMessage = '';
      try {
        await retryTask(gid);
      } catch (err) {
        errorMessage = (err as Error).message || '';
      } finally {
        retryingRef.current.delete(gid);
        setRetryingIds((prev) => prev.filter((id) => id !== gid));
      }
      setEntries((prev) =>
        prev.map((entry) => {
          if (entry.gid !== gid) {
            return entry;
          }
          const attempts = entry.attempts + 1;
          const exhausted = attempts >= maxAttempts;
          return {
            ...entry,
            attempts,
            exhausted,
            nextAttemptAt: exhausted
              ? entry.nextAttemptAt
              : nowRef.current() +
                computeRetryDelay(attempts, baseDelayMs, maxDelayMs),
            lastError: errorMessage || entry.lastError,
          };
        }),
      );
    },
    [baseDelayMs, maxAttempts, maxDelayMs, retryTask],
  );

  // 定时调度到期任务
  useEffect(() => {
    const timer = setInterval(() => {
      if (pausedRef.current) {
        return;
      }
      const current = nowRef.current();
      entriesRef.current.forEach((entry) => {
        if (entry.exhausted || entry.nextAttemptAt > current) {
          return;
        }
        if (taskMapRef.current.get(entry.gid)?.status !== 'error') {
          return;
        }
        void performRetry(entry.gid);
      });
    }, RETRY_QUEUE_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [performRetry]);

  // 暂停自动重试
  const pause = useCallback(() => {
    setPaused(true);
  }, []);

  // 恢复自动重试
  const resume = useCallback(() => {
    setPaused(false);
  }, []);

  // 清空重试队列
  const clear = useCallback(() => {
    setEntries([]);
  }, []);

  // 等待中的条目数
  const pendingCount = useMemo(
    () => entries.filter((entry) => !entry.exhausted).length,
    [entries],
  );
  // 自动重试已用尽的条目数
  const exhaustedCount = useMemo(
    () => entries.filter((entry) => entry.exhausted).length,
    [entries],
  );

  return {
    entries,
    paused,
    retryingIds,
    pendingCount,
    exhaustedCount,
    pause,
    resume,
    clear,
  };
};
