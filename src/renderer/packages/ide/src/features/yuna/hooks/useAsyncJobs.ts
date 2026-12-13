/** useAsyncJobs — 后台任务快照轮询、取消状态与操作提示。 */

import { useCallback, useEffect, useState } from 'react';
import { useAsyncJobSnapshot, useCancelAsyncJob } from '../apis/asyncJobs';
import { useI18n } from '../i18n';
import type { AsyncJobSnapshot } from '../types/asyncJobTypes';

/** 兜底轮询间隔（毫秒）：状态迁移走事件即时刷新，轮询仅兜底丢帧/无事件通道 */
const REFRESH_INTERVAL_MS = 30_000;
/** 实时跟随轮询间隔（毫秒）：仅在跟随开关开启且有运行中任务时使用 */
const FOLLOW_INTERVAL_MS = 3_000;

/** 后台任务快照 hook（active=false 时不轮询；threadId 提供时仅读取该会话任务） */
export function useAsyncJobs(active: boolean, threadId?: string | null, followLive = false) {
  const { t } = useI18n();
  /** 任务快照列表 */
  const [jobs, setJobs] = useState<AsyncJobSnapshot[]>([]);
  /** 是否正在加载 */
  const [loading, setLoading] = useState(false);
  /** 错误文案 */
  const [error, setError] = useState<string | null>(null);
  /** 操作提示（取消不支持等） */
  const [notice, setNotice] = useState<string | null>(null);
  /** 取消中的任务 id */
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  /** 会话归属键（空串不传，避免全局列表被误裁剪） */
  const ownerThreadId = threadId?.trim() || undefined;
  /** 快照请求器 */
  const [, snapshotRequest] = useAsyncJobSnapshot();
  /** 取消请求器 */
  const [, cancelRequest] = useCancelAsyncJob();

  /** 拉取一次快照 */
  const refresh = useCallback(
    async (showLoading = false) => {
      if (showLoading) {
        setLoading(true);
        setNotice(null);
      }
      try {
        const response = await snapshotRequest({
          data: {
            action: 'snapshot',
            ...(ownerThreadId ? { threadId: ownerThreadId } : {}),
          },
        });
        const data = response?.data;
        if (!data?.ok) {
          setError(data?.error ?? '后台任务不可用');
          setJobs([]);
          return;
        }
        setJobs(data.jobs ?? []);
        setError(null);
      } catch {
        setError('后台任务不可用');
        setJobs([]);
      } finally {
        if (showLoading) {
          setLoading(false);
        }
      }
    },
    [snapshotRequest, ownerThreadId],
  );

  /** 取消任务并刷新列表；worker 作业返回不支持提示 */
  const cancel = useCallback(
    async (jobId: string) => {
      setBusyJobId(jobId);
      setNotice(null);
      try {
        const response = await cancelRequest({
          data: {
            action: 'cancel',
            jobId,
            ...(ownerThreadId ? { threadId: ownerThreadId } : {}),
          },
        });
        const data = response?.data;
        if (data?.unsupported) {
          setNotice(t('agent.asyncJobs.cancelUnsupported'));
          return;
        }
        if (data?.ok === false) {
          setNotice(data.error ?? t('agent.asyncJobs.cancelFailed'));
          return;
        }
        await refresh(false);
      } catch {
        setNotice(t('agent.asyncJobs.cancelFailed'));
      } finally {
        setBusyJobId(null);
      }
    },
    [cancelRequest, refresh, t, ownerThreadId],
  );

  useEffect(() => {
    if (!active) {
      return;
    }
    void refresh(true);
    // 实时跟随时缩短轮询间隔，其余场景走兜底轮询
    const intervalMs = followLive ? FOLLOW_INTERVAL_MS : REFRESH_INTERVAL_MS;
    const timer = setInterval(() => void refresh(false), intervalMs);
    const unsubscribe = window.yunaShell?.subscribeChat?.((raw: unknown) => {
      const payload = raw as { type?: string };
      if (payload.type === 'async_job_update') {
        void refresh(false);
      }
    });
    return () => {
      clearInterval(timer);
      unsubscribe?.();
    };
  }, [active, refresh, followLive]);

  return { jobs, loading, error, notice, busyJobId, refresh, cancel };
}
