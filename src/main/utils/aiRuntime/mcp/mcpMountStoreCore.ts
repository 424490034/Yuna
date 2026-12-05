// info 运行时挂载登记表纯核心：mount 只存在内存，跨 reload 保留，配置同名时配置胜出
// info 不触碰持久化配置；由上层服务在连接成功/失败时调用并同步运行时

import type { McpServerConfig } from './types';

// info server 运行时来源
export type McpServerOrigin = 'config' | 'ephemeral' | 'mounted';

// info 一条挂载记录
export interface McpMountedServer {
  serverId: string;
  name: string;
  config: McpServerConfig;
  origin: 'mounted';
  mountedAt: number;
}

// info 挂载入参
export interface McpMountInput {
  config: McpServerConfig;
  replace?: boolean;
}

// info 挂载结果
export type McpMountResult =
  | { ok: true; record: McpMountedServer }
  | { ok: false; error: 'already-mounted' | 'config-conflict' | 'invalid-config' };

// info 挂载登记表
export interface McpMountStore {
  mount(input: McpMountInput, existingConfigIds: ReadonlySet<string>): McpMountResult;
  unmount(serverId: string): boolean;
  get(serverId: string): McpMountedServer | undefined;
  list(): McpMountedServer[];
  /** reload 后丢弃与配置定义同名的挂载，返回被丢弃的记录 */
  reconcile(existingConfigIds: ReadonlySet<string>): McpMountedServer[];
}

// info 创建挂载登记表
export function createMcpMountStore(options: { now?: () => number } = {}): McpMountStore {
  const now = options.now ?? Date.now;
  const records = new Map<string, McpMountedServer>();

  return {
    mount(input, existingConfigIds) {
      const config = input.config;
      if (!config.id || !config.name) return { ok: false, error: 'invalid-config' };
      if (existingConfigIds.has(config.id)) return { ok: false, error: 'config-conflict' };
      const existing = records.get(config.id);
      if (existing && !input.replace) return { ok: false, error: 'already-mounted' };
      const record: McpMountedServer = {
        serverId: config.id,
        name: config.name,
        config,
        origin: 'mounted',
        mountedAt: now(),
      };
      records.set(config.id, record);
      return { ok: true, record };
    },

    unmount(serverId) {
      return records.delete(serverId);
    },

    get(serverId) {
      return records.get(serverId);
    },

    list() {
      return [...records.values()].sort((left, right) => left.serverId.localeCompare(right.serverId));
    },

    reconcile(existingConfigIds) {
      const dropped: McpMountedServer[] = [];
      for (const [serverId, record] of [...records]) {
        // info 配置定义同名 server 时配置胜出，挂载被丢弃
        if (!existingConfigIds.has(serverId)) continue;
        records.delete(serverId);
        dropped.push(record);
      }
      return dropped;
    },
  };
}
