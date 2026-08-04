// info MCP 运行时状态适配 hook
// info 从服务器列表提取运行时状态，返回 id → status 字典

import { useMemo } from 'react';
import type { McpServer } from './useMcpServers';

export interface McpRuntimeStatus {
  state: 'connected' | 'connecting' | 'disabled' | 'error';
}

export function useMcpRuntimeStatusMap(
  mcpServers: McpServer[],
): Record<string, McpRuntimeStatus | undefined> {
  return useMemo(() => {
    const map: Record<string, McpRuntimeStatus | undefined> = {};
    for (const server of mcpServers) {
      map[server.id] = {
        state: server.isActive ? 'connected' : 'disabled',
      };
    }
    return map;
  }, [mcpServers]);
}