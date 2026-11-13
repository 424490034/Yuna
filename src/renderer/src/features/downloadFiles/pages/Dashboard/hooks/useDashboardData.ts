import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryActivity, useQueryTransferStats } from '../../../../../apis/aria2/downloader';
import { useGetNatStatus } from '../../../../../apis/aria2/tracker';
import { useGetEngineStatus } from '../../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type {
  Aria2MonitorEventPayload,
  Aria2NatStatus,
} from '../../../../../../../main/utils/aria2/types/monitor';
import type { DownloadStatsSnapshot } from '../../Downloads/types';
import type { Aria2SpeedSample } from '../../../../../../../main/utils/aria2/types/monitor';

/** 引擎状态显示 */
export interface EngineDisplay {
  /** 是否在线 */
  online: boolean;
  /** 进程是否运行 */
  isRunning: boolean;
  /** RPC 是否就绪 */
  rpcReady: boolean;
  /** 版本 */
  version: string;
  /** RPC 端口 */
  port: number;
  /** 进程 PID */
  pid?: number;
  /** 失败原因 */
  reason: string;
}

/**
 * 仪表盘数据
 * 汇总速度采样、传输统计、引擎与 NAT 状态
 * @returns 仪表盘数据
 */
export const useDashboardData = () => {
  const [activityResult, fetchActivity] = useQueryActivity({ sampleLimit: 200 });
  const [transferResult, fetchTransfer] = useQueryTransferStats({});
  const [engineResult] = useGetEngineStatus();
  const [natResult, fetchNat] = useGetNatStatus();

  const [liveStats, setLiveStats] = useState<DownloadStatsSnapshot | null>(null);
  const [samples, setSamples] = useState<Aria2SpeedSample[]>([]);
  const [engineState, setEngineState] = useState<EngineDisplay | null>(null);
  const [natState, setNatState] = useState<Aria2NatStatus | null>(null);

  // 保存刷新函数引用
  const refreshRef = useRef({ fetchTransfer, fetchNat, fetchActivity });
  refreshRef.current = { fetchTransfer, fetchNat, fetchActivity };

  // 初始化采样
  useEffect(() => {
    if (activityResult.data?.samples) {
      setSamples(activityResult.data.samples.slice(-200));
    }
  }, [activityResult.data?.samples]);

  // 订阅监控事件
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as Aria2MonitorEventPayload | undefined;
        if (!payload) {
          return;
        }
        if (payload.type === 'stats-updated') {
          const stats = payload.data as DownloadStatsSnapshot;
          setLiveStats(stats);
          setSamples((prev) => [
            ...prev.slice(-199),
            {
              createTime: stats.createTime,
              downloadSpeed: stats.downloadSpeed,
              uploadSpeed: stats.uploadSpeed,
              activeCount: stats.activeCount,
            },
          ]);
        } else if (payload.type === 'engine-state') {
          const state = payload.data as {
            online: boolean;
            version: string;
            rpcPort: number;
            reason: string;
          };
          setEngineState({
            online: state.online,
            isRunning: state.online,
            rpcReady: state.online,
            version: state.version,
            port: state.rpcPort,
            reason: state.reason,
          });
        } else if (payload.type === 'nat-changed') {
          setNatState(payload.data as Aria2NatStatus);
        }
      },
    );

    return () => {
      unsubscribe?.();
    };
  }, []);

  // 定时刷新传输与 NAT
  useEffect(() => {
    const timer = setInterval(() => {
      void refreshRef.current.fetchTransfer({ data: {} });
      void refreshRef.current.fetchNat();
      void refreshRef.current.fetchActivity({ data: { sampleLimit: 200 } });
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  // 引擎显示
  const engine = useMemo<EngineDisplay>(() => {
    if (engineState) {
      return engineState;
    }
    const isRunning = Boolean(engineResult.data?.isRunning);
    const rpcReady = Boolean(engineResult.data?.rpcReady);
    return {
      online: rpcReady,
      isRunning,
      rpcReady,
      version: '',
      port: Number(engineResult.data?.port ?? 0),
      pid: engineResult.data?.pid,
      reason: isRunning ? '' : '引擎未运行',
    };
  }, [engineResult.data, engineState]);

  // NAT 显示
  const nat = useMemo<Aria2NatStatus | null>(() => {
    if (natState) {
      return natState;
    }
    return natResult.data ?? null;
  }, [natResult.data, natState]);

  const stats = useMemo<DownloadStatsSnapshot>(() => {
    if (liveStats) {
      return liveStats;
    }
    const latest = samples[samples.length - 1];
    return {
      downloadSpeed: latest?.downloadSpeed ?? 0,
      uploadSpeed: latest?.uploadSpeed ?? 0,
      activeCount: latest?.activeCount ?? 0,
      createTime: latest?.createTime ?? Date.now(),
    };
  }, [liveStats, samples]);

  return {
    samples,
    stats,
    transfer: transferResult.data,
    engine,
    nat,
    activityDays: activityResult.data?.days ?? [],
  };
};
