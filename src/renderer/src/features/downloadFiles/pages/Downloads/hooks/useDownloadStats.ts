import { useEffect, useMemo, useState } from 'react';
import { useGetGlobalStats } from '../../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type { Aria2MonitorEventPayload } from '../../../../../../../main/utils/aria2/types/monitor';
import type { DownloadStatsSnapshot } from '../types';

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
  const stats = useMemo<DownloadStatsSnapshot>(() => {
    if (liveStats) {
      return liveStats;
    }
    const snapshot = snapshotResult.data;
    return {
      downloadSpeed: Number(snapshot?.downloadSpeed ?? 0),
      uploadSpeed: Number(snapshot?.uploadSpeed ?? 0),
      activeCount: Number(snapshot?.numActive ?? 0),
      createTime: Date.now(),
    };
  }, [liveStats, snapshotResult.data]);

  return stats;
};
