// info 知识库索引任务进度轮询 Hook
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type { KnowledgeJobProgress } from './knowledgeTypes';

/** 任务是否仍在进行中 */
function isActiveJob(job: KnowledgeJobProgress): boolean {
  return (
    job.progress < 100 && job.status !== 'failed' && job.status !== 'cancelled'
  );
}

/** 知识库级任务进度轮询 */
export function useKnowledgeProgress(baseId: number, enabled: boolean) {
  const [progressList, setProgressList] = useState<KnowledgeJobProgress[]>([]);
  const [, query] = useRequest<KnowledgeJobProgress[], { baseId: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeProgress, method: 'post' },
    { manual: true },
  );
  const queryRef = useRef(query);
  queryRef.current = query;
  const [refreshTick, setRefreshTick] = useState(0);

  /** 立即刷新一次进度 */
  const refresh = useCallback(() => setRefreshTick((tick) => tick + 1), []);

  useEffect(() => {
    if (!enabled || !baseId) {
      setProgressList([]);
      return undefined;
    }
    let timer: number | null = null;
    let disposed = false;

    /** 拉取进度并按活跃态决定是否继续轮询 */
    const poll = async (): Promise<void> => {
      try {
        const result = await queryRef.current({ data: { baseId } });
        if (disposed) return;
        const list = result?.data ?? [];
        setProgressList(list);
        if (!list.some(isActiveJob) && timer !== null) {
          window.clearInterval(timer);
          timer = null;
        }
      } catch {
        // info 单次失败不终止轮询
      }
    };

    void poll();
    timer = window.setInterval(() => void poll(), 1500);
    return () => {
      disposed = true;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [baseId, enabled, refreshTick]);

  const hasActive = progressList.some(isActiveJob);
  return { progressList, hasActive, refresh };
}

/** 单个知识项索引进度轮询 */
export function useKnowledgeItemProgress(
  baseId: number,
  itemId: string,
  enabled: boolean,
) {
  const [progress, setProgress] = useState<KnowledgeJobProgress | null>(null);
  const [, query] = useRequest<
    KnowledgeJobProgress | null,
    { baseId: number; itemId: string }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeItemProgress, method: 'post' },
    { manual: true },
  );
  const queryRef = useRef(query);
  queryRef.current = query;

  useEffect(() => {
    if (!enabled || !baseId || !itemId) {
      setProgress(null);
      return undefined;
    }
    let disposed = false;
    const poll = async (): Promise<void> => {
      try {
        const result = await queryRef.current({ data: { baseId, itemId } });
        if (!disposed) setProgress(result?.data ?? null);
      } catch {
        // info 静默失败，等待下一轮
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [baseId, itemId, enabled]);

  return { progress };
}
