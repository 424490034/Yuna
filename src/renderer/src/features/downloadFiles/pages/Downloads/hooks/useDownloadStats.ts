import { useEffect, useMemo, useState } from 'react';
import { useGetGlobalStats } from '../../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type { Aria2MonitorEventPayload } from '../../../../../../../main/utils/aria2/types/monitor';
import type { DownloadStatsSnapshot } from '../types';

/**
 * 下载全局统计结果
 * 在统计快照基础上补充加载、错误与空态标记
 */
export interface DownloadStatsResult extends DownloadStatsSnapshot {
  /** 快照是否加载中 */
  loading: boolean;
  /** 快照错误文案 */
  error: string;
  /** 是否尚无任何快照数据 */
  empty: boolean;
}

/**
 * 下载全局统计
 * 初次读取接口快照，随后由监控事件实时更新
 * @returns 速度与活跃任务数
 */
export const useDownloadStats = () => {
  // 实时统计
  const [liveStats, setLiveStats] = useState<DownloadStatsSnapshot | null>(null);
  // 接口快照
  const [snapshotResult] = useGetGlobalStats();

  // 订阅统计事件
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as Aria2MonitorEventPayload | undefined;
        if (!payload || payload.type !== 'stats-updated') {
          return;
        }
        setLiveStats(payload.data as DownloadStatsSnapshot);
      },
    );

    return () => {
      unsubscribe?.();
    };
  }, []);

  // 汇总统计
  const stats = useMemo<DownloadStatsResult>(() => {
    const snapshot = snapshotResult.data;
    const base: DownloadStatsSnapshot = liveStats ?? {
      downloadSpeed: Number(snapshot?.downloadSpeed ?? 0),
      uploadSpeed: Number(snapshot?.uploadSpeed ?? 0),
      activeCount: Number(snapshot?.numActive ?? 0),
      createTime: Date.now(),
    };
    return {
      ...base,
      loading: Boolean(snapshotResult.loading) && !liveStats,
      error: snapshotResult.error
        ? snapshotResult.error instanceof Error
          ? snapshotResult.error.message
          : String(snapshotResult.error)
        : '',
      empty: !liveStats && snapshotsEmpty(snapshot),
    };
  }, [
    liveStats,
    snapshotResult.data,
    snapshotResult.error,
    snapshotResult.loading,
  ]);

  return stats;
};

/**
 * 判断接口统计是否为空
 * @param snapshot 接口统计
 * @returns 是否为空
 */
const snapshotsEmpty = (
  snapshot: { downloadSpeed?: unknown; uploadSpeed?: unknown; numActive?: unknown } | undefined,
): boolean =>
  !snapshot ||
  (Number(snapshot.downloadSpeed ?? 0) === 0 &&
    Number(snapshot.uploadSpeed ?? 0) === 0 &&
    Number(snapshot.numActive ?? 0) === 0);
