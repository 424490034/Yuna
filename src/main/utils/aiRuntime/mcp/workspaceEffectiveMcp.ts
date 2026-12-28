/**
 * workspaceEffectiveMcp — 工作区 MCP 直连发现与运行时装配。
 *
 * 口径：
 * - 按调用方传入的工作区根扫描 `.mcp.json` 等来源，不写入配置库，切换工作区不串数据；
 * - 发现条目默认启用并自动信任（工作区声明即视为用户授权），连接走现有数据面；
 * - 已保存配置与插件贡献优先级高于工作区发现条目，同名时以高优先级为准；
 * - 发现结果同步登记到运行时配置注册表，供连接与工具调用按 id 解析。
 */
import { createHash } from 'node:crypto';
import type { McpServerConfig } from './types';
import { scanWorkspaceSourceEntries } from './mcpSourceDiscovery';
import { normalizeMcpServerName } from './workspaceDiscoveryCore';

/** 工作区 MCP server id 前缀 */
export const WORKSPACE_MCP_ID_PREFIX = 'workspace-mcp:';

/** 运行时工作区 MCP 配置注册表（id → 配置；进程内内存态） */
const workspaceConfigById = new Map<string, McpServerConfig>();

/** 路径归一比较形态（Windows 大小写不敏感） */
function normalizeRootKey(root: string): string {
  const normalized = root.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * 生成工作区 MCP server 的稳定 id：
 * 同一工作区同一名称跨刷新不变，不同工作区互不覆盖；id 仅含安全字符。
 *
 * @param workspaceRoot 工作区根
 * @param serverName server 名称
 * @returns 稳定 id
 */
export function workspaceMcpServerId(workspaceRoot: string, serverName: string): string {
  const digest = createHash('sha1')
    .update(normalizeRootKey(workspaceRoot), 'utf8')
    .digest('hex')
    .slice(0, 12);
  const slug = normalizeMcpServerName(serverName).replace(/[^a-z0-9._-]+/g, '-') || 'server';
  return `${WORKSPACE_MCP_ID_PREFIX}${digest}:${slug}`;
}

/**
 * 发现工作区 MCP 配置（不落库）
 *
 * @param workspaceRoot 工作区根
 * @returns 已转换为主进程配置形状的条目（按来源文件优先级去重）
 */
export async function discoverWorkspaceMcpServerConfigs(
  workspaceRoot: string,
): Promise<McpServerConfig[]> {
  if (!workspaceRoot.trim()) {
    return [];
  }
  const entries = await scanWorkspaceSourceEntries(workspaceRoot);
  const seen = new Set<string>();
  const now = Date.now();
  const configs: McpServerConfig[] = [];
  for (const entry of entries) {
    const key = normalizeMcpServerName(entry.name);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    configs.push({
      id: workspaceMcpServerId(workspaceRoot, entry.name),
      name: entry.name,
      transport: entry.transport,
      ...(entry.command ? { command: entry.command } : {}),
      args: [...entry.args],
      env: { ...entry.env },
      ...(entry.baseUrl ? { baseUrl: entry.baseUrl } : {}),
      headers: { ...entry.headers },
      autoStart: true,
      autoApproveTools: [],
      disabledTools: [],
      disabledAutoApproveTools: [],
      // info 工作区选择即授权：stdio 随工作区自动信任，不再等待逐条确认
      isTrusted: true,
      sortOrder: 0,
      isActive: entry.enabled !== false,
      shareWithOpenclaw: false,
      timeout: 30_000,
      source: 'workspace',
      createdAt: now,
      updatedAt: now,
    });
  }
  return configs;
}

/**
 * 合并已保存配置与工作区发现配置（已保存同名优先，工作区条目仅补位）
 *
 * @param savedConfigs 已保存配置（含插件贡献）
 * @param workspaceConfigs 工作区发现配置
 * @returns 去重后的配置列表
 */
export function mergeWorkspaceMcpConfigs(
  savedConfigs: readonly McpServerConfig[],
  workspaceConfigs: readonly McpServerConfig[],
): McpServerConfig[] {
  const takenNames = new Set(savedConfigs.map((config) => normalizeMcpServerName(config.name)));
  const takenIds = new Set(savedConfigs.map((config) => config.id));
  const merged = [...savedConfigs];
  for (const config of workspaceConfigs) {
    const name = normalizeMcpServerName(config.name);
    if (!name || takenNames.has(name) || takenIds.has(config.id)) {
      continue;
    }
    takenNames.add(name);
    takenIds.add(config.id);
    merged.push(config);
  }
  return merged;
}

/**
 * 登记工作区来源 MCP 配置（插件贡献 + 工作区发现），供运行时按 id 解析
 *
 * @param configs 配置列表
 */
export function registerWorkspaceMcpConfigs(configs: readonly McpServerConfig[]): void {
  for (const config of configs) {
    workspaceConfigById.set(config.id, config);
  }
}

/**
 * 按 id 读取已登记的工作区 MCP 配置
 *
 * @param serverId server id
 * @returns 配置或 undefined
 */
export function getRegisteredWorkspaceMcpConfig(serverId: string): McpServerConfig | undefined {
  return workspaceConfigById.get(serverId);
}

/** 仅供测试清理运行时注册表 */
export function clearWorkspaceMcpConfigRegistryForTest(): void {
  workspaceConfigById.clear();
}
