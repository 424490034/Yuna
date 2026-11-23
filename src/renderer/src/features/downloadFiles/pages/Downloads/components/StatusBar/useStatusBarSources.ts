import { useEffect, useMemo, useState } from 'react';
import { t } from '../../../../i18n';
import { useLoadConfig } from '../../../../../../apis/aria2/app';
import { useGetGlobalStats } from '../../../../../../apis/aria2/config';
import { IpcMainKey } from '../../../../../../consts/ipcRenderer';
import { NodeIPCServerUrl } from '../../../../../../consts/request';
import { useRequest } from '../../../../../../hooks/useRequest';
import type {
  EngineBadgeDetail,
  EngineBadgeStatus,
  NatBadgeStatus,
  StatusBarSources,
} from './types';

/** 引擎状态最小结构 */
interface EngineStatusData {
  /** 引擎进程是否运行 */
  isRunning?: boolean;
  /** RPC 是否就绪 */
  rpcReady?: boolean;
  /** 进程 PID */
  pid?: number;
  /** RPC 端口 */
  port?: number;
  /** 引擎版本 */
  version?: string;
  /** 失败原因 */
  reason?: string;
}

/** NAT 状态最小结构 */
interface NatStatusData {
  /** 是否启用 */
  enabled?: boolean;
  /** 客户端是否激活 */
  clientActive?: boolean;
  /** 端口映射 */
  mappings?: Array<{ mapped?: boolean }>;
  /** 最近一次错误 */
  lastError?: string;
}

/** 监控事件最小结构 */
interface MonitorEventPayload {
  /** 事件类型 */
  type?: string;
  /** 事件数据 */
  data?: unknown;
}

/** 引擎事件数据 */
interface EngineEventData {
  /** 引擎是否在线 */
  online?: boolean;
  /** 引擎版本 */
  version?: string;
  /** RPC 端口 */
  rpcPort?: number;
  /** 失败原因 */
  reason?: string;
}

/** 统计事件数据 */
interface StatsEventData {
  /** 下载速度 */
  downloadSpeed?: number;
  /** 上传速度 */
  uploadSpeed?: number;
}

/**
 * 将配置值解析为数字
 * @param value 原始值
 * @returns 数字或 null
 */
const toNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * 解析引擎徽标状态
 * @param data 引擎状态
 * @returns 徽标状态
 */
const toEngineStatus = (
  data: EngineStatusData | null,
): EngineBadgeStatus => {
  if (!data) {
    return 'unknown';
  }
  if (!data.isRunning) {
    return 'offline';
  }
  return data.rpcReady ? 'ready' : 'starting';
};

/**
 * 构建引擎徽标详情
 * @param data 引擎状态
 * @returns 引擎详情
 */
const toEngineDetail = (
  data: EngineStatusData | null,
): EngineBadgeDetail => {
  const isRunning = Boolean(data?.isRunning);
  const rpcReady = Boolean(data?.rpcReady);
  return {
    online: rpcReady,
    isRunning,
    rpcReady,
    version: data?.version ?? '',
    port: data?.port ?? 0,
    pid: data?.pid,
    reason: data?.reason ?? (isRunning ? '' : t('Engine not running')),
  };
};

/**
 * 解析 NAT 徽标状态
 * @param data NAT 状态
 * @returns 徽标状态
 */
const toNatStatus = (data: NatStatusData | null): NatBadgeStatus => {
  if (!data) {
    return 'unknown';
  }
  if (data.enabled === false) {
    return 'disabled';
  }
  if (data.lastError) {
    return 'error';
  }
  const mappings = data.mappings ?? [];
  if (mappings.length > 0 && mappings.every((item) => item.mapped)) {
    return 'mapped';
  }
  return data.clientActive ? 'connecting' : 'pending';
};

/**
 * 汇聚状态栏数据源
 * 缺失数据返回 null，由展示层显示未知
 * @returns 状态栏数据源
 */
export const useStatusBarSources = (): StatusBarSources => {
  const [configResult, fetchConfig] = useLoadConfig(true);
  const [statsResult, fetchStats] = useGetGlobalStats();
  const [engine, setEngine] = useState<EngineStatusData | null>(null);
  const [nat, setNat] = useState<NatStatusData | null>(null);
  const [stats, setStats] = useState<StatsEventData | null>(null);
  const [engineResult, fetchEngine] = useRequest<EngineStatusData, null>(
    { url: NodeIPCServerUrl.Aria2GetEngineStatus, method: 'post' },
    { manual: true },
  );
  const [natResult, fetchNat] = useRequest<NatStatusData, null>(
    { url: NodeIPCServerUrl.Aria2GetNatStatus, method: 'post' },
    { manual: true },
  );

  // 初始快照与窗口聚焦校准
  useEffect(() => {
    const refresh = () => {
      void fetchEngine()
        .then((response) => {
          if (response?.data) {
            setEngine(response.data);
          }
        })
        .catch(() => undefined);
      void fetchNat()
        .then((response) => {
          if (response?.data) {
            setNat(response.data);
          }
        })
        .catch(() => undefined);
      void fetchConfig().catch(() => undefined);
      void fetchStats().catch(() => undefined);
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
    };
  }, [fetchConfig, fetchEngine, fetchNat, fetchStats]);

  // 订阅引擎、NAT 与速度事件
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as MonitorEventPayload | undefined;
        if (!payload) {
          return;
        }
        if (payload.type === 'engine-state') {
          const data = payload.data as EngineEventData | undefined;
          setEngine({
            isRunning: data?.online === true,
            rpcReady: data?.online === true,
            version: data?.version,
            port: data?.rpcPort,
            reason: data?.reason,
          });
        }
        if (payload.type === 'nat-changed') {
          setNat(payload.data as NatStatusData);
        }
        if (payload.type === 'stats-updated') {
          setStats(payload.data as StatsEventData);
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  return useMemo<StatusBarSources>(() => {
    const liveStats = stats ?? statsResult.data;
    const config = configResult.data;
    const engineData = engine ?? engineResult.data ?? null;
    return {
      downloadLimit: config
        ? toNumber(config.maxOverallDownloadLimit)
        : null,
      uploadLimit: config ? toNumber(config.maxOverallUploadLimit) : null,
      downloadSpeed: liveStats
        ? toNumber(liveStats.downloadSpeed)
        : null,
      uploadSpeed: liveStats ? toNumber(liveStats.uploadSpeed) : null,
      engine: toEngineStatus(engineData),
      engineDetail: toEngineDetail(engineData),
      nat: toNatStatus(nat ?? natResult.data ?? null),
    };
  }, [
    configResult.data,
    engine,
    engineResult.data,
    nat,
    natResult.data,
    stats,
    statsResult.data,
  ]);
};
