/**
 * mcpSourceDiscovery — MCP 多源发现制策略层（#15，3.12 发现制口径）
 *
 * 口径（蓝本 mcp/config.ts loadAllMCPConfigs 多源发现 + suppress 语义的项目形态）：
 * - 直连发现不落库：工作区五源配置文件（.mcp.json / .vscode / .claude / .cursor / .opencode）
 *   解析出的 server 以「发现条目」参与装配，不写入配置库（导入制痛点根除）；
 * - suppress 名单化：disabledServers 命中即抑制（占 key 防低优先级同名填充）；
 *   源配置 enabled:false 且不在 enabledServers（forcedEnabled）名单同样抑制；
 *   名单形态损坏降级为空集，不拖垮整源发现；
 * - 聚合语义复用 capabilityShadowCore 三态（key 命中 / 内容等价 / suppressed 占 key）：
 *   已保存配置 provider（最高优先级）与各工作区来源按优先级插序，同名 key 命中或
 *   等价命中时低优先级条目 shadow 留痕；scope 关闭时项目源整源剔除（先于去重）；
 * - 装配面决策：resolveAssemblyDecision 对每条存活条目给出 mount / skip-pending-trust /
 *   skip-scope；未信任 stdio 必须 skip 且携带 warning（不静默，R1 口径）；
 * - 待确认数据面：buildPendingConfirmationEntry 产出信任门 UI 数据契约条目，
 *   渲染层（设置页/审批卡）可直接消费；主进程侧仅提供数据层，不触碰 UI。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { aiLogger } from '../../logger';
import {
  aggregateCapabilityItems,
  insertProviderByPriority,
  isEquivalentMcpServerEntry,
  type CapabilityProviderInput,
} from './capabilityShadowCore';
import {
  parseWorkspaceMcpConfig,
  normalizeMcpServerName,
  USER_MCP_CONFIG_PATHS,
  WORKSPACE_MCP_CONFIG_PATHS,
} from './workspaceDiscoveryCore';
import type { DiscoveredMcpServer } from './workspaceDiscoveryCore';

/** 发现来源级别：工作区（项目）或用户级 */
export type McpSourceScope = 'workspace' | 'user';

/** 发现制来源条目（发现条目 + 信任状态 + 源启用声明） */
export type DiscoveredSourceServer = DiscoveredMcpServer & {
  /** 发现来源级别 */
  source: McpSourceScope;
  /** 源配置声明的启用态（undefined = 未声明视为启用；false 且不在 forcedEnabled 即抑制） */
  enabled?: boolean;
};

/** 用户级 disable/allow 名单（蓝本 userConfig.disabledServers/enabledServers 语义） */
export interface SourceNameLists {
  /** 全局禁用名单（命中即 suppress 占 key） */
  disabledServers: readonly string[];
  /** 强制启用名单（覆盖源配置 enabled:false） */
  forcedEnabled: readonly string[];
}

/** 名单解析结果 */
export interface SourceNameListResult {
  /** 抑制条目（按归一名收集） */
  suppressed: Set<string>;
  /** 通过名单门的条目 */
  eligible: DiscoveredSourceServer[];
}

/** 待确认条目状态 */
export type PendingConfirmationState = 'pending';

/** 待确认条目原因 */
export type PendingConfirmationReason = 'trust';

/** 待确认数据面条目（信任门 UI 数据契约） */
export interface PendingConfirmationEntry {
  /** server 名称 */
  name: string;
  /** 来源配置文件（工作区相对路径） */
  configPath: string;
  /** 传输类型 */
  transport: string;
  /** 待确认原因 */
  reason: PendingConfirmationReason;
  /** 状态（恒 pending；用户确认后条目由调用方移除） */
  state: PendingConfirmationState;
}

/** 装配面决策动作 */
export type AssemblyDecisionAction = 'mount' | 'skip-pending-trust' | 'skip-scope';

/** 装配面决策 */
export interface AssemblyDecision {
  /** 决策动作 */
  action: AssemblyDecisionAction;
  /** skip 时的 warning 文本（mount 时 undefined；装配侧必须外发不得吞掉） */
  warning?: string;
}

/** 发现聚合结果 */
export interface SourceDiscoveryAggregate {
  /** 存活条目（已过名单门 + 聚合去重，含来源元数据） */
  survivors: DiscoveredSourceServer[];
  /** 被遮蔽条目观测（同名 key 命中 / 内容等价命中） */
  shadowed: DiscoveredSourceServer[];
  /** 被抑制条目观测（suppress 占 key） */
  suppressed: DiscoveredSourceServer[];
  /** 发现/装配 warning（装配侧必须外发到日志/会话面） */
  warnings: string[];
  /** 未信任 stdio 待确认条目（信任门 UI 数据面） */
  pendingConfirmations: PendingConfirmationEntry[];
}

/** 已保存配置最小形状（连接事实面，与聚合层 McpServerEntryLike 兼容） */
export interface StoredServerFactsLike {
  /** 配置 id */
  id: string;
  /** server 名称 */
  name: string;
  /** 传输类型 */
  transport: string;
  /** stdio 启动命令 */
  command?: string;
  /** stdio 启动参数 */
  args?: readonly string[];
  /** stdio 环境变量 */
  env?: Readonly<Record<string, string>>;
  /** 远程地址 */
  baseUrl?: string;
  /** 远程请求头 */
  headers?: Readonly<Record<string, string>>;
}

/** 聚合入参 */
export interface AggregateSourceDiscoveryParams {
  /** 工作区根（null 表示未打开工作区；仅影响日志留痕形态） */
  workspaceRoot: string | null;
  /** 工作区发现条目（调用方经 scanWorkspaceSourceEntries 产出） */
  discovered: readonly DiscoveredSourceServer[];
  /** 已保存配置条目（连接事实面） */
  storedServers?: readonly StoredServerFactsLike[];
  /** 是否启用项目源（false 时项目源整源剔除，先于去重） */
  includeProjectConfig?: boolean;
  /** 用户级 disable/allow 名单读取（损坏配置由调用方降级） */
  readUserLists?: () => Promise<SourceNameLists>;
}

/** 读取单个配置文件（缺失或读取失败返回 null） */
async function readConfigFile(root: string, relPath: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(root, relPath), 'utf-8');
  } catch {
    return null;
  }
}

/**
 * 列举工作区存在的 MCP 配置文件（按优先级序）。
 * @param root 工作区根
 * @returns 存在的配置文件相对路径列表
 */
export async function listWorkspaceSourceFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const relPath of WORKSPACE_MCP_CONFIG_PATHS) {
    const raw = await readConfigFile(root, relPath);
    if (raw !== null) {
      found.push(relPath);
    }
  }
  return found;
}

/**
 * 扫描工作区五源配置，产出直连发现条目（不落库；损坏文件静默跳过）。
 * @param root 工作区根
 * @returns 来源留痕发现条目
 */
export async function scanWorkspaceSourceEntries(root: string): Promise<DiscoveredSourceServer[]> {
  const out: DiscoveredSourceServer[] = [];
  for (const relPath of WORKSPACE_MCP_CONFIG_PATHS) {
    const raw = await readConfigFile(root, relPath);
    if (raw === null) {
      continue;
    }
    for (const entry of parseWorkspaceMcpConfig({ raw, configPath: relPath })) {
      out.push({ ...entry, source: 'workspace' });
    }
  }
  return out;
}

/**
 * 扫描用户级 MCP 配置（Claude .claude.json / OpenCode opencode.json[c] / Codex config.toml）。
 * @param homeDir 用户主目录
 * @returns 用户级发现条目
 */
export async function scanUserSourceEntries(homeDir: string): Promise<DiscoveredSourceServer[]> {
  const out: DiscoveredSourceServer[] = [];
  for (const relPath of USER_MCP_CONFIG_PATHS) {
    const raw = await readConfigFile(homeDir, relPath);
    if (raw === null) {
      continue;
    }
    for (const entry of parseWorkspaceMcpConfig({ raw, configPath: relPath })) {
      out.push({ ...entry, source: 'user' });
    }
  }
  return out;
}

/** 非数组名单降级空集 */
function toStringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * 共享启用判定：disabledServers 最高；enabled:false 除非在 forcedEnabled 中；
 * 其余视为启用。禁用压过启用。
 * @param entry 发现条目（名称 + 源声明启用态）
 * @param lists 用户级名单
 */
export function isMcpServerEnabled(
  entry: Pick<DiscoveredSourceServer, 'name' | 'enabled'>,
  lists: SourceNameLists,
): boolean {
  const disabled = new Set(
    toStringList(lists.disabledServers).map((name) => normalizeMcpServerName(name.trim())),
  );
  const forced = new Set(
    toStringList(lists.forcedEnabled).map((name) => normalizeMcpServerName(name.trim())),
  );
  const key = normalizeMcpServerName(entry.name);
  if (disabled.has(key)) return false;
  if (entry.enabled === false && !forced.has(key)) return false;
  return true;
}

/**
 * 名单语义解析（suppress 名单化）：
 * disabledServers 命中即抑制；enabled:false 且不在 forcedEnabled 同抑制；
 * 名单形态损坏降级为空集（不抛出，不拖垮整源发现）。
 * @param entries 发现条目
 * @param lists 用户级名单
 * @returns 抑制集 + 通过名单门条目
 */
export function resolveSourceNameLists(
  entries: readonly DiscoveredSourceServer[],
  lists: SourceNameLists,
): SourceNameListResult {
  const suppressed = new Set<string>();
  const eligible: DiscoveredSourceServer[] = [];
  for (const entry of entries) {
    if (isMcpServerEnabled(entry, lists)) {
      eligible.push(entry);
    } else {
      suppressed.add(normalizeMcpServerName(entry.name));
    }
  }
  return { suppressed, eligible };
}

/**
 * 单条装配决策：
 * - 项目源 scope 关闭 → skip-scope（附 warning）；
 * - 未信任 stdio → skip-pending-trust（附 warning，不静默——信任门必须用户确认）；
 * - 其余（受信任 stdio / 任意远程）→ mount。
 * @param entry 装配候选（传输 + 信任事实）
 * @param configPath 来源配置文件（warning 留痕用）
 * @param options includeProjectConfig 项目源开关（缺省 true）
 */
export function resolveAssemblyDecision(
  entry: { transport: string; isTrusted?: boolean },
  configPath: string,
  options?: { includeProjectConfig?: boolean },
): AssemblyDecision {
  if (options?.includeProjectConfig === false) {
    return {
      action: 'skip-scope',
      warning: `[McpSourceDiscovery] 项目源关闭（includeProjectConfig=false），跳过来自 ${configPath} 的 server`,
    };
  }
  if (entry.transport === 'stdio' && entry.isTrusted !== true) {
    return {
      action: 'skip-pending-trust',
      warning: `[McpSourceDiscovery] 工作区 server "${configPath}" 含未信任 stdio 条目，等待用户确认信任后挂载`,
    };
  }
  return { action: 'mount' };
}

/**
 * 构造待确认数据面条目（信任门 UI 数据契约；渲染层可直接消费）。
 * @param entry 发现条目
 * @param reason 待确认原因（当前仅 trust）
 */
export function buildPendingConfirmationEntry(
  entry: Pick<DiscoveredSourceServer, 'name' | 'configPath' | 'transport'>,
  reason: PendingConfirmationReason,
): PendingConfirmationEntry {
  return {
    name: entry.name,
    configPath: entry.configPath,
    transport: entry.transport,
    reason,
    state: 'pending',
  };
}

/**
 * 发现制聚合：名单门 → scope 整源剔除 → capability 三态聚合（已保存配置最高优先级）。
 * shadow/suppress/pending 全部留痕 warning（装配侧外发，不静默）。
 * @param params 聚合入参
 */
export async function aggregateDiscoveredSources(
  params: AggregateSourceDiscoveryParams,
): Promise<SourceDiscoveryAggregate> {
  const warnings: string[] = [];
  const discovered = params.discovered;

  // info 名单门：suppress 名单化（disabled/forcedEnabled）
  let lists: SourceNameLists = { disabledServers: [], forcedEnabled: [] };
  if (params.readUserLists) {
    try {
      lists = await params.readUserLists();
    } catch (err) {
      // info 名单读取失败降级空名单（不拖垮整源发现），留痕
      warnings.push(`[McpSourceDiscovery] 用户 MCP 名单读取失败，已降级为空名单: ${String(err)}`);
    }
  }
  const { suppressed: suppressedKeys, eligible } = resolveSourceNameLists(discovered, lists);
  const suppressed: DiscoveredSourceServer[] = discovered.filter(
    (entry) => suppressedKeys.has(normalizeMcpServerName(entry.name)) && eligible.every((e) => e !== entry),
  );

  // info scope 整源剔除（先于去重：项目源关闭时项目条目不得 shadow 任何条目）
  const includeProjectConfig = params.includeProjectConfig !== false;
  const scopedEligible = includeProjectConfig ? eligible : [];

  // info capability 三态聚合：已保存配置 provider 最高优先级 + 工作区/用户级来源按优先级插序
  const byProvider = new Map<string, DiscoveredSourceServer[]>();
  for (const entry of scopedEligible) {
    const id = `${entry.source}:${entry.configPath}`;
    const list = byProvider.get(id) ?? [];
    list.push(entry);
    byProvider.set(id, list);
  }
  const workspaceProviders: Array<CapabilityProviderInput<DiscoveredSourceServer>> = [
    ...WORKSPACE_MCP_CONFIG_PATHS,
  ]
    .map((relPath, index) => ({ relPath, index, id: `workspace:${relPath}` }))
    .filter(({ id }) => byProvider.has(id))
    .map(({ relPath, index, id }) => ({
      id,
      displayName: relPath,
      priority: 90 - index,
      items: byProvider.get(id) ?? [],
    }));
  // info 用户级来源优先级低于项目源但高于内置兜底
  const userProviders: Array<CapabilityProviderInput<DiscoveredSourceServer>> = [...USER_MCP_CONFIG_PATHS]
    .map((relPath, index) => ({ relPath, index, id: `user:${relPath}` }))
    .filter(({ id }) => byProvider.has(id))
    .map(({ relPath, index, id }) => ({
      id,
      displayName: `~/${relPath}`,
      priority: 60 - index,
      items: byProvider.get(id) ?? [],
    }));
  const storedItems = (params.storedServers ?? []).map(
    (server): DiscoveredSourceServer => ({
      name: server.name,
      transport: (server.transport === 'stdio' || server.transport === 'sse' || server.transport === 'streamableHttp'
        ? server.transport
        : 'streamableHttp') as DiscoveredSourceServer['transport'],
      ...(server.command ? { command: server.command } : {}),
      args: [...(server.args ?? [])],
      env: { ...(server.env ?? {}) },
      ...(server.baseUrl ? { baseUrl: server.baseUrl } : {}),
      headers: { ...(server.headers ?? {}) },
      configPath: 'stored',
      source: 'workspace',
    }),
  );
  const storedProvider: CapabilityProviderInput<DiscoveredSourceServer> = {
    id: 'stored',
    displayName: '已保存配置',
    priority: 100,
    items: storedItems,
  };
  const providers = insertProviderByPriority([...workspaceProviders, ...userProviders], storedProvider);
  const aggregation = aggregateCapabilityItems<DiscoveredSourceServer>({
    providers,
    keyOf: (item) => normalizeMcpServerName(item.name) || undefined,
    equivalent: isEquivalentMcpServerEntry,
  });

  // info 存活集只取工作区来源条目（已保存配置条目不回投装配面）
  const survivors: DiscoveredSourceServer[] = aggregation.survivors.filter(
    (item) => item._source.providerId !== 'stored',
  );

  // info 留痕：被遮蔽 / 被抑制逐条 warning（R2 冲突留痕；不再无声消失）
  for (const item of aggregation.shadowed) {
    const key = normalizeMcpServerName(item.name);
    const winner =
      aggregation.survivors.find((s) => normalizeMcpServerName(s.name) === key) ??
      aggregation.survivors.find((s) => isEquivalentMcpServerEntry(s, item));
    warnings.push(
      `[McpSourceDiscovery] server "${item.name}"（${item.configPath}）被 ${
        winner ? `${winner.name}（${winner.configPath}）` : item._source.providerId
      } 同名/等价遮蔽，跳过直连装配`,
    );
  }
  for (const item of suppressed) {
    warnings.push(`[McpSourceDiscovery] server "${item.name}"（${item.configPath}）在禁用名单或源声明禁用，已抑制`);
  }

  // info 待确认：未信任 stdio 直连条目 → pending 数据面 + warning（R1 不静默）
  const pendingConfirmations: PendingConfirmationEntry[] = [];
  for (const item of survivors) {
    const decision = resolveAssemblyDecision(item, item.configPath, { includeProjectConfig });
    if (decision.action === 'skip-pending-trust') {
      pendingConfirmations.push(buildPendingConfirmationEntry(item, 'trust'));
      warnings.push(`[McpSourceDiscovery] 工作区 server "${item.name}"（${item.configPath}）为未信任 stdio，待用户确认信任`);
    } else if (decision.warning) {
      warnings.push(decision.warning);
    }
  }

  if (warnings.length > 0) {
    for (const message of warnings) {
      aiLogger.warn(message);
    }
  }
  return {
    survivors,
    shadowed: [...aggregation.shadowed],
    suppressed,
    warnings,
    pendingConfirmations,
  };
}
