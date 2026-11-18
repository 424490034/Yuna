/**
 * 工作区 MCP 配置自动发现
 *
 * 口径（3.12 四根因修复 + #40 capability 统一去重语义）：
 * - 启动与列表刷新时读取工作区常见配置文件，未登记的 server 经导入通道进入配置库；
 * - 去重统一走 capability 聚合层三态语义：已保存配置与各工作区来源按优先级插序
 *   （最高先插），同名 key 命中或连接内容等价命中时低优先级条目被 shadow，
 *   被遮蔽条目逐条留痕并输出冲突告警（不再无声消失）；
 * - 导入条目来源标记为 workspace 且 autoStart 开启（发现即启用）：
 *   远程 server 直接进入连接流程，stdio 保留信任门（pending-trust），用户确认一次后自动连接；
 * - 节流按工作区根独立计时（per-root），切换工作区不互相吞扫。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { aiLogger } from '../../logger';
import type { McpServerConfig } from './types';
import {
  normalizeMcpServerName,
  parseWorkspaceMcpConfig,
  WORKSPACE_MCP_CONFIG_PATHS,
  type DiscoveredMcpServer,
} from './workspaceDiscoveryCore';
import {
  aggregateCapabilityItems,
  insertProviderByPriority,
  isEquivalentMcpServerEntry,
  type CapabilityProviderInput,
  type ShadowedCapabilityItem,
} from './capabilityShadowCore';

/** 同一工作区的重扫节流窗口（毫秒） */
const SYNC_TTL_MS = 30_000;

/** 各工作区根的上次扫描时间（per-root，切换工作区不互吞） */
const lastSyncAtByRoot = new Map<string, number>();

/** 已保存配置 provider 的优先级（高于全部工作区来源，同名/等价时工作区条目让位） */
const STORED_PROVIDER_PRIORITY = 100;

/** 工作区来源 provider 的基准优先级（按配置文件优先级递减） */
const WORKSPACE_PROVIDER_BASE_PRIORITY = 90;

/** 读取单个配置文件（缺失或读取失败返回 null） */
async function readConfigFile(root: string, relPath: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(root, relPath), 'utf-8');
  } catch {
    return null;
  }
}

/** 按来源文件分组扫描工作区候选配置（保持路径优先级顺序） */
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
        // info 启用闭环：发现即启用，会话启动的 autoStart 连接流程直接生效
        autoStart: true,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        // info stdio 安全门：工作区声明的命令不默认信任，连接期呈现 pending-trust；
        // info 用户确认一次后 isTrusted 持久化，后续会话自动连接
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

/** 工作区来源 provider 输入（条目已按文件内声明序给出） */
interface WorkspaceSourceProvider {
  /** 来源配置文件（工作区相对路径） */
  relPath: string;
  /** 该文件解析出的发现条目 */
  entries: DiscoveredMcpServer[];
}

/**
 * 发现条目 capability 聚合（#40 统一去重语义接线）：
 * 已保存配置 provider（最高优先级）经优先级插序置于工作区来源之前，
 * 同名 key 命中或连接内容等价命中即 shadow，产出存活集与被遮蔽观测集。
 * @param storedNames 已保存配置条目（名称 + 连接事实面）
 * @param workspaceSources 工作区来源分组（按配置文件优先级序）
 * @returns 聚合结果（survivors/shadowed/suppressed/disabled）
 */
function aggregateDiscoveredServers(
  storedItems: readonly DiscoveredMcpServer[],
  workspaceSources: readonly WorkspaceSourceProvider[],
): {
  survivors: Array<ShadowedCapabilityItem<DiscoveredMcpServer>>;
  shadowed: Array<ShadowedCapabilityItem<DiscoveredMcpServer>>;
} {
  // info 工作区来源 provider（按文件优先级递减赋优先级）
  const workspaceProviders: Array<CapabilityProviderInput<DiscoveredMcpServer>> =
    workspaceSources.map((source, index) => ({
      id: source.relPath,
      displayName: source.relPath,
      priority: WORKSPACE_PROVIDER_BASE_PRIORITY - index,
      items: source.entries,
    }));
  // info 已保存配置 provider 经优先级插序插入（最高先插）
  const storedProvider: CapabilityProviderInput<DiscoveredMcpServer> = {
    id: 'stored',
    displayName: '已保存配置',
    priority: STORED_PROVIDER_PRIORITY,
    items: storedItems,
  };
  const providers = insertProviderByPriority(workspaceProviders, storedProvider);
  const aggregation = aggregateCapabilityItems<DiscoveredMcpServer>({
    providers,
    keyOf: (item) => normalizeMcpServerName(item.name) || undefined,
    equivalent: isEquivalentMcpServerEntry,
  });
  return { survivors: aggregation.survivors, shadowed: aggregation.shadowed };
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
  // info per-root 节流：列表刷新频繁，避免重复读盘；切换工作区各自计时（互不吞扫）
  if (!options?.force && now - (lastSyncAtByRoot.get(root) ?? 0) < SYNC_TTL_MS) {
    return [];
  }
  lastSyncAtByRoot.set(root, now);
  try {
    // info 按来源文件分组扫描（聚合层按 provider 消费，来源留痕需要文件粒度）
    const workspaceSources: WorkspaceSourceProvider[] = [];
    for (const relPath of WORKSPACE_MCP_CONFIG_PATHS) {
      const raw = await readConfigFile(root, relPath);
      if (!raw) {
        continue;
      }
      const entries = parseWorkspaceMcpConfig({ raw, configPath: relPath });
      if (entries.length > 0) {
        workspaceSources.push({ relPath, entries });
      }
    }
    if (workspaceSources.length === 0) {
      return [];
    }
    const existing = await McpServerStore.getAll();
    // info 已保存配置映射为发现条目形状（名称 + 连接事实面；来源标记 stored；
    // info inMemory 会话实例不参与发现去重，直接排除）
    const storedItems = existing
      .filter(
        (server): server is McpServerConfig & { transport: 'stdio' | 'sse' | 'streamableHttp' } =>
          server.transport !== 'inMemory',
      )
      .map(
        (server): DiscoveredMcpServer => ({
          name: server.name,
          transport: server.transport,
          ...(server.command ? { command: server.command } : {}),
          args: server.args ?? [],
          env: server.env ?? {},
          ...(server.baseUrl ? { baseUrl: server.baseUrl } : {}),
          headers: server.headers ?? {},
          configPath: 'stored',
        }),
      );
    const { survivors, shadowed } = aggregateDiscoveredServers(storedItems, workspaceSources);
    // info 被遮蔽条目逐条留痕（R2）：命中既有配置告警、来源间重复留痕，不再「工作区条目无声消失」。
    // info 被遮蔽条目的 _source 是其自身来源，胜者需在存活集中按同名 key 或等价内容回查
    for (const skipped of shadowed) {
      const key = normalizeMcpServerName(skipped.name);
      const winner =
        survivors.find((item) => normalizeMcpServerName(item.name) === key) ??
        survivors.find((item) => isEquivalentMcpServerEntry(item, skipped));
      if (winner?._source.providerId === 'stored') {
        aiLogger.warn(
          `[McpDiscovery] 工作区 server "${skipped.name}"（${skipped.configPath}）与既有配置同名（${winner.name}），跳过导入`,
        );
      } else {
        aiLogger.info(
          `[McpDiscovery] 工作区 server "${skipped.name}"（${skipped.configPath}）与 ${
            winner?.configPath ?? skipped._source.providerId
          } 重复，以先发现者为准`,
        );
      }
    }
    // info 存活集只取工作区来源条目（已保存配置 provider 条目不回导；剥离聚合来源元数据）
    const accepted: DiscoveredMcpServer[] = [];
    for (const item of survivors) {
      if (item._source.providerId === 'stored') {
        continue;
      }
      accepted.push({
        name: item.name,
        transport: item.transport,
        ...(item.command ? { command: item.command } : {}),
        args: item.args,
        env: item.env,
        ...(item.baseUrl ? { baseUrl: item.baseUrl } : {}),
        headers: item.headers,
        configPath: item.configPath,
      });
    }
    return await importDiscoveredMcpServers(accepted);
  } catch (err) {
    aiLogger.warn(
      `[McpDiscovery] 工作区配置发现失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [];
  }
}

/** 清空节流状态（测试与工作区切换用） */
export function resetWorkspaceDiscoveryState(): void {
  lastSyncAtByRoot.clear();
}
