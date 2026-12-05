// info MCP 连接状态事件推送（IPC 广播，替代每窗口常驻 SSE 长连接）
// info 订阅时先推全量运行时快照，之后经 McpClientRuntime.onStatusChanged 广播增量状态事件
import { ipcMain } from 'electron';
import { IpcMainKey } from '../../../../consts';
import { McpClientRuntime } from '../../../aiRuntime/mcp/McpClientRuntime';
import type { McpServerRuntimeInfo, McpStatusEvent } from '../../../aiRuntime/mcp/types';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';

// info 增量状态事件（带 type 判别，客户端据此 upsert 单个 server 状态）
export interface McpStatusStreamEvent extends McpStatusEvent {
  type: 'status';
}

// info 全量快照事件（servers 为各 server 当前状态，客户端整体替换本地映射）
export interface McpStatusSnapshotEvent {
  type: 'snapshot';
  servers: McpStatusEvent[];
}

// info 构造单个 server 的状态事件体（增量与快照共用）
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

/** 广播是否已挂接（幂等） */
let attached = false;

/** 取消订阅句柄（销毁时清理） */
let unsubscribe: (() => void) | null = null;

// info 把一次状态变更广播到全部 IDE 窗口
function broadcastStatus(event: McpStatusEvent): void {
  const payload: McpStatusStreamEvent = { type: 'status', ...event };
  broadcastToYunaWindows(IpcMainKey.McpStatusChanged, payload);
}

// info 挂接运行时状态事件到窗口广播（重复调用幂等）
export function initMcpStatusBroadcast(): void {
  if (attached) {
    return;
  }
  attached = true;
  unsubscribe = McpClientRuntime.onStatusChanged(broadcastStatus);
}

// info 注册状态快照查询 IPC：窗口挂载后主动拉取，消除订阅建立前的首帧竞态
export function registerMcpStatusIpc(): void {
  // info 重复注册时先移除旧 handler，避免 Electron 抛「已注册」异常
  ipcMain.removeHandler(IpcMainKey.McpStatusSnapshot);
  ipcMain.handle(IpcMainKey.McpStatusSnapshot, () => buildStatusSnapshot());
}

// info 解除挂接（退出前清理，防退出后残留监听）
export function disposeMcpStatusBroadcast(): void {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  attached = false;
}
