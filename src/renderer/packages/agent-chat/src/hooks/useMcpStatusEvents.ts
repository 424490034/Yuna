/**
 * useMcpStatusEvents — MCP 连接状态实时事件订阅
 *
 * 数据源：主进程 IPC 广播（IpcMainKey.McpStatusChanged）。挂载先 invoke 拉取全量快照
 * （整体替换本地映射），之后接收增量状态事件（按 serverId upsert）。相较一次性
 * mcp:getStatuses 轮询，本 hook 让侧栏 MCP 状态点实时反映连接/重连/错误变化。
 *
 * 使用 IPC 而非 HTTP SSE：避免每个窗口常驻一条长连接占满 Chromium 同口径 6 连接上限，
 * 导致同域其他接口请求排队饿死（表现为整片接口 canceled）。
 *
 * 失败语义：通道不可用视为未连接，暴露 reconnect() 供重连；
 * 单个 server 连接失败可经 retryServer(serverId) 复用 /mcp/retry 端点重试。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { IpcMainKey } from '../vendor/main/consts';
import type { McpToolCallMetrics } from '../types/mcpTypes';

/** MCP 连接状态（IDE 侧归一化后的展示态，与 McpServerStatus['status'] 兼容子集） */
export type McpLiveStatus = 'connected' | 'connecting' | 'error' | 'stopped' | 'disconnected';

/** 单个 server 的实时状态 */
export interface McpLiveServerStatus {
  /** 归一化展示态 */
  status: McpLiveStatus;
  /** 工具数量 */
  toolCount: number;
  /** 错误信息（error 态携带） */
  error?: string;
  /** 工具调用指标（无调用数据时不出现） */
  toolMetrics?: McpToolCallMetrics;
}

/** 增量事件体（主进程广播载荷） */
interface McpStatusStreamEvent {
  type: 'status';
  serverId: string;
  state: string;
  toolCount?: number;
  error?: string;
  toolMetrics?: McpToolCallMetrics;
}

/** 首帧快照事件体（主进程快照查询返回） */
interface McpStatusSnapshotEvent {
  type: 'snapshot';
  servers: Array<Omit<McpStatusStreamEvent, 'type'>>;
}

/** 归一化宿主指标（字段缺失或类型异常时返回 undefined，旧状态保持兼容） */
function normalizeToolMetrics(raw: unknown): McpToolCallMetrics | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  // info 以最小计数三元组作为有效性判定，缺失视为旧状态不下发指标
  const metrics = raw as Partial<McpToolCallMetrics>;
  if (
    typeof metrics.successCount !== 'number' ||
    typeof metrics.failureCount !== 'number' ||
    typeof metrics.totalCount !== 'number'
  ) {
    return undefined;
  }
  return {
    successCount: metrics.successCount,
    failureCount: metrics.failureCount,
    totalCount: metrics.totalCount,
    ...(typeof metrics.lastDurationMs === 'number' ? { lastDurationMs: metrics.lastDurationMs } : {}),
    ...(typeof metrics.averageDurationMs === 'number' ? { averageDurationMs: metrics.averageDurationMs } : {}),
    ...(typeof metrics.lastError === 'string' && metrics.lastError ? { lastError: metrics.lastError } : {}),
    ...(typeof metrics.lastErrorAt === 'number' ? { lastErrorAt: metrics.lastErrorAt } : {}),
  };
}
/** 宿主运行时态 → IDE 展示态（reconnecting 归一 connecting；crashed/pending-trust 归一 error） */
function normalizeStatus(state: string): McpLiveStatus {
  if (state === 'connected') return 'connected';
  if (state === 'connecting' || state === 'reconnecting') return 'connecting';
  if (state === 'error' || state === 'crashed' || state === 'pending-trust') return 'error';
  if (state === 'stopped') return 'stopped';
  return 'disconnected';
}

/** 事件项 → 归一化实时状态 */
function toLiveStatus(item: {
  state: string;
  toolCount?: number;
  error?: string;
  toolMetrics?: unknown;
}): McpLiveServerStatus {
  // info 指标可选：旧服务端不下发时保持 undefined
  const toolMetrics = normalizeToolMetrics(item.toolMetrics);
  return {
    status: normalizeStatus(item.state),
    toolCount: item.toolCount ?? 0,
    ...(item.error ? { error: item.error } : {}),
    ...(toolMetrics ? { toolMetrics } : {}),
  };
}

/** 快照事件 → 状态映射（整体替换语义） */
function snapshotToStatuses(payload: McpStatusSnapshotEvent): Record<string, McpLiveServerStatus> {
  const next: Record<string, McpLiveServerStatus> = {};
  for (const item of payload.servers ?? []) {
    if (typeof item?.serverId === 'string' && item.serverId) {
      next[item.serverId] = toLiveStatus(item);
    }
  }
  return next;
}

/**
 * useMcpStatusEvents — 订阅 MCP 连接状态 IPC 事件流
 *
 * @returns statuses 按 serverId 的实时状态映射；connected 通道是否已连接；
 *          reconnect 重新拉取快照并重连；retryServer 复用 /mcp/retry 重试单个 server
 */
export function useMcpStatusEvents(): {
  statuses: Record<string, McpLiveServerStatus>;
  connected: boolean;
  reconnect: () => void;
  retryServer: (serverId: string) => Promise<void>;
} {
  const [statuses, setStatuses] = useState<Record<string, McpLiveServerStatus>>({});
  const [connected, setConnected] = useState(false);
  // info 重建序号：reconnect() 递增触发重连（幂等可重入）
  const [tick, setTick] = useState(0);
  // info 失败已 toast 标记：同一连接 episode 内失败仅提示一次
  const toastedRef = useRef(false);
  // info 重试进行中集合：防重复点击触发并发 /mcp/retry
  const retryingRef = useRef<Set<string>>(new Set());

  const reconnect = useCallback(() => {
    setTick((t) => t + 1);
  }, []);

  const retryServer = useCallback(async (serverId: string): Promise<void> => {
    if (!serverId || retryingRef.current.has(serverId)) {
      return;
    }
    retryingRef.current.add(serverId);
    try {
      await axiosInstance.post('/mcp/retry', { serverId });
    } catch {
      // info 重试失败由状态事件流回推 error 态，此处静默避免双重提示
    } finally {
      retryingRef.current.delete(serverId);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) {
      return undefined;
    }
    let stopped = false;

    /** 增量事件：按 serverId upsert */
    const applyStatus = (payload: McpStatusStreamEvent): void => {
      if (typeof payload?.serverId !== 'string' || !payload.serverId) {
        return;
      }
      setStatuses((prev) => ({ ...prev, [payload.serverId]: toLiveStatus(payload) }));
    };

    // info 订阅增量广播
    const unsubscribe = ipc.on(IpcMainKey.McpStatusChanged, (payload: unknown) => {
      const event = payload as McpStatusStreamEvent;
      if (event?.type === 'status') {
        applyStatus(event);
      }
    });

    // info 拉取全量快照，消除订阅前的首帧竞态
    void ipc
      .invokeMessage(IpcMainKey.McpStatusSnapshot)
      .then((payload: unknown) => {
        if (stopped) {
          return;
        }
        const snapshot = payload as McpStatusSnapshotEvent | null;
        if (snapshot?.type === 'snapshot') {
          setStatuses(snapshotToStatuses(snapshot));
          setConnected(true);
          toastedRef.current = false;
        }
      })
      .catch(() => {
        if (stopped) {
          return;
        }
        setConnected(false);
        // info 通道失败：仅 toast 一次，避免反复打扰
        if (!toastedRef.current) {
          toastedRef.current = true;
          message.error('MCP 状态连接失败，可点击重试');
        }
      });

    return () => {
      stopped = true;
      unsubscribe?.();
      setConnected(false);
    };
  }, [tick]);

  return { statuses, connected, reconnect, retryServer };
}
