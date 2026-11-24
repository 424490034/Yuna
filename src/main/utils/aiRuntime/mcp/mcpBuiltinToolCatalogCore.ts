// info 内置 MCP 工具目录缓存（有界快照，纯数据结构，可独立测试）
// info 首轮工具列表在连接就绪前返回已知工具，避免等待连接窗口

import type { McpTool } from './types';

// info 目录容量选项
export interface BuiltinToolCatalogOptions {
  // info 最多缓存的 server 数量
  maxServers?: number;
  // info 单个 server 最多缓存的工具数量
  maxToolsPerServer?: number;
}

// info 目录读取/写入接口
export interface BuiltinToolCatalog {
  // info 写入快照（空列表视为移除）
  set: (serverId: string, tools: readonly McpTool[]) => void;
  // info 读取快照（返回副本，避免外部修改内部状态）
  get: (serverId: string) => McpTool[];
  // info 移除单个 server 快照
  remove: (serverId: string) => void;
  // info 按活跃 server 集合收敛，移除配置已删除的 server
  reconcile: (activeServerIds: Iterable<string>) => void;
  // info 清空全部快照
  clear: () => void;
  // info 当前缓存 server 数量
  size: () => number;
}

// info 默认最多缓存 server 数
const DEFAULT_MAX_SERVERS = 64;
// info 默认单 server 最多工具数
const DEFAULT_MAX_TOOLS_PER_SERVER = 512;

// info 归一化正整数容量
function normalizeLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

// info 创建有界工具目录
export function createBuiltinToolCatalog(
  options: BuiltinToolCatalogOptions = {},
): BuiltinToolCatalog {
  // info 快照表，Map 插入顺序用于最旧条目淘汰
  const snapshots = new Map<string, McpTool[]>();
  // info server 容量上限
  const maxServers = normalizeLimit(options.maxServers, DEFAULT_MAX_SERVERS);
  // info 单 server 工具容量上限
  const maxToolsPerServer = normalizeLimit(
    options.maxToolsPerServer,
    DEFAULT_MAX_TOOLS_PER_SERVER,
  );

  // info 写入快照并更新淘汰顺序
  const set = (serverId: string, tools: readonly McpTool[]): void => {
    if (!serverId) return;
    // info 先删除再写入，保证最近更新的条目位于 Map 尾部
    snapshots.delete(serverId);
    if (tools.length === 0) return;
    snapshots.set(serverId, tools.slice(0, maxToolsPerServer));
    // info 超出 server 上限时淘汰最久未更新的条目
    while (snapshots.size > maxServers) {
      const oldest = snapshots.keys().next().value;
      if (typeof oldest !== 'string') break;
      snapshots.delete(oldest);
    }
  };

  // info 读取快照副本
  const get = (serverId: string): McpTool[] => {
    const snapshot = snapshots.get(serverId);
    return snapshot ? snapshot.slice() : [];
  };

  // info 移除单个快照
  const remove = (serverId: string): void => {
    snapshots.delete(serverId);
  };

  // info 收敛活跃集合，删除配置已移除的 server
  const reconcile = (activeServerIds: Iterable<string>): void => {
    const active = new Set(activeServerIds);
    for (const serverId of [...snapshots.keys()]) {
      if (!active.has(serverId)) {
        snapshots.delete(serverId);
      }
    }
  };

  // info 清空全部快照
  const clear = (): void => {
    snapshots.clear();
  };

  // info 返回当前缓存数量
  const size = (): number => snapshots.size;

  return { set, get, remove, reconcile, clear, size };
}
