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
import type { ParsedPluginManifest } from './pluginCore';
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
import { buildPluginRuntimeCacheKey, isPathInsidePluginRoot } from './pluginProjectScopeCore';
import { pluginContentRootFromManifestPath, readCordisPackageMetaSync } from './pluginFs';
import { readPluginDirSnapshotSync } from './pluginDirSnapshot';
import { getCordisContributionVersion } from './cordis/cordisContributionRegistry';
import {
  cordisLlmModelEntryId,
  getCordisLlmProviderOwner,
  listCordisLlmModels,
  setCordisLlmModelsInvalidator,
} from './cordis/cordisLlmModelsRegistry';
import { listActivationEntries } from './cordis/cordisActivationRegistry';
import { getPluginLoaderInventoryVersion } from './cordis/pluginInventory';
import { cordisPluginIdFor } from './cordis/cordisPluginId';
import { isIdeProjectedProviderId } from './cordis/services/cordisLlmPiAiBridge';
import {
  projectCordisContributions,
  toPluginCommandItems,
  toPluginSkillItems,
  toPluginToolItems,
} from './cordis/aggregateBridge';
import { filterByGate } from './cordis/cordisContributionTypes';
import { readActivatedWorkflow } from './workflow/workflowActivationRegistry';
import type { McpServerConfig } from '../../mcp/types';
import type { PluginModelEntryView } from '../../../../../renderer/packages/ide/src/features/yuna/types/pluginRuntimeTypes';
import { aiLogger } from '../../../logger';
import { parseWorkflowContribution } from './workflow/workflowContributionCore';
import { getSharedPluginState } from './sharedPluginState';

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
  /** 插件注册的 LLM 模型（cordis 注册表快照投影，本阶段仅展示） */
  models: PluginModelEntryView[];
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

/**
 * 运行态缓存条目（有界多槽：切工作区后回切可直接命中，避免重复扫盘）
 */
interface RuntimeCacheEntry {
  /** 缓存键 */
  key: string;
  /** 聚合结果 */
  state: PluginRuntimeState;
  /** 最后访问序号（LRU 淘汰依据） */
  lastAccess: number;
}

/** 运行态缓存最多保留的工作区槽位数 */
const MAX_RUNTIME_CACHE_ENTRIES = 8;

/** 模块级 Provider 与运行态缓存（跨 chunk 共享单例） */
const runtimeServiceState = getSharedPluginState('pluginRuntimeService.state', () => ({
  /** 模块级 Provider（缺省回落默认用户插件根与空 overrides） */
  runtimeProviders: {
    getUserRoot: () => path.join(app.getPath('userData'), 'yuna-plugins'),
    getOverrides: () => ({}),
  } as RuntimeProviders,
  /** 运行态有界多槽缓存（键：发现版本 + 工作区 + 用户根 + overrides + cordis 版本） */
  runtimeCache: new Map<string, RuntimeCacheEntry>(),
  /** 缓存访问序号（LRU 淘汰依据） */
  runtimeCacheAccess: 0,
  /** 同键并发构建去重表（同键只扫盘一次） */
  runtimeInflight: new Map<string, Promise<PluginRuntimeState>>(),
  /** 缓存代次（失效时递增，在途构建完成后据此放弃回写陈旧结果） */
  runtimeCacheGeneration: 0,
}));

/** 注册运行态 Provider（由 PluginManagerService 初始化时调用） */
export function configurePluginRuntimeProviders(providers: RuntimeProviders): void {
  runtimeServiceState.runtimeProviders = providers;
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
  // info 清单/元数据/完整性结论来自共享目录快照：列表扫描与运行态扫描不再重复读取解析
  const snapshot = readPluginDirSnapshotSync(pluginDir);
  const installMeta = snapshot.installMeta;
  // info 停用与完整性锁定先于格式分支判定（cordis 包同样受这两条约束）
  if (installMeta?.disabled === true) {
    return null;
  }
  // info 哈希锁定：安装后内容被篡改时不产生任何贡献
  if (!snapshot.integrityOk) {
    return null;
  }
  const contributionKey = buildContributionKey(scope, pluginDir);
  // info cordis 插件包（无清单文件）：贡献由运行时注册后经聚合桥补齐，此处只产出基础视图
  if (!snapshot.manifestPath) {
    if (!snapshot.cordisPackage) {
      return null;
    }
    return {
      pluginId: contributionKey,
      pluginName: installMeta?.pluginName?.trim() || snapshot.cordisPackage.name,
      installDir: pluginDir,
      scope,
      skills: [],
      commands: [],
      mcpServers: [],
      lspServers: [],
      tools: [],
      hooks: [],
      settings: [],
      contributionErrors: [],
    };
  }
  const manifestPath = snapshot.manifestPath;
  const pluginRoot = pluginContentRootFromManifestPath(manifestPath);

  // info 自有 async.plugin.json 格式：skillsDir + 内联命令 + commands 目录约定
  if (snapshot.isLegacyManifest) {
    const parsed = snapshot.legacyParsed;
    if (!parsed || !parsed.ok) {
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
    // info 工作流声明归一（id 与 phases 必填，非法只记录错误不阻断其他贡献）
    const workflowParsed = parseWorkflowContribution({
      raw: extended.workflow,
      pluginId: contributionKey,
      installDir: pluginDir,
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
      ...(workflowParsed.workflow ? { workflow: workflowParsed.workflow } : {}),
      contributionErrors: [...extended.errors, ...workflowParsed.errors],
    };
  }

  // info 双生态格式：claude 声明 skills/commands/agents；codex 声明 skills/mcpServers/interface
  const claudeManifest = snapshot.claudeManifest as EcosystemPluginManifest | null;
  const codexManifest = snapshot.codexManifest as EcosystemPluginManifest | null;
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

/** 为单个插件附加 LSP 贡献（各插件并行加载，单插件异常隔离为空表） */
async function attachLspContributions(plugins: PluginContributionView[]): Promise<void> {
  await Promise.all(
    plugins.map(async (plugin) => {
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
    }),
  );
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
    // info 插件模型不在插件视图裁决链内：磁盘插件不产模型条目，初始为空由 cordis 合并层填充
    models: [],
  };
}

/**
 * cordis 工作区作用域过滤上下文
 *
 * 判定某 cordis 插件 id 是否归属其他工作区（外来 project 插件）；仅剔除外来 project
 * 插件贡献与模型，无磁盘归属的全局/内置贡献（官方 bundle 行、测试直注册）一律保留。
 */
interface CordisWorkspaceScopeFilter {
  /** 是否归属其他工作区（true 表示应从当前聚合口剔除） */
  isForeignPluginId: (pluginId: string) => boolean;
}

/**
 * 构造当前工作区的 cordis 作用域过滤上下文
 *
 * @param plugins 当前工作区扫描出的插件视图
 * @param projectRoot 当前工作区项目插件根（null 表示无工作区）
 * @returns 作用域过滤上下文
 */
function buildCordisWorkspaceScopeFilter(
  plugins: readonly PluginContributionView[],
  projectRoot: string | null,
): CordisWorkspaceScopeFilter {
  /** 安装目录 → 激活记录中的真实运行时行 id */
  const activationIdByInstallDir = new Map<string, string>();
  for (const entry of listActivationEntries()) {
    activationIdByInstallDir.set(path.resolve(entry.installDir), entry.pluginId);
  }
  /** 当前工作区全部插件对应的 cordis 运行时 id */
  const currentPluginIds = new Set<string>();
  for (const plugin of plugins) {
    if (!plugin.installDir) {
      continue;
    }
    const packageName = readCordisPackageMetaSync(plugin.installDir)?.name ?? undefined;
    const fallbackId = cordisPluginIdFor(plugin.installDir, {
      ...(packageName !== undefined ? { packageName } : {}),
      scope: plugin.scope,
    });
    const activationId = activationIdByInstallDir.get(path.resolve(plugin.installDir));
    currentPluginIds.add(activationId ?? fallbackId);
    currentPluginIds.add(fallbackId);
  }
  /** 激活记录归属其他工作区的 project 插件 id */
  const foreignActivationIds = new Set<string>();
  for (const entry of listActivationEntries()) {
    if (entry.scope !== 'project') {
      continue;
    }
    if (projectRoot && isPathInsidePluginRoot(entry.installDir, projectRoot)) {
      continue;
    }
    foreignActivationIds.add(entry.pluginId);
  }
  return {
    isForeignPluginId: (pluginId: string): boolean => {
      if (currentPluginIds.has(pluginId)) {
        return false;
      }
      // info 带 #project 后缀但非当前工作区插件：归属其他工作区项目插件
      if (pluginId.endsWith('#project')) {
        return true;
      }
      // info 无包名 project 插件 id 为目录哈希：按激活记录归属判定
      return foreignActivationIds.has(pluginId);
    },
  };
}

/**
 * 收集 cordis 运行时贡献（gated 投影后的三类条目，转宿主聚合口形状）
 *
 * @param scopeFilter 工作区作用域过滤上下文
 * @returns 工具/命令/技能三类宿主条目
 */
function collectCordisRuntimeContributions(scopeFilter: CordisWorkspaceScopeFilter): {
  tools: PluginToolItem[];
  commands: PluginCommandItem[];
  skills: PluginSkillItem[];
} {
  const snapshot = projectCordisContributions();
  const filtered = {
    tools: snapshot.tools.filter((tool) => !scopeFilter.isForeignPluginId(tool.pluginId)),
    commands: snapshot.commands.filter((command) => !scopeFilter.isForeignPluginId(command.pluginId)),
    skills: snapshot.skills.filter((skill) => !scopeFilter.isForeignPluginId(skill.pluginId)),
  };
  return {
    tools: toPluginToolItems(filtered),
    commands: toPluginCommandItems(filtered),
    skills: toPluginSkillItems(filtered),
  };
}

/**
 * cordis 注册表模型条目 → 宿主聚合口模型视图（实时权威读，官方语义）
 *
 * @param scopeFilter 工作区作用域过滤上下文
 * @returns 插件模型条目视图数组
 */
async function toPluginModelEntryViews(
  scopeFilter: CordisWorkspaceScopeFilter,
): Promise<PluginModelEntryView[]> {
  const entries = await listCordisLlmModels();
  // info 过滤 IDE 账号经 llm-pi-ai 投影产生的内部模型，保留 cordis 内置与第三方插件模型；
  // info 同时剔除归属其他工作区的 project 插件模型
  return entries
    .filter((entry) => {
      if (isIdeProjectedProviderId(entry.provider)) {
        return false;
      }
      const owner = getCordisLlmProviderOwner(entry.provider);
      return !(owner && scopeFilter.isForeignPluginId(owner));
    })
    .map((entry) => ({
      id: cordisLlmModelEntryId(entry.provider, entry.modelId),
      provider: entry.provider,
      providerName: entry.providerName,
      modelName: entry.modelName,
      ...(entry.description !== undefined ? { description: entry.description } : {}),
    }));
}

/**
 * 合并 cordis 贡献进磁盘扫描结果（同名以磁盘插件优先，cordis 条目去重后追加）
 *
 * @param base 磁盘扫描聚合结果
 * @param scopeFilter 工作区作用域过滤上下文
 * @returns 合并后的运行态
 */
async function mergeCordisContributions(
  base: PluginRuntimeState,
  scopeFilter: CordisWorkspaceScopeFilter,
): Promise<PluginRuntimeState> {
  const cordis = collectCordisRuntimeContributions(scopeFilter);
  const pluginModels = await toPluginModelEntryViews(scopeFilter);
  // info 早退判定纳入 models：仅模型变化时也要合并，避免空工具/命令/技能提前返回丢模型
  if (
    cordis.tools.length === 0 &&
    cordis.commands.length === 0 &&
    cordis.skills.length === 0 &&
    pluginModels.length === 0
  ) {
    return base;
  }
  const takenSkillSlugs = new Set(base.skills.map((skill) => skill.slug));
  const takenCommandSlashes = new Set(base.commands.map((command) => command.slash));
  const takenToolNames = new Set(base.tools.map((tool) => tool.name));
  const skills = [...base.skills, ...cordis.skills.filter((skill) => !takenSkillSlugs.has(skill.slug))];
  const commands = [...base.commands, ...cordis.commands.filter((command) => !takenCommandSlashes.has(command.slash))];
  const tools = [...base.tools, ...cordis.tools.filter((tool) => !takenToolNames.has(tool.name))];
  // info 插件模型按条目 id 去重（磁盘域不产模型条目，此处防御性兜底）
  const takenModelIds = new Set(base.models.map((model) => model.id));
  const models = [...base.models, ...pluginModels.filter((model) => !takenModelIds.has(model.id))];
  // info 面板按 plugins[] 展示各插件贡献数：cordis 来源需以插件粒度补齐视图
  const plugins = mergeCordisPluginViews(base.plugins, commands, skills, tools);
  return { ...base, plugins, tools, commands, skills, models };
}

/**
 * 为 cordis 来源构造插件视图条目（按 pluginId 分组贡献）
 *
 * @param basePlugins 磁盘扫描插件视图
 * @param commands 合并后的命令
 * @param skills 合并后的技能
 * @param tools 合并后的工具
 * @returns 合并后的插件视图
 */
function mergeCordisPluginViews(
  basePlugins: PluginContributionView[],
  commands: PluginCommandItem[],
  skills: PluginSkillItem[],
  tools: PluginToolItem[],
): PluginContributionView[] {
  /** cordis 插件 id → 视图（按贡献条目 id 前缀反查来源） */
  const byPluginId = new Map<string, PluginContributionView>();
  const ensureView = (pluginId: string): PluginContributionView => {
    let view = byPluginId.get(pluginId);
    if (!view) {
      view = {
        pluginId: `cordis:${pluginId}`,
        pluginName: pluginId,
        installDir: '',
        scope: 'user',
        skills: [],
        commands: [],
        mcpServers: [],
        lspServers: [],
        tools: [],
        hooks: [],
        settings: [],
        contributionErrors: [],
      };
      byPluginId.set(pluginId, view);
    }
    return view;
  };
  for (const skill of skills) {
    const pluginId = parseCordisOwner(skill.id, 'cordis-skill');
    if (pluginId) ensureView(pluginId).skills.push(skill);
  }
  for (const command of commands) {
    const pluginId = parseCordisOwner(command.id, 'cordis-command');
    if (pluginId) ensureView(pluginId).commands.push(command);
  }
  for (const tool of tools) {
    const pluginId = parseCordisOwner(tool.id, 'cordis-tool');
    if (pluginId) ensureView(pluginId).tools?.push(tool);
  }
  // info 运行时插件 id 由安装目录派生：命中已扫描插件时把贡献并入该插件视图，
  // info 避免同一插件在面板出现「磁盘卡片 + cordis 卡片」两份
  const activationIdByInstallDir = new Map<string, string>();
  for (const entry of listActivationEntries()) {
    activationIdByInstallDir.set(path.resolve(entry.installDir), entry.pluginId);
  }
  const viewByInstallDirPluginId = new Map<string, PluginContributionView>();
  for (const plugin of basePlugins) {
    if (!plugin.installDir) {
      continue;
    }
    // info 运行时 id 口径：包名优先 + project 域后缀（与激活编排 cordisPluginIdFor 保持一致）
    const packageName = readCordisPackageMetaSync(plugin.installDir)?.name ?? undefined;
    const fallbackId = cordisPluginIdFor(plugin.installDir, {
      ...(packageName !== undefined ? { packageName } : {}),
      scope: plugin.scope,
    });
    viewByInstallDirPluginId.set(fallbackId, plugin);
    const activationId = activationIdByInstallDir.get(path.resolve(plugin.installDir));
    if (activationId) {
      viewByInstallDirPluginId.set(activationId, plugin);
    }
  }
  const cordisViews: PluginContributionView[] = [];
  for (const [pluginId, view] of byPluginId) {
    const merged = viewByInstallDirPluginId.get(pluginId);
    if (!merged) {
      cordisViews.push(view);
      continue;
    }
    merged.skills.push(...view.skills);
    merged.commands.push(...view.commands);
    merged.tools = [...(merged.tools ?? []), ...(view.tools ?? [])];
  }
  return [...basePlugins, ...cordisViews];
}

/**
 * 从贡献条目 id 解析 cordis 归属插件 id（形如 `cordis-tool:<pluginId>:<name>`）
 *
 * @param id 贡献条目 id
 * @param prefix 类型前缀
 * @returns 插件 id；非 cordis 条目返回 null
 */
function parseCordisOwner(id: string, prefix: string): string | null {
  const marker = `${prefix}:`;
  if (!id.startsWith(marker)) {
    return null;
  }
  const rest = id.slice(marker.length);
  const lastColon = rest.lastIndexOf(':');
  return lastColon > 0 ? rest.slice(0, lastColon) : null;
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
  /** 会话（线程）id：提供时按该会话激活的工作流做 RD9 门控过滤 */
  threadId?: string;
}

/**
 * 获取插件运行态（三键缓存：发现版本 + 工作区 + overrides）
 * @param workspaceRoot 工作区根（null 表示无工作区）
 * @param options 可选覆盖（用户插件根/overrides）
 */
export async function getPluginRuntimeState(workspaceRoot: string | null, options?: GetRuntimeStateOptions): Promise<PluginRuntimeState> {
  const projectRoot = await resolveProjectPluginsRoot(workspaceRoot);
  // info 有效工作区键：workspaceRoot 未传时按解析出的全局工作区项目根回落，
  //      避免不同全局工作区共用「无工作区」缓存槽产生串用
  const effectiveWorkspaceRoot =
    workspaceRoot && workspaceRoot.trim()
      ? workspaceRoot
      : projectRoot
        ? path.dirname(path.dirname(projectRoot))
        : null;
  const userRoot = options?.userPluginsRoot ?? runtimeServiceState.runtimeProviders.getUserRoot();
  const overrides = options?.overrides ?? runtimeServiceState.runtimeProviders.getOverrides();
  // info cordis 贡献版本参与缓存键：插件启停/注册变化时自动重算
  const cordisVersion = getCordisContributionVersion();
  // info 工作区激活插件作用域签名：激活记录（域/目录/运行时 id）变化时缓存失效
  const activationScopeKey = listActivationEntries()
    .map((entry) => `${entry.installDir}\u0000${entry.pluginId}\u0000${entry.scope ?? ''}`)
    .sort()
    .join('\u0001');
  const cacheKey = buildPluginRuntimeCacheKey({
    discoveryVersion: getPluginDiscoveryVersion(),
    workspaceRoot: effectiveWorkspaceRoot,
    userPluginsRoot: userRoot,
    // info 聚合口为全量投影（含 gate 标记透传），per-thread 门控过滤由消费点执行，
    // info 因此缓存键不包含激活工作流状态（激活变化无需重扫盘）
    // info Loader 库存版本参与缓存键：运行时条目启停/失败态变化直接失效聚合缓存
    overridesKey: `${pluginMcpOverridesCacheKey(overrides)}#c${cordisVersion}#a${activationScopeKey}#i${getPluginLoaderInventoryVersion()}`,
  });
  const cached = runtimeServiceState.runtimeCache.get(cacheKey);
  if (cached) {
    runtimeServiceState.runtimeCacheAccess += 1;
    cached.lastAccess = runtimeServiceState.runtimeCacheAccess;
    return cached.state;
  }
  // info 同键并发去重：多窗口/多消费方同时读取同一工作区时只扫盘一次，共享同一结果 Promise
  const inflight = runtimeServiceState.runtimeInflight.get(cacheKey);
  if (inflight) {
    return inflight;
  }
  const generation = runtimeServiceState.runtimeCacheGeneration;
  const build = (async (): Promise<PluginRuntimeState> => {
    const plugins = [...scanContributionsInRoot(userRoot, 'user'), ...scanContributionsInRoot(projectRoot, 'project')];
    // info LSP 贡献与生效链路共用加载器，确保运行态可见五类贡献（各插件并行加载）
    await attachLspContributions(plugins);
    const baseState = aggregatePluginState(plugins);
    const scopeFilter = buildCordisWorkspaceScopeFilter(plugins, projectRoot);
    const state: PluginRuntimeState = await mergeCordisContributions(
      {
        ...baseState,
        mcpServers: applyPluginMcpOverrides(baseState.mcpServers, overrides),
      },
      scopeFilter,
    );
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
    // info 失效代次变化：构建期间缓存被失效（如启停/卸载/元数据写入），不把陈旧结果写回缓存
    if (runtimeServiceState.runtimeCacheGeneration === generation) {
      runtimeServiceState.runtimeCacheAccess += 1;
      runtimeServiceState.runtimeCache.set(cacheKey, {
        key: cacheKey,
        state,
        lastAccess: runtimeServiceState.runtimeCacheAccess,
      });
      // info 有界缓存：超过上限淘汰最久未使用条目
      while (runtimeServiceState.runtimeCache.size > MAX_RUNTIME_CACHE_ENTRIES) {
        let oldestKey: string | null = null;
        let oldestAccess = Number.POSITIVE_INFINITY;
        for (const [candidateKey, entry] of runtimeServiceState.runtimeCache) {
          if (entry.lastAccess < oldestAccess) {
            oldestAccess = entry.lastAccess;
            oldestKey = candidateKey;
          }
        }
        if (!oldestKey) {
          break;
        }
        runtimeServiceState.runtimeCache.delete(oldestKey);
      }
    }
    return state;
  })();
  runtimeServiceState.runtimeInflight.set(cacheKey, build);
  try {
    return await build;
  } finally {
    if (runtimeServiceState.runtimeInflight.get(cacheKey) === build) {
      runtimeServiceState.runtimeInflight.delete(cacheKey);
    }
  }
}

/**
 * 强制失效运行态聚合缓存（下次 getPluginRuntimeState 重扫盘）
 * info 信任切换等元数据写入若与运行态读取分属不同模块副本（打包分块），
 * 版本号 bump 可能不传播；元数据写入方显式失效兜底
 */
export function invalidatePluginRuntimeCache(): void {
  runtimeServiceState.runtimeCacheGeneration += 1;
  runtimeServiceState.runtimeCache.clear();
  runtimeServiceState.runtimeInflight.clear();
}

/** 插件运行态失效广播通道（渲染层 subscribePluginRuntimeChanged 消费） */
const PLUGIN_RUNTIME_CHANGED_CHANNEL = 'yuna-shell:pluginRuntimeChanged';

/** 通知 IDE 窗口插件运行态已失效，由渲染层在后台重新读取（不阻塞当前失效流程） */
function notifyPluginRuntimeChanged(): void {
  void import('../../../routerWin/ide/yunaAppWindow')
    .then((mod) => mod.broadcastToYunaWindows(PLUGIN_RUNTIME_CHANGED_CHANNEL))
    .catch(() => undefined);
}

/** LLM 适配器/模型拓扑失效：清聚合缓存并通知 IDE 窗口后台刷新 */
function handleCordisLlmModelsInvalidated(): void {
  invalidatePluginRuntimeCache();
  notifyPluginRuntimeChanged();
}

// info llm 拓扑事件（适配器/模型目录变化）触发聚合缓存失效：模型目录为实时权威读，
// 事件只负责让缓存的下一次读取重新拉取（官方语义：无副本，读取即真值），并推送渲染层后台刷新
setCordisLlmModelsInvalidator(handleCordisLlmModelsInvalidated);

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
  return getPluginRuntimeState(workspaceRoot, options).then((runtime) => {
    // info RD9 门控：提供 threadId 时按该会话激活的工作流过滤 workflow 类贡献；
    // info 无激活工作流时门控条目全部隐藏（非默认注入语义）；
    // info 未提供 threadId（管理面/无会话上下文）：保持全量不过滤
    if (options?.threadId) {
      const activeWorkflowId = readActivatedWorkflow(options.threadId)?.id ?? null;
      const gatedSkills = filterByGate(runtime.skills, activeWorkflowId);
      const gatedCommands = filterByGate(runtime.commands, activeWorkflowId);
      return {
        ...base,
        skills: mergeSkillsBySlug(gatedSkills, base.skills ?? []),
        commands: [...(base.commands ?? []), ...gatedCommands],
      };
    }
    return {
      ...base,
      skills: mergeSkillsBySlug(runtime.skills, base.skills ?? []),
      commands: [...(base.commands ?? []), ...runtime.commands],
    };
  });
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
