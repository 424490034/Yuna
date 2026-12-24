// info 知识库索引任务进度 Hook（主进程进度事件驱动 + 30s 兜底轮询）
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { IpcMainKey } from '../vendor/main/consts';
import { useEventDrivenRefresh } from '../hooks/useEventDrivenRefresh';
import type { KnowledgeJobProgress } from './knowledgeTypes';

/** 兼容旧式 `{ code, data }` 响应信封 */
type ProgressEnvelope<T> = { code: number; data: T };

/** 兜底轮询间隔（毫秒）：状态/进度事件到达即时刷新，轮询仅兜底丢事件 */
const PROGRESS_FALLBACK_MS = 30_000;

/** 任务是否仍在进行中 */
function isActiveJob(job: KnowledgeJobProgress): boolean {
  return (
    job.progress < 100 && job.status !== 'failed' && job.status !== 'cancelled'
  );
}

/** 解包进度响应：同时兼容直接返回数据与旧式响应信封 */
function unwrapProgressPayload<T>(payload: unknown): T | undefined {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const record = payload as { code?: unknown; data?: unknown };
    if (typeof record.code === 'number' && Object.prototype.hasOwnProperty.call(record, 'data')) {
      return record.data as T;
    }
  }
  return payload as T | undefined;
}

/** 归一化知识库进度列表，异常结构回退空数组 */
export function normalizeProgressList(payload: unknown): KnowledgeJobProgress[] {
  const unwrapped = unwrapProgressPayload<KnowledgeJobProgress[]>(payload);
  return Array.isArray(unwrapped) ? unwrapped : [];
}

/** 归一化单个知识项进度，异常结构回退 null */
export function normalizeProgressItem(payload: unknown): KnowledgeJobProgress | null {
  const unwrapped = unwrapProgressPayload<KnowledgeJobProgress | null>(payload);
  return unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped) ? unwrapped : null;
}

/** 订阅主进程知识库进度事件（按知识库/知识项过滤后合帧回调） */
export function subscribeKnowledgeProgress(
  filter: { baseId: number; itemId?: string },
  onChange: () => void,
): () => void {
  const listener = (payload: unknown): void => {
    const event = payload as { baseId?: unknown; itemId?: unknown } | undefined;
    if (event?.baseId !== filter.baseId) {
      return;
    }
    if (filter.itemId !== undefined && event.itemId !== filter.itemId) {
      return;
    }
    onChange();
  };
  const unsubscribe = window.electron?.ipcRenderer.on(
    IpcMainKey.KnowledgeProgressChanged,
    listener,
  );
  return () => unsubscribe?.();
}

/** 知识库级任务进度（事件驱动 + 兜底轮询） */
export function useKnowledgeProgress(baseId: number, enabled: boolean) {
  const [progressList, setProgressList] = useState<KnowledgeJobProgress[]>([]);
  const [, query] = useRequest<
    KnowledgeJobProgress[] | ProgressEnvelope<KnowledgeJobProgress[]>,
    { baseId: number }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeProgress, method: 'post' },
    { manual: true },
  );
  const queryRef = useRef(query);
  queryRef.current = query;
  const [refreshTick, setRefreshTick] = useState(0);

  /** 立即刷新一次进度 */
  const refresh = useCallback(() => setRefreshTick((tick) => tick + 1), []);

  /** 拉取一次知识库进度 */
  const poll = useCallback(async () => {
    try {
      const result = await queryRef.current({ data: { baseId } });
      setProgressList(normalizeProgressList(result?.data));
    } catch {
      // info 单次失败静默，等待下一次事件或兜底轮询
    }
  }, [baseId]);

  /** 进度事件订阅（baseId 变化时由 sourceKey 重建） */
  const subscribe = useCallback(
    (onChange: () => void) => subscribeKnowledgeProgress({ baseId }, onChange),
    [baseId],
  );

  useEventDrivenRefresh({
    enabled: enabled && baseId > 0,
    fallbackMs: PROGRESS_FALLBACK_MS,
    sourceKey: `${baseId}:${refreshTick}`,
    refresh: poll,
    subscribe,
  });

  // info 禁用或无知识库时清空列表，避免展示上一个知识库的残留进度
  useEffect(() => {
    if (!enabled || !baseId) {
      setProgressList([]);
    }
  }, [baseId, enabled]);

  const hasActive = progressList.some(isActiveJob);
  return { progressList, hasActive, refresh };
}

/** 单个知识项索引进度（事件驱动 + 兜底轮询） */
export function useKnowledgeItemProgress(
  baseId: number,
  itemId: string,
  enabled: boolean,
) {
  const [progress, setProgress] = useState<KnowledgeJobProgress | null>(null);
  const [, query] = useRequest<
    KnowledgeJobProgress | null | ProgressEnvelope<KnowledgeJobProgress | null>,
    { baseId: number; itemId: string }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeItemProgress, method: 'post' },
    { manual: true },
  );
  const queryRef = useRef(query);
  queryRef.current = query;

  /** 拉取一次知识项进度 */
  const poll = useCallback(async () => {
    try {
      const result = await queryRef.current({ data: { baseId, itemId } });
      setProgress(normalizeProgressItem(result?.data));
    } catch {
      // info 单次失败静默，等待下一次事件或兜底轮询
    }
  }, [baseId, itemId]);

  /** 知识项进度事件订阅 */
  const subscribe = useCallback(
    (onChange: () => void) => subscribeKnowledgeProgress({ baseId, itemId }, onChange),
    [baseId, itemId],
  );

  useEventDrivenRefresh({
    enabled: enabled && baseId > 0 && itemId.length > 0,
    fallbackMs: PROGRESS_FALLBACK_MS,
    sourceKey: `${baseId}:${itemId}`,
    refresh: poll,
    subscribe,
  });

  // info 禁用或目标缺失时清空进度
  useEffect(() => {
    if (!enabled || !baseId || !itemId) {
      setProgress(null);
    }
  }, [baseId, enabled, itemId]);

  return { progress };
}
