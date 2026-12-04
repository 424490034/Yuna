// info MCP 连接状态 SSE 事件端点（/mcp/status/events，GET）
// info 首帧推送全量运行时快照，之后经 McpClientRuntime.onStatusChanged 推送增量状态事件
import type { Request, Response } from 'express';
import { McpClientRuntime } from '../../../aiRuntime/mcp/McpClientRuntime';
import type { McpServerRuntimeInfo, McpStatusEvent } from '../../../aiRuntime/mcp/types';

// info 增量状态事件（带 type 判别，客户端据此 upsert 单个 server 状态）
interface McpStatusStreamEvent extends McpStatusEvent {
  type: 'status';
}

// info 首帧全量快照事件（servers 为各 server 当前状态，客户端整体替换本地映射）
interface McpStatusSnapshotEvent {
  type: 'snapshot';
  servers: McpStatusEvent[];
}

type McpStatusStreamPayload = McpStatusStreamEvent | McpStatusSnapshotEvent;

// info 构造单个 server 的状态事件体（SSE 增量与快照共用）
function buildStatusEvent(serverId: string, info: McpServerRuntimeInfo): McpStatusEvent {
  return {
    serverId,
    state: info.status,
    toolCount: info.toolCount ?? 0,
    ...(info.error ? { error: info.error } : {}),
    // info 工具调用指标可选：无调用数据时不携带，保持旧字段兼容
    ...(info.toolMetrics ? { toolMetrics: info.toolMetrics } : {}),
  };
}

// info 构造全量快照事件体（遍历当前所有托管 server）
export function buildStatusSnapshot(): McpStatusSnapshotEvent {
  const all = McpClientRuntime.getAllRuntimeInfos();
  return {
    type: 'snapshot',
    servers: Object.entries(all).map(([serverId, info]) => buildStatusEvent(serverId, info)),
  };
}

// info SSE 端点 handler：写响应头 → 推全量快照 → 订阅增量 → 断开时取消订阅
export default async function mcpStatusEventsHandler(requestData: {
  requestBody: Request;
  responseBody: Response;
}): Promise<void> {
  const { requestBody: req, responseBody: res } = requestData;

  // info 设置 SSE 响应头（禁用缓存，保持长连接）
  res.set('Content-Type', 'text/event-stream');
  res.set('Cache-Control', 'no-cache');
  res.set('Connection', 'keep-alive');
  res.flushHeaders();

  // info 首帧推全量快照（客户端以此建立完整状态映射）
  res.write(`data: ${JSON.stringify(buildStatusSnapshot())}\n\n`);

  // info 订阅增量状态变更；单个监听器异常不影响连接
  const unsubscribe = McpClientRuntime.onStatusChanged((event) => {
    if (res.writableEnded) {
      return;
    }
    const payload: McpStatusStreamPayload = { type: 'status', ...event };
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  });

  // info 客户端断开时取消订阅并结束响应（防订阅泄漏）
  req.on('close', () => {
    unsubscribe();
    if (!res.writableEnded) {
      res.end();
    }
  });
}
