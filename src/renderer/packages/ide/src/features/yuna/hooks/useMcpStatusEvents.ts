/**
 * useMcpStatusEvents — MCP 连接状态实时事件订阅
 *
 * 数据源：nodeServer GET /mcp/status/events（SSE）。首帧为全量快照（整体替换本地映射），
 * 之后为增量状态事件（按 serverId upsert）。相较一次性 mcp:getStatuses 轮询，本 hook 让侧栏
 * MCP 状态点实时反映连接/重连/错误变化，无需手动刷新。
 *
 * 失败语义：SSE 通道失败仅 toast 一次（同一失败episode不重复打扰），并暴露 reconnect() 供重连；
 * 单个 server 连接失败可经 retryServer(serverId) 复用 /mcp/retry 端点重试。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { axiosInstance, getServePort } from '../../../config/setupAxios';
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

/** SSE 增量事件体（服务端 McpStatusStreamEvent） */
interface McpStatusStreamEvent {
  type: 'status';
  serverId: string;
  state: string;
  toolCount?: number;
  error?: string;
  toolMetrics?: McpToolCallMetrics;
}

/** SSE 首帧快照事件体（服务端 McpStatusSnapshotEvent） */
interface McpStatusSnapshotEvent {
  type: 'snapshot';
  servers: Array<Omit<McpStatusStreamEvent, 'type'>>;
}

type McpStatusStreamPayload = McpStatusStreamEvent | McpStatusSnapshotEvent;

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

/** SSE 端点绝对地址（页面由 vite dev / file:// 加载，需绝对路径） */
function buildStatusEventsUrl(): string {
  return `http://127.0.0.1:${getServePort()}/api/mcp/status/events`;
}

/** 解析单个 SSE data 块（非法 JSON 返回 null） */
function parseSseData(block: string): McpStatusStreamPayload | null {
  const dataLines: string[] = [];
  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) {
    return null;
  }
  try {
    return JSON.parse(dataLines.join('\n')) as McpStatusStreamPayload;
  } catch {
    return null;
  }
}

/**
 * useMcpStatusEvents — 订阅 MCP 连接状态 SSE 事件流
 *
 * @returns statuses 按 serverId 的实时状态映射；connected 通道是否已连接；
 *          reconnect 重建 SSE 连接；retryServer 复用 /mcp/retry 重试单个 server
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
      // info 重试失败由 SSE 事件流回推 error 态，此处静默避免双重提示
    } finally {
      retryingRef.current.delete(serverId);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const controller = new AbortController();
    let stopped = false;

    const applyEvent = (payload: McpStatusStreamPayload): void => {
      if (payload.type === 'snapshot') {
        // info 首帧快照：整体替换本地映射
        const next: Record<string, McpLiveServerStatus> = {};
        for (const item of payload.servers ?? []) {
          if (typeof item?.serverId === 'string' && item.serverId) {
            next[item.serverId] = toLiveStatus(item);
          }
        }
        setStatuses(next);
        return;
      }
      if (payload.type === 'status' && typeof payload.serverId === 'string' && payload.serverId) {
        // info 增量事件：按 serverId upsert
        setStatuses((prev) => ({ ...prev, [payload.serverId]: toLiveStatus(payload) }));
      }
    };

    void (async () => {
      try {
        const resp = await fetch(buildStatusEventsUrl(), {
          signal: controller.signal,
          headers: { Accept: 'text/event-stream' },
        });
        if (stopped) {
          return;
        }
        if (!resp.ok || !resp.body) {
          throw new Error(`mcp-status-events-http-${resp.status}`);
        }
        const contentType = resp.headers.get('content-type') ?? '';
        if (!contentType.includes('text/event-stream')) {
          // info 非 SSE 响应（异常注册路径）：视为通道失败
          throw new Error('mcp-status-events-not-sse');
        }
        setConnected(true);
        toastedRef.current = false;
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const dispatch = (block: string): void => {
          const payload = parseSseData(block);
          if (payload) {
            applyEvent(payload);
          }
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          // info 事件块以空行（\n\n）分隔；最后一块可能不完整留在缓冲
          let sep = buffer.indexOf('\n\n');
          while (sep >= 0) {
            dispatch(buffer.slice(0, sep));
            buffer = buffer.slice(sep + 2);
            sep = buffer.indexOf('\n\n');
          }
        }
        if (buffer.trim()) {
          dispatch(buffer);
        }
      } catch (_err) {
        // info 主动中止（卸载/reconnect）不提示
        if (stopped || controller.signal.aborted) {
          return;
        }
        // info 通道失败：仅 toast 一次，避免流式重试反复打扰
        if (!toastedRef.current) {
          toastedRef.current = true;
          message.error('MCP 状态连接失败，可点击重试');
        }
      } finally {
        if (!stopped) {
          setConnected(false);
        }
      }
    })();

    return () => {
      stopped = true;
      controller.abort();
    };
  }, [tick]);

  return { statuses, connected, reconnect, retryServer };
}
