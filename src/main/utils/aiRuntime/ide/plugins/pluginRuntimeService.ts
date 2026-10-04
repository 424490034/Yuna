/**
 * pluginRuntimeService — 插件运行态聚合（skills/commands/agents/MCP 贡献）
 *
 * 职责：
 *   1. 扫描用户/项目双域已安装插件，识别双生态清单（claude/codex）与自有 async.plugin.json 格式
 *   2. 聚合 skills（frontmatter 元数据）、commands（目录递归扫描）、agents、MCP server 贡献
 *   3. pluginMcpOverrides 门控（enabled/autoStart 覆盖）+ 三键缓存（发现版本/工作区/overrides）
 *   4. 导出 mergeAgentWithPluginRuntime / getEffectiveMcpServerConfigs 供宿主会话接线
 *
 * 依赖注入：用户插件根与 overrides 经 Provider 注册（由 PluginManagerService 初始化），
 * 本模块不反向依赖 PluginManagerService，避免循环引用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { parsePluginManifest, type ParsedPluginManifest } from './pluginCore';
import {
  asStringArray,
  buildContributionKey,
  collectAgentItemsFromPaths,
  collectCommandItems,
  collectDshPluginItems,
  collectMcpServers,
  collectSkillItemsFromDir,
  mergeSkillsBySlug,
  pluginDisplayName,
  resolveAgentPaths,
  resolveContributionPaths,
  type PluginCommandItem,
  type PluginContributionView,
  type PluginDshPluginItem,
  type PluginMcpServerItem,
  type PluginSkillItem,
} from './pluginContribution';
import { getPluginDiscoveryVersion } from './pluginDiscoveryVersion';
import {
  isLegacyYunaManifestPath,
  pluginContentRootFromManifestPath,
  readJsonFile,
  readYunaPluginInstallMetaSync,
  resolveClaudePluginManifestPathSync,
  resolveCodexPluginManifestPathSync,
  resolvePluginManifestPathSync,
} from './pluginFs';
import type { McpServerConfig } from '../../mcp/types';

/** 插件 MCP override（按 server id 覆盖启停/自启） */
export interface PluginMcpOverride {
  /** 是否启用（停用后不进入生效配置） */
  enabled?: boolean;
  /** 是否自动启动 */
  autoStart?: boolean;
}

/** 插件 MCP overrides 映射（server id → override） */
export type PluginMcpOverridesMap = Record<string, PluginMcpOverride>;

/** 运行态聚合结果（渲染层 PluginRuntimeState 契约） */
export interface PluginRuntimeState {
  /** 各插件贡献明细 */
  plugins: PluginContributionView[];
  /** 全部技能贡献 */
  skills: PluginSkillItem[];
  /** 全部命令贡献 */
  commands: PluginCommandItem[];
  /** 全部 MCP server 贡献（override 已应用） */
  mcpServers: PluginMcpServerItem[];
  /** 全部 dsh cordis 插件贡献（已过信任门控；仅受信条目进入运行态） */
  dshPlugins: PluginDshPluginItem[];
}

/** claude/codex 生态插件清单（宽松解析） */
interface EcosystemPluginManifest {
  name?: unknown;
  version?: unknown;
  description?: unknown;
  disabled?: unknown;
  skills?: unknown;
  commands?: unknown;
  agents?: unknown;
  mcpServers?: unknown;
  /** dsh cordis 插件入口声明（相对插件根的 ESM 产物路径数组） */
  dshPlugins?: unknown;
  interface?: {
    displayName?: unknown;
  };
}

/** 运行态 Provider（用户插件根 + overrides 读取器） */
interface RuntimeProviders {
  /** 用户插件根读取器 */
  getUserRoot: () => string;
  /** overrides 读取器 */
  getOverrides: () => PluginMcpOverridesMap;
}

/** 模块级 Provider（缺省回落默认用户插件根与空 overrides） */
let runtimeProviders: RuntimeProviders = {
  getUserRoot: () => path.join(app.getPath('userData'), 'yuna-plugins'),
  getOverrides: () => ({}),
};

/** 注册运行态 Provider（由 PluginManagerService 初始化时调用） */
export function configurePluginRuntimeProviders(providers: RuntimeProviders): void {
  runtimeProviders = providers;
}

/** 运行态三键缓存（发现版本 + 工作区 + overrides 变化才重扫盘） */
let runtimeCache: {
  key: string;
  state: PluginRuntimeState;
} | null = null;

/** 工作区缓存键（规范化路径，跨盘符大小写稳定） */
function normalizeWorkspaceKey(workspaceRoot: string | null): string {
  return workspaceRoot ? path.resolve(workspaceRoot).replace(/\\/g, '/').toLowerCase() : '(none)';
}

/** 读取清单文件（宽松解析为生态清单对象） */
function readEcosystemManifest(filePath: string | null): EcosystemPluginManifest | null {
  if (!filePath) {
    return null;
  }
  const parsed = readJsonFile<unknown>(filePath);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  return parsed as EcosystemPluginManifest;
}

/** overrides 缓存键（排序拼接，任一字段变化即失效） */
export function pluginMcpOverridesCacheKey(overrides: PluginMcpOverridesMap): string {
  if (!overrides || typeof overrides !== 'object') {
    return '';
  }
  return Object.entries(overrides)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, override]) => {
      const enabled = typeof override?.enabled === 'boolean' ? String(override.enabled) : '';
      const autoStart = typeof override?.autoStart === 'boolean' ? String(override.autoStart) : '';
      return `${id}:${enabled}:${autoStart}`;
    })
    .join('|');
}

/** 应用 overrides 到 MCP server 列表（仅覆盖 enabled/autoStart 布尔字段） */
export function applyPluginMcpOverrides(servers: PluginMcpServerItem[], overrides: PluginMcpOverridesMap): PluginMcpServerItem[] {
  if (!overrides || typeof overrides !== 'object' || servers.length === 0) {
    return servers;
  }
  return servers.map((server) => {
    const override = overrides[server.id];
    if (!override || typeof override !== 'object') {
      return server;
    }
    return {
      ...server,
      ...(typeof override.enabled === 'boolean' ? { enabled: override.enabled } : {}),
      ...(typeof override.autoStart === 'boolean' ? { autoStart: override.autoStart } : {}),
    };
  });
}

/** 自有 async.plugin.json 格式清单 → 命令贡献项（内联声明转 PluginCommandItem） */
function commandItemsFromLegacyManifest(params: {
  parsed: ParsedPluginManifest;
  scope: 'user' | 'project';
  contributionKey: string;
  pluginName: string;
  pluginRoot: string;
}): PluginCommandItem[] {
  return params.parsed.commands.map((cmd) => ({
    id: `plugin-command:${params.contributionKey}:${cmd.slash.replace(/^\//, '').toLowerCase()}`,
    name: cmd.name,
    description: cmd.description || undefined,
    slash: cmd.slash.replace(/^\//, ''),
    body: cmd.body,
    invocation: 'prompt' as const,
    origin: params.scope,
    pluginSourceName: params.pluginName,
    pluginRootAbs: path.resolve(params.pluginRoot),
  }));
}

/** 读取单插件贡献（双生态 + 自有格式；停用插件返回 null） */
function readContributionForPluginDir(pluginDir: string, scope: 'user' | 'project'): PluginContributionView | null {
  const manifestPath = resolvePluginManifestPathSync(pluginDir);
  if (!manifestPath) {
    return null;
  }
  const installMeta = readYunaPluginInstallMetaSync(pluginDir);
  if (installMeta?.disabled === true) {
    return null;
  }
  const contributionKey = buildContributionKey(scope, pluginDir);
  const pluginRoot = pluginContentRootFromManifestPath(manifestPath);

  // info 自有 async.plugin.json 格式：skillsDir + 内联命令 + commands 目录约定
  if (isLegacyYunaManifestPath(manifestPath)) {
    const raw = readJsonFile<unknown>(manifestPath);
    if (!raw) {
      return null;
    }
    const parsed = parsePluginManifest(path.basename(pluginDir), JSON.stringify(raw));
    if (!parsed.ok) {
      return null;
    }
    const skills = collectSkillItemsFromDir({
      dirPath: path.join(pluginRoot, parsed.skillsDir),
      pluginRoot,
      scope,
      pluginName: parsed.name,
      contributionKey,
    });
    const commands = [
      ...commandItemsFromLegacyManifest({ parsed, scope, contributionKey, pluginName: parsed.name, pluginRoot }),
      ...collectCommandItems({
        declaredPaths: ['commands'],
        pluginRoot,
        scope,
        pluginName: parsed.name,
        contributionKey,
      }),
    ];
    return {
      pluginId: contributionKey,
      pluginName: parsed.name,
      installDir: pluginDir,
      scope,
      skills,
      commands,
      mcpServers: [],
      dshPlugins: collectDshPluginsGated({
        declaredPaths: asStringArray(raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>).dshPlugins : undefined),
        trusted: installMeta?.dshPluginsTrusted === true,
        pluginRoot,
        scope,
        pluginName: parsed.name,
        contributionKey,
      }),
    };
  }

  // info 双生态格式：claude 声明 skills/commands/agents；codex 声明 skills/mcpServers/interface
  const claudeManifest = readEcosystemManifest(resolveClaudePluginManifestPathSync(pluginDir));
  const codexManifest = readEcosystemManifest(resolveCodexPluginManifestPathSync(pluginDir));
  const manifestDisabled = claudeManifest?.disabled === true || codexManifest?.disabled === true;
  if (manifestDisabled) {
    return null;
  }
  const pluginName = pluginDisplayName({
    installDir: pluginDir,
    metaName: installMeta?.pluginName,
    claudeManifestName: typeof claudeManifest?.name === 'string' ? claudeManifest.name : null,
    codexManifestName: typeof codexManifest?.name === 'string' ? codexManifest.name : null,
    codexDisplayName:
      typeof codexManifest?.interface?.displayName === 'string' ? codexManifest.interface.displayName : null,
  });
  // info Claude 官方插件规范：skills/commands/agents 声明字段可选，未声明（或空数组）时回退约定目录
  // info （官方市场插件普遍不声明字段，仅依赖 <root>/skills、<root>/commands、<root>/agents 约定布局）
  const claudeSkillPaths = resolveContributionPaths(claudeManifest?.skills, 'skills');
  const claudeSkills = claudeManifest
    ? claudeSkillPaths.flatMap((declaredPath) =>
        collectSkillItemsFromDir({
          dirPath: path.resolve(pluginRoot, declaredPath),
          pluginRoot,
          scope,
          pluginName,
          contributionKey,
        }),
      )
    : [];
  const codexSkills = codexManifest
    ? asStringArray(codexManifest.skills).flatMap((declaredPath) =>
        collectSkillItemsFromDir({
          dirPath: path.resolve(pluginRoot, declaredPath),
          pluginRoot,
          scope,
          pluginName,
          contributionKey,
        }),
      )
    : [];
  const agentSkills = claudeManifest
    ? collectAgentItemsFromPaths({
        declaredPaths: resolveAgentPaths(claudeManifest.agents, pluginRoot),
        pluginRoot,
        scope,
        pluginName,
        contributionKey,
      })
    : [];
  const commands = claudeManifest
    ? collectCommandItems({
        declaredPaths: resolveContributionPaths(claudeManifest.commands, 'commands'),
        pluginRoot,
        scope,
        pluginName,
        contributionKey,
      })
    : [];
  const mcpServers =
    codexManifest && typeof codexManifest.mcpServers === 'string'
      ? collectMcpServers({
          declaredPath: codexManifest.mcpServers,
          pluginRoot,
          scope,
          pluginName,
          contributionKey,
        })
      : [];
  // info dsh 插件贡献（claude/codex 清单 dshPlugins 字段；信任门控未放行时返回空）
  const dshPlugins = collectDshPluginsGated({
    declaredPaths: [
      ...asStringArray(claudeManifest?.dshPlugins),
      ...asStringArray(codexManifest?.dshPlugins),
    ],
    trusted: installMeta?.dshPluginsTrusted === true,
    pluginRoot,
    scope,
    pluginName,
    contributionKey,
  });
  return {
    pluginId: contributionKey,
    pluginName,
    installDir: pluginDir,
    scope,
    skills: mergeSkillsBySlug([...claudeSkills, ...codexSkills], agentSkills),
    commands,
    mcpServers,
    dshPlugins,
  };
}

/**
 * 收集 dsh 插件贡献（信任门控：未受信插件的代码级贡献不进入运行态）
 * 代码级贡献在 dsh 子进程内运行（完整 Node 能力），必须显式信任后加载
 */
function collectDshPluginsGated(params: {
  declaredPaths: string[];
  trusted: boolean;
  pluginRoot: string;
  scope: 'user' | 'project';
  pluginName: string;
  contributionKey: string;
}): PluginDshPluginItem[] {
  if (params.declaredPaths.length === 0 || !params.trusted) {
    return [];
  }
  return collectDshPluginItems({
    declaredPaths: params.declaredPaths,
    pluginRoot: params.pluginRoot,
    scope: params.scope,
    pluginName: params.pluginName,
    contributionKey: params.contributionKey,
  });
}

/** 扫描某插件根目录下全部贡献（目录缺失返回空数组） */
function scanContributionsInRoot(root: string | null, scope: 'user' | 'project'): PluginContributionView[] {
  if (!root || !isRecognizedDirectoryRoot(root)) {
    return [];
  }
  const out: PluginContributionView[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const pluginDir = path.join(root, entry.name);
    const contribution = readContributionForPluginDir(pluginDir, scope);
    if (contribution) {
      out.push(contribution);
    }
  }
  return out.sort((a, b) => a.pluginName.localeCompare(b.pluginName));
}

/** 根目录存在性判断（含目录类型校验） */
function isRecognizedDirectoryRoot(root: string): boolean {
  try {
    return fs.existsSync(root) && fs.statSync(root).isDirectory();
  } catch {
    return false;
  }
}

/** 聚合贡献为扁平运行态（user 技能在前，project 命令在前） */
function aggregatePluginState(plugins: PluginContributionView[]): PluginRuntimeState {
  const pluginSkillsUser = plugins.filter((plugin) => plugin.scope === 'user').flatMap((plugin) => plugin.skills);
  const pluginSkillsProject = plugins.filter((plugin) => plugin.scope === 'project').flatMap((plugin) => plugin.skills);
  const pluginCommandsProject = plugins.filter((plugin) => plugin.scope === 'project').flatMap((plugin) => plugin.commands);
  const pluginCommandsUser = plugins.filter((plugin) => plugin.scope === 'user').flatMap((plugin) => plugin.commands);
  const pluginMcpServers = plugins.flatMap((plugin) => plugin.mcpServers);
  const pluginDshPlugins = plugins.flatMap((plugin) => plugin.dshPlugins);
  return {
    plugins,
    skills: [...pluginSkillsUser, ...pluginSkillsProject],
    commands: [...pluginCommandsProject, ...pluginCommandsUser],
    mcpServers: pluginMcpServers,
    dshPlugins: pluginDshPlugins,
  };
}

/** 项目插件根解析（工作区 .yuna/plugins；动态 import 规避循环依赖） */
async function resolveProjectPluginsRoot(workspaceRoot: string | null): Promise<string | null> {
  if (workspaceRoot && workspaceRoot.trim()) {
    return path.join(path.resolve(workspaceRoot), '.yuna', 'plugins');
  }
  try {
    const { readIdeWorkspaceRoot } = (await import('../../../nodeServer/server/ideAsync/workspaceRpc')) as {
      readIdeWorkspaceRoot: () => string | null;
    };
    const root = readIdeWorkspaceRoot();
    return root ? path.join(root, '.yuna', 'plugins') : null;
  } catch {
    return null;
  }
}

/** 显式参数（测试或特殊调用方可覆盖 Provider 缺省） */
export interface GetRuntimeStateOptions {
  /** 用户插件根（缺省用 Provider） */
  userPluginsRoot?: string;
  /** overrides 映射（缺省用 Provider） */
  overrides?: PluginMcpOverridesMap;
}

/**
 * 获取插件运行态（三键缓存：发现版本 + 工作区 + overrides）
 * @param workspaceRoot 工作区根（null 表示无工作区）
 * @param options 可选覆盖（用户插件根/overrides）
 */
export async function getPluginRuntimeState(workspaceRoot: string | null, options?: GetRuntimeStateOptions): Promise<PluginRuntimeState> {
  const projectRoot = await resolveProjectPluginsRoot(workspaceRoot);
  const userRoot = options?.userPluginsRoot ?? runtimeProviders.getUserRoot();
  const overrides = options?.overrides ?? runtimeProviders.getOverrides();
  const cacheKey = `${getPluginDiscoveryVersion()}|${normalizeWorkspaceKey(workspaceRoot)}|${pluginMcpOverridesCacheKey(overrides)}`;
  if (runtimeCache && runtimeCache.key === cacheKey) {
    return runtimeCache.state;
  }
  const plugins = [...scanContributionsInRoot(userRoot, 'user'), ...scanContributionsInRoot(projectRoot, 'project')];
  const baseState = aggregatePluginState(plugins);
  const state: PluginRuntimeState = {
    ...baseState,
    mcpServers: applyPluginMcpOverrides(baseState.mcpServers, overrides),
  };
  runtimeCache = { key: cacheKey, state };
  return state;
}

/**
 * 强制失效运行态聚合缓存（下次 getPluginRuntimeState 重扫盘）
 * info 信任切换等元数据写入若与运行态读取分属不同模块副本（打包分块），
 * 版本号 bump 可能不传播；调用方（如 setPluginDshTrusted 链路）显式失效兜底
 */
export function invalidatePluginRuntimeCache(): void {
  runtimeCache = null;
}

/**
 * 将插件运行态合并进宿主轮次定制（skills 按 slug 合并：宿主项覆盖插件项；commands 追加在宿主命令之后）
 * 泛型按宿主最小结构约束（技能需 slug/content，命令需 name/slash/body），兼容宿主自有类型
 * @param agent 宿主定制（skills/commands 为可选字段）
 * @param workspaceRoot 工作区根
 * @param options 可选覆盖（用户插件根/overrides；缺省用 Provider）
 */
export function mergeAgentWithPluginRuntime<
  S extends { slug?: string; content: string },
  C extends { name: string; slash: string; body: string; invocation?: 'template' | 'prompt'; description?: string },
  T extends { skills?: S[]; commands?: C[] },
>(
  agent: T | undefined,
  workspaceRoot: string | null,
  options?: GetRuntimeStateOptions,
): Promise<T & { skills: Array<S | PluginSkillItem>; commands: Array<C | PluginCommandItem> }> {
  const base = agent ?? ({} as T);
  return getPluginRuntimeState(workspaceRoot, options).then((runtime) => ({
    ...base,
    skills: mergeSkillsBySlug(runtime.skills, base.skills ?? []),
    commands: [...(base.commands ?? []), ...runtime.commands],
  }));
}

/**
 * 获取生效 MCP server 配置（用户配置在前 + 插件贡献在后）
 * @param userServers 宿主用户配置的 server 列表
 * @param workspaceRoot 工作区根
 * @param options 可选覆盖（用户插件根/overrides；缺省用 Provider）
 */
export async function getEffectiveMcpServerConfigs(
  userServers: PluginMcpServerItem[] | undefined,
  workspaceRoot: string | null,
  options?: GetRuntimeStateOptions,
): Promise<PluginMcpServerItem[]> {
  const runtime = await getPluginRuntimeState(workspaceRoot, options);
  return [...(userServers ?? []), ...runtime.mcpServers];
}

/** 插件贡献转换为主进程 MCP store 配置形状（含 pluginManaged 扩展标记） */
export type PluginStoreMcpServerConfig = McpServerConfig & {
  /** 插件托管标记（store 层据此拦截写操作） */
  pluginManaged?: boolean;
  /** 插件来源展示名 */
  pluginSourceName?: string;
  /** 声明文件相对路径 */
  pluginSourceRelPath?: string;
};

/** 插件贡献 → 主进程 McpServerConfig（store 层合并用；停用项 autoStart 一并置否） */
export async function collectPluginMcpServerConfigs(workspaceRoot: string | null): Promise<PluginStoreMcpServerConfig[]> {
  const runtime = await getPluginRuntimeState(workspaceRoot);
  return runtime.mcpServers.map((server) => ({
    id: server.id,
    name: server.name,
    transport: server.transport === 'http' ? 'streamableHttp' : server.transport,
    command: server.command,
    args: server.args,
    env: server.env,
    baseUrl: server.url,
    headers: server.headers,
    autoStart: (server.autoStart ?? true) && server.enabled,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 5000,
    isActive: server.enabled,
    shareWithOpenclaw: true,
    timeout: server.timeout,
    longRunning: false,
    isBuiltin: false,
    source: 'imported' as const,
    createdAt: 0,
    updatedAt: 0,
    pluginManaged: true,
    pluginSourceName: server.pluginSourceName,
    pluginSourceRelPath: server.pluginSourceRelPath,
  }));
}
