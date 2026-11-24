// info 内置 MCP 工具目录服务
// info 连接成功记录工具快照；首轮列表在连接就绪前返回有界已知快照，失败/移除后失效

import { aiLogger } from '../../logger';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import {
  computeToolsCacheHash,
  parseToolsCachePayload,
  type ToolsCacheConfigInput,
} from './toolDefsCacheCore';
import { createBuiltinToolCatalog } from './mcpBuiltinToolCatalogCore';
import type { McpServerConfig, McpTool } from './types';

// info 目录快照单例
const catalog = createBuiltinToolCatalog();
// info 已失效的 server，阻止再次从持久缓存回填
const invalidatedServerIds = new Set<string>();

// info 判断持久缓存条目是否为有效工具定义
function isPersistedMcpTool(value: unknown): value is McpTool {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.name === 'string' &&
    record.name.length > 0 &&
    typeof record.inputSchema === 'object' &&
    record.inputSchema !== null
  );
}

// info 构造缓存哈希输入
function toCacheConfigInput(config: McpServerConfig): ToolsCacheConfigInput {
  return {
    transport: config.transport,
    command: config.command,
    args: config.args,
    env: config.env,
    baseUrl: config.baseUrl,
    headers: config.headers,
    builtinId: config.builtinId,
  };
}

// info 从持久缓存读取工具快照，配置变化/过期/结构异常均返回空
async function readPersistedSnapshot(config: McpServerConfig): Promise<McpTool[]> {
  try {
    const raw = await McpServerStore.getToolsCacheRaw(config.id);
    if (!raw) return [];
    const currentHash = computeToolsCacheHash(toCacheConfigInput(config));
    const parsed = parseToolsCachePayload(raw, currentHash, Date.now());
    if (!parsed) return [];
    return parsed.filter(isPersistedMcpTool);
  } catch (error) {
    aiLogger.warn(`[MCPBuiltinCatalog] 读取工具快照失败 ${config.id}: ${String(error)}`);
    return [];
  }
}

// info 记录成功连接后的工具快照（空列表视为无已知工具，阻止旧缓存回填）
export function recordBuiltinToolSnapshot(serverId: string, tools: readonly McpTool[]): void {
  if (tools.length === 0) {
    catalog.remove(serverId);
    invalidatedServerIds.add(serverId);
    return;
  }
  invalidatedServerIds.delete(serverId);
  catalog.set(serverId, tools);
}

// info 读取同步快照（仅内存，不访问持久缓存）
export function getCachedBuiltinToolSnapshot(serverId: string): McpTool[] {
  return catalog.get(serverId);
}

// info 解析首轮可用工具快照：内存优先，其次持久缓存；已失效 server 不再回填
export async function resolveBuiltinToolSnapshot(
  serverId: string,
  config?: McpServerConfig,
): Promise<McpTool[]> {
  const cached = catalog.get(serverId);
  if (cached.length > 0) {
    return cached;
  }
  if (invalidatedServerIds.has(serverId)) {
    return [];
  }
  const resolvedConfig = config ?? (await McpServerStore.getById(serverId));
  if (!resolvedConfig) return [];
  const persisted = await readPersistedSnapshot(resolvedConfig);
  if (persisted.length === 0) {
    return [];
  }
  catalog.set(serverId, persisted);
  // info 返回受容量约束后的快照，避免首轮突破目录上限
  return catalog.get(serverId);
}

// info 失效单个或全部 server 快照（失败/停用/移除时调用）
export function invalidateBuiltinToolCatalog(serverId?: string): void {
  if (serverId === undefined) {
    catalog.clear();
    invalidatedServerIds.clear();
    return;
  }
  catalog.remove(serverId);
  invalidatedServerIds.add(serverId);
}

// info 按活跃 server 集合收敛目录，配置已移除的 server 不再暴露
export function reconcileBuiltinToolCatalog(activeServerIds: Iterable<string>): void {
  catalog.reconcile(activeServerIds);
}

// info 清空目录与失效标记（关闭时释放内存）
export function clearBuiltinToolCatalog(): void {
  catalog.clear();
  invalidatedServerIds.clear();
}

// info 当前目录缓存数量（诊断用）
export function getBuiltinToolCatalogSize(): number {
  return catalog.size();
}
