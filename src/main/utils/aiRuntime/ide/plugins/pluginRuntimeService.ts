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
  collectMcpServers,
  collectSkillItemsFromDir,
  mergeSkillsBySlug,
  pluginDisplayName,
  resolveAgentPaths,
  resolveContributionPaths,
  type PluginCommandItem,
  type PluginContributionView,
  type PluginLspServerItem,
  type PluginMcpServerItem,
  type PluginSkillItem,
} from './pluginContribution';
import {
  arbitratePluginContributions,
  type PluginContributionCandidate,
  type PluginContributionConflict,
} from './pluginContributionArbitration';
import { loadScopedServersForPluginDir } from './loadPluginLspConfig';
import {
  parsePluginExtendedContributions,
  type PluginHookItem,
  type PluginSettingItem,
  type PluginToolItem,
} from './pluginContributionExtended';
import { registerPluginSettingDefinitions } from './pluginSettingsRegistration';
import { getPluginDiscoveryVersion } from './pluginDiscoveryVersion';
import { buildPluginRuntimeCacheKey } from './pluginProjectScopeCore';
import { verifyInstalledPluginIntegrity } from './pluginIntegrityCore';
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
import { aiLogger } from '../../../logger';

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
  /** 全部 LSP server 贡献 */
  lspServers: PluginLspServerItem[];
  /** 贡献冲突记录（项目域优先，同域先到先得） */
  contributionConflicts: PluginContributionConflict[];
  /** 全部工具贡献 */
  tools: PluginToolItem[];
  /** 全部钩子贡献 */
  hooks: PluginHookItem[];
  /** 全部设置贡献 */
  settings: PluginSettingItem[];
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
export function readContributionForPluginDir(pluginDir: string, scope: 'user' | 'project'): PluginContributionView | null {
  const manifestPath = resolvePluginManifestPathSync(pluginDir);
  if (!manifestPath) {
    return null;
  }
  const installMeta = readYunaPluginInstallMetaSync(pluginDir);
  if (installMeta?.disabled === true) {
    return null;
  }
  // info 哈希锁定：安装后内容被篡改时不产生任何贡献
  if (!verifyInstalledPluginIntegrity(pluginDir, installMeta?.digest)) {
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
    // info 扩展贡献解析：工具/钩子/设置逐条隔离，非法声明只跳过自身并记录错误
    const extended = parsePluginExtendedContributions({
      contribution: parsed.contribution,
      pluginKey: parsed.pluginId,
      origin: scope,
    });
    return {
      pluginId: contributionKey,
      pluginName: parsed.name,
      installDir: pluginDir,
      scope,
      skills,
      commands,
      mcpServers: [],
      lspServers: [],
      tools: extended.tools,
      hooks: extended.hooks,
      settings: extended.settings,
      contributionErrors: extended.errors,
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
  return {
    pluginId: contributionKey,
    pluginName,
    installDir: pluginDir,
    scope,
    skills: mergeSkillsBySlug([...claudeSkills, ...codexSkills], agentSkills),
    commands,
    mcpServers,
    lspServers: [],
    tools: [],
    hooks: [],
    settings: [],
    contributionErrors: [],
  };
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

/** 为单个插件附加 LSP 贡献（与 LSP 生效链路共用同一加载器） */
async function attachLspContributions(plugins: PluginContributionView[]): Promise<void> {
  for (const plugin of plugins) {
    const scoped = await loadScopedServersForPluginDir(plugin.installDir).catch(() => ({}));
    const prefix = `plugin:${plugin.pluginName}:`;
    plugin.lspServers = Object.entries(scoped)
      .map(([id, config]) => ({
        id,
        name: id.startsWith(prefix) ? id.slice(prefix.length) : id,
        command: config.command,
        args: config.args,
        extensionToLanguage: config.extensionToLanguage,
        env: config.env,
        workspaceFolder: config.workspaceFolder,
        cwdRelative: config.cwdRelative,
        requestTimeoutMs: config.requestTimeoutMs,
        isLinter: config.isLinter,
        pluginSourceName: plugin.pluginName,
        origin: plugin.scope,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }
}

/** 构造贡献候选（统一冲突键口径） */
function buildContributionCandidates(
  plugins: readonly PluginContributionView[],
): PluginContributionCandidate<AnyContributionItem>[] {
  const candidates: PluginContributionCandidate<AnyContributionItem>[] = [];
  const base = (plugin: PluginContributionView) => ({
    scope: plugin.scope,
    pluginName: plugin.pluginName,
    pluginId: plugin.pluginId,
  });
  for (const plugin of plugins) {
    for (const skill of plugin.skills) {
      candidates.push({
        item: skill,
        key: skill.slug,
        type: skill.pluginSourceKind === 'agent' ? 'agent' : 'skill',
        ...base(plugin),
      });
    }
    for (const command of plugin.commands) {
      candidates.push({ item: command, key: command.slash, type: 'command', ...base(plugin) });
    }
    for (const server of plugin.mcpServers) {
      candidates.push({ item: server, key: server.name, type: 'mcp', ...base(plugin) });
    }
    for (const server of plugin.lspServers) {
      candidates.push({ item: server, key: server.id, type: 'lsp', ...base(plugin) });
    }
    for (const tool of plugin.tools ?? []) {
      candidates.push({ item: tool, key: tool.name, type: 'tool', ...base(plugin) });
    }
    for (const hook of plugin.hooks ?? []) {
      candidates.push({ item: hook, key: hook.name, type: 'hook', ...base(plugin) });
    }
    for (const setting of plugin.settings ?? []) {
      candidates.push({ item: setting, key: setting.id, type: 'setting', ...base(plugin) });
    }
  }
  return candidates;
}

/** 贡献联合类型（裁决结果统一形状） */
type AnyContributionItem =
  | PluginSkillItem
  | PluginCommandItem
  | PluginMcpServerItem
  | PluginLspServerItem
  | PluginToolItem
  | PluginHookItem
  | PluginSettingItem;

/** 按类型筛选裁决后的贡献 */
function pickContributionType<T extends AnyContributionItem>(
  items: readonly AnyContributionItem[],
  predicate: (item: AnyContributionItem) => boolean,
): T[] {
  return items.filter(predicate) as T[];
}

/** 聚合贡献为扁平运行态（项目域优先，同域先到先得） */
function aggregatePluginState(plugins: PluginContributionView[]): PluginRuntimeState {
  const arbitration = arbitratePluginContributions(buildContributionCandidates(plugins));
  const items = arbitration.items;
  return {
    plugins,
    skills: pickContributionType<PluginSkillItem>(items, (item) => 'slug' in item),
    commands: pickContributionType<PluginCommandItem>(items, (item) => 'slash' in item),
    mcpServers: pickContributionType<PluginMcpServerItem>(items, (item) => 'transport' in item),
    lspServers: pickContributionType<PluginLspServerItem>(items, (item) => 'extensionToLanguage' in item),
    contributionConflicts: arbitration.conflicts,
    tools: pickContributionType<PluginToolItem>(items, (item) => 'inputSchema' in item),
    hooks: pickContributionType<PluginHookItem>(items, (item) => 'kind' in item && 'timeoutMs' in item),
    settings: pickContributionType<PluginSettingItem>(items, (item) => 'defaultValue' in item),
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
  const cacheKey = buildPluginRuntimeCacheKey({
    discoveryVersion: getPluginDiscoveryVersion(),
    workspaceRoot,
    userPluginsRoot: userRoot,
    overridesKey: pluginMcpOverridesCacheKey(overrides),
  });
  if (runtimeCache && runtimeCache.key === cacheKey) {
    return runtimeCache.state;
  }
  const plugins = [...scanContributionsInRoot(userRoot, 'user'), ...scanContributionsInRoot(projectRoot, 'project')];
  // info LSP 贡献与生效链路共用加载器，确保运行态可见五类贡献
  await attachLspContributions(plugins);
  const baseState = aggregatePluginState(plugins);
  const state: PluginRuntimeState = {
    ...baseState,
    mcpServers: applyPluginMcpOverrides(baseState.mcpServers, overrides),
  };
  // info 插件设置声明注册（幂等；失败只记录不影响运行态聚合）
  try {
    const registration = registerPluginSettingDefinitions(state.settings);
    if (registration.errors.length > 0) {
      aiLogger.warn(
        `[ide-plugin] 插件设置注册部分失败: ${registration.errors.join('；')}`,
      );
    }
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] 插件设置注册失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  runtimeCache = { key: cacheKey, state };
  return state;
}

/**
 * 强制失效运行态聚合缓存（下次 getPluginRuntimeState 重扫盘）
 * info 信任切换等元数据写入若与运行态读取分属不同模块副本（打包分块），
 * 版本号 bump 可能不传播；元数据写入方显式失效兜底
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
