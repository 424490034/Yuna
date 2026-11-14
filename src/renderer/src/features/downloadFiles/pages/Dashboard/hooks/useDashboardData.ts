import { t } from '../../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useQueryActivity,
  useQueryTransferStats,
  type QueryActivityResponse,
  type QueryTransferStatsResponse,
} from '../../../../../apis/aria2/downloader';
import { useGetNatStatus } from '../../../../../apis/aria2/tracker';
import { useGetEngineStatus } from '../../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import type {
  Aria2MonitorEventPayload,
  Aria2NatStatus,
} from '../../../../../../../main/utils/aria2/types/monitor';
import type { DownloadStatsSnapshot } from '../../Downloads/types';
import type { Aria2SpeedSample } from '../../../../../../../main/utils/aria2/types/monitor';

/** 仪表盘数据状态 */
export type DashboardLoadState =
  | 'loading'
  | 'ready'
  | 'stale'
  | 'unavailable';

/** 活动磁贴数据 */
export interface ActivityTileData {
  /** 加载状态 */
  state: DashboardLoadState;
  /** 最近一次成功快照 */
  snapshot: QueryActivityResponse | null;
  /** 重试 */
  retry: () => void;
}

/** 传输磁贴数据 */
export interface TransferTileData {
  /** 加载状态 */
  state: DashboardLoadState;
  /** 最近一次成功快照 */
  snapshot: QueryTransferStatsResponse | null;
  /** 重试 */
  retry: () => void;
}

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

/** 活动与传输事件刷新节流间隔 */
const EVENT_REFRESH_THROTTLE_MS = 2000;
/** 活动查询参数 */
const ACTIVITY_REQUEST = { sampleLimit: 200, dayCount: 371 };

/**
 * 获取本地当天区间
 * @returns 起止时间
 */
const getLocalDayBounds = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { dayStartMs: start.getTime(), dayEndMs: end.getTime() };
};

/**
 * 根据请求结果推导加载状态
 * @param hasData 是否有数据
 * @param loading 是否加载中
 * @param hasError 是否失败
 * @returns 状态
 */
const resolveLoadState = (
  hasData: boolean,
  loading: boolean,
  hasError: boolean,
): DashboardLoadState => {
  if (hasError) {
    return hasData ? 'stale' : 'unavailable';
  }
  if (loading && !hasData) {
    return 'loading';
  }
  return hasData ? 'ready' : 'loading';
};

/**
 * 仪表盘数据
 * 汇总速度采样、传输统计、引擎与 NAT 状态
 * @returns 仪表盘数据
 */
export const useDashboardData = () => {
  const [activityResult, fetchActivity] = useQueryActivity(ACTIVITY_REQUEST);
  const [transferResult, fetchTransfer] = useQueryTransferStats({});
  const [engineResult] = useGetEngineStatus();
  const [natResult, fetchNat] = useGetNatStatus();

  const [liveStats, setLiveStats] = useState<DownloadStatsSnapshot | null>(null);
  const [samples, setSamples] = useState<Aria2SpeedSample[]>([]);
  const [engineState, setEngineState] = useState<EngineDisplay | null>(null);
  const [natState, setNatState] = useState<Aria2NatStatus | null>(null);
  const [lastActivity, setLastActivity] =
    useState<QueryActivityResponse | null>(null);
  const [lastTransfer, setLastTransfer] =
    useState<QueryTransferStatsResponse | null>(null);

  const lastActivityFetchRef = useRef(0);
  const lastTransferFetchRef = useRef(0);

  // 保存刷新函数引用
  const refreshRef = useRef({ fetchTransfer, fetchNat, fetchActivity });
  refreshRef.current = { fetchTransfer, fetchNat, fetchActivity };

  // 记录最近一次成功快照
  useEffect(() => {
    if (activityResult.data) {
      setLastActivity(activityResult.data);
    }
  }, [activityResult.data]);

  useEffect(() => {
    if (transferResult.data) {
      setLastTransfer(transferResult.data);
    }
  }, [transferResult.data]);

  // 初始化采样
  useEffect(() => {
    if (activityResult.data?.samples) {
      setSamples(activityResult.data.samples.slice(-200));
    }
  }, [activityResult.data?.samples]);

  /**
   * 刷新活动数据
   */
  const retryActivity = useCallback(() => {
    lastActivityFetchRef.current = Date.now();
    void refreshRef.current
      .fetchActivity({ data: ACTIVITY_REQUEST })
      .catch(() => {});
  }, []);

  /**
   * 刷新传输数据
   */
  const retryTransfer = useCallback(() => {
    lastTransferFetchRef.current = Date.now();
    void refreshRef.current
      .fetchTransfer({ data: getLocalDayBounds() })
      .catch(() => {});
  }, []);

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
        } else if (payload.type === 'activity-updated') {
          const now = Date.now();
          if (now - lastActivityFetchRef.current < EVENT_REFRESH_THROTTLE_MS) {
            return;
          }
          lastActivityFetchRef.current = now;
          void refreshRef.current
            .fetchActivity({ data: ACTIVITY_REQUEST })
            .catch(() => {});
        } else if (payload.type === 'transfer-stats-updated') {
          const now = Date.now();
          if (now - lastTransferFetchRef.current < EVENT_REFRESH_THROTTLE_MS) {
            return;
          }
          lastTransferFetchRef.current = now;
          void refreshRef.current
            .fetchTransfer({ data: getLocalDayBounds() })
            .catch(() => {});
        }
      },
    );

    return () => {
      unsubscribe?.();
    };
  }, []);

  // 定时刷新传输、活动与 NAT
  useEffect(() => {
    const timer = setInterval(() => {
      void refreshRef.current
        .fetchTransfer({ data: getLocalDayBounds() })
        .catch(() => {});
      void refreshRef.current.fetchNat();
      void refreshRef.current
        .fetchActivity({ data: ACTIVITY_REQUEST })
        .catch(() => {});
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
      reason: isRunning ? '' : t("Engine not running"),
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

  const activitySnapshot = activityResult.data ?? lastActivity;
  const transferSnapshot = transferResult.data ?? lastTransfer;

  const activity = useMemo<ActivityTileData>(
    () => ({
      state: resolveLoadState(
        activitySnapshot !== null,
        Boolean(activityResult.loading),
        Boolean(activityResult.error),
      ),
      snapshot: activitySnapshot,
      retry: retryActivity,
    }),
    [
      activityResult.error,
      activityResult.loading,
      activitySnapshot,
      retryActivity,
    ],
  );

  const transfer = useMemo<TransferTileData>(
    () => ({
      state: resolveLoadState(
        transferSnapshot !== null,
        Boolean(transferResult.loading),
        Boolean(transferResult.error),
      ),
      snapshot: transferSnapshot,
      retry: retryTransfer,
    }),
    [
      retryTransfer,
      transferResult.error,
      transferResult.loading,
      transferSnapshot,
    ],
  );

  return {
    samples,
    stats,
    transfer,
    engine,
    nat,
    activity,
  };
};
