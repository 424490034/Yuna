/**
 * 工作区 MCP 配置自动发现
 *
 * 口径：
 * - 启动与列表刷新时读取工作区常见配置文件，把未登记的同名 server 导入配置库；
 * - 已存在同名配置一律跳过，不覆盖用户手写配置；
 * - 导入条目来源标记为 workspace，默认不自动连接（stdio 仍需用户确认信任）。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { aiLogger } from '../../logger';
import {
  mergeDiscoveredMcpServers,
  parseWorkspaceMcpConfig,
  WORKSPACE_MCP_CONFIG_PATHS,
  type DiscoveredMcpServer,
} from './workspaceDiscoveryCore';

/** 同一工作区的重扫节流窗口（毫秒） */
const SYNC_TTL_MS = 30_000;

/** 上次扫描时间 */
let lastSyncAt = 0;

/** 上次扫描的工作区根 */
let lastSyncRoot: string | null = null;

/** 读取单个配置文件（缺失或读取失败返回 null） */
async function readConfigFile(root: string, relPath: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(root, relPath), 'utf-8');
  } catch {
    return null;
  }
}

/** 扫描工作区全部候选配置文件（按路径优先级） */
export async function scanWorkspaceMcpConfigs(root: string): Promise<DiscoveredMcpServer[]> {
  const out: DiscoveredMcpServer[] = [];
  for (const relPath of WORKSPACE_MCP_CONFIG_PATHS) {
    const raw = await readConfigFile(root, relPath);
    if (!raw) {
      continue;
    }
    out.push(...parseWorkspaceMcpConfig({ raw, configPath: relPath }));
  }
  return out;
}

/** 把发现条目写入配置库（同名跳过；返回成功导入的名称） */
export async function importDiscoveredMcpServers(
  entries: readonly DiscoveredMcpServer[],
): Promise<string[]> {
  const imported: string[] = [];
  for (const entry of entries) {
    try {
      await McpServerStore.createConfig({
        name: entry.name,
        transport: entry.transport,
        command: entry.command,
        args: entry.args,
        env: entry.env,
        baseUrl: entry.baseUrl,
        headers: entry.headers,
        autoStart: false,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        // info 工作区声明的 stdio 命令不默认信任：启动前仍需用户确认
        isTrusted: false,
        sortOrder: 0,
        isActive: true,
        shareWithOpenclaw: false,
        timeout: 30_000,
        source: 'workspace',
      });
      imported.push(entry.name);
    } catch (err) {
      aiLogger.warn(
        `[McpDiscovery] 导入 ${entry.name} 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return imported;
}

/**
 * 工作区配置发现入口
 *
 * @param root 工作区根（null 表示未打开工作区）
 * @param options force 跳过节流（设置变更等用户动作）
 * @returns 本轮新导入的名称
 */
export async function syncWorkspaceDiscoveredMcpServers(
  root: string | null,
  options?: { force?: boolean },
): Promise<string[]> {
  if (!root) {
    return [];
  }
  const now = Date.now();
  // info 同工作区节流：列表刷新频繁，避免重复读盘
  if (!options?.force && lastSyncRoot === root && now - lastSyncAt < SYNC_TTL_MS) {
    return [];
  }
  lastSyncRoot = root;
  lastSyncAt = now;
  try {
    const discovered = await scanWorkspaceMcpConfigs(root);
    if (discovered.length === 0) {
      return [];
    }
    const existing = await McpServerStore.getAll();
    const merged = mergeDiscoveredMcpServers({
      discovered,
      existingNames: existing.map((server) => server.name),
    });
    if (merged.skipped.length > 0) {
      aiLogger.info(
        `[McpDiscovery] 跳过 ${merged.skipped.length} 个条目（同名配置已存在或重复）`,
      );
    }
    return await importDiscoveredMcpServers(merged.accepted);
  } catch (err) {
    aiLogger.warn(
      `[McpDiscovery] 工作区配置发现失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [];
  }
}

/** 清空节流状态（测试与工作区切换用） */
export function resetWorkspaceDiscoveryState(): void {
  lastSyncAt = 0;
  lastSyncRoot = null;
}
