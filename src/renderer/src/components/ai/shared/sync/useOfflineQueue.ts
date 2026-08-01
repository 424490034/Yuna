// info 前端离线队列管理
// info 当网络不可用时暂存操作，恢复后自动重放

import { useCallback, useEffect, useRef, useState } from 'react';
import { Storage } from '../../../../utils/storage';

// info 离线队列条目
export interface OfflineQueueEntry<T = unknown> {
  // info 条目 ID
  id: string;
  // info 操作名称
  operation: string;
  // info 操作数据
  data: T;
  // info 创建时间
  createdAt: number;
  // info 重试次数
  retryCount: number;
}

// info 离线队列配置
export interface OfflineQueueConfig {
  // info 最大队列长度
  maxQueueSize?: number;
  // info 最大重试次数
  maxRetries?: number;
  // info 重放间隔（毫秒）
  replayIntervalMs?: number;
  // info 存储键（用于持久化）
  storageKey?: string;
}

// info 离线队列 Hook
export function useOfflineQueue<T = unknown>(
  // info 处理函数：处理队列中的条目
  processFn: (entry: OfflineQueueEntry<T>) => Promise<void>,
  // info 配置
  config?: OfflineQueueConfig,
): {
  // info 队列中的条目
  queue: OfflineQueueEntry<T>[];
  // info 是否正在处理
  isProcessing: boolean;
  // info 入队
  enqueue: (operation: string, data: T) => void;
  // info 出队
  dequeue: (id: string) => void;
  // info 清空队列
  clear: () => void;
  // info 手动触发重放
  replay: () => Promise<void>;
  // info 队列长度
  size: number;
} {
  const {
    maxQueueSize = 100,
    maxRetries = 3,
    replayIntervalMs = 1000,
    storageKey = 'sync-offline-queue',
  } = config ?? {};

  // info 队列状态
  const [queue, setQueue] = useState<OfflineQueueEntry<T>[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const processingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // info 从 Storage 恢复队列
  useEffect(() => {
    try {
      const stored = Storage.get<string>(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored) as OfflineQueueEntry<T>[];
        if (Array.isArray(parsed)) {
          setQueue(parsed);
        }
      }
    } catch {
      // info 恢复失败，忽略
    }
  }, [storageKey]);

  // info 持久化队列到 Storage
  useEffect(() => {
    try {
      Storage.set(storageKey, JSON.stringify(queue));
    } catch {
      // info 存储失败，忽略
    }
  }, [queue, storageKey]);

  // info 入队
  const enqueue = useCallback(
    (operation: string, data: T) => {
      setQueue((prev) => {
        // info 队列已满，移除最旧的条目
        if (prev.length >= maxQueueSize) {
          return [
            ...prev.slice(1),
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              operation,
              data,
              createdAt: Date.now(),
              retryCount: 0,
            },
          ];
        }

        return [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            operation,
            data,
            createdAt: Date.now(),
            retryCount: 0,
          },
        ];
      });
    },
    [maxQueueSize],
  );

  // info 出队
  const dequeue = useCallback((id: string) => {
    setQueue((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  // info 清空队列
  const clear = useCallback(() => {
    setQueue([]);
  }, []);

  // info 重放队列
  const replay = useCallback(async () => {
    if (processingRef.current || queue.length === 0) {
      return;
    }

    processingRef.current = true;
    setIsProcessing(true);

    const remaining: OfflineQueueEntry<T>[] = [];

    for (const entry of queue) {
      try {
        await processFn(entry);
        // info 处理成功，不加入剩余队列
      } catch {
        // info 处理失败，重试
        if (entry.retryCount < maxRetries) {
          remaining.push({
            ...entry,
            retryCount: entry.retryCount + 1,
          });
        }
        // info 超过最大重试次数，丢弃
      }
    }

    setQueue(remaining);
    processingRef.current = false;
    setIsProcessing(false);
  }, [queue, maxRetries, processFn]);

  // info 定时重放
  useEffect(() => {
    if (queue.length > 0 && !processingRef.current) {
      timerRef.current = setInterval(() => {
        replay();
      }, replayIntervalMs);
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [queue.length, replay, replayIntervalMs]);

  return {
    queue,
    isProcessing,
    enqueue,
    dequeue,
    clear,
    replay,
    size: queue.length,
  };
}