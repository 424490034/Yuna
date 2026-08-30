import { copyFile, lstat, mkdir, readdir, rm, writeFile } from 'fs/promises';
import { join, normalize } from 'path';
import { isDeepStrictEqual } from 'node:util';
import { mutateOpenClawConfig } from '../gateway/config-delivery';
import {
  deleteAgentChannelAccounts,
  listConfiguredChannelsFromConfig,
  readOpenClawConfig,
} from './channel-config';
import type { OpenClawConfig } from './channel-config';
import { expandPath, getOpenClawConfigDir } from './paths';
import * as logger from './logger';
import { toUiChannelType } from './channel-alias';
import { applyModelAwareCompactionReserveTokensFloor } from './openclaw-compaction';

const MAIN_AGENT_ID = 'main';
const MAIN_AGENT_NAME = 'Main Agent';
const DEFAULT_ACCOUNT_ID = 'default';
const DEFAULT_WORKSPACE_PATH = '~/.openclaw/workspace';
const AGENT_BOOTSTRAP_FILES = [
  'AGENTS.md',
  'SOUL.md',
  'TOOLS.md',
  'USER.md',
  'IDENTITY.md',
  'HEARTBEAT.md',
  'BOOT.md',
];
const AGENT_RUNTIME_FILES = ['auth-profiles.json', 'models.json'];

interface AgentModelConfig {
  primary?: string;
  [key: string]: unknown;
}

interface AgentDefaultsConfig {
  workspace?: string;
  model?: string | AgentModelConfig;
  [key: string]: unknown;
}

interface AgentListEntry extends Record<string, unknown> {
  id: string;
  name?: string;
  default?: boolean;
  workspace?: string;
  agentDir?: string;
  model?: string | AgentModelConfig;
}

interface AgentsConfig extends Record<string, unknown> {
  defaults?: AgentDefaultsConfig;
  list?: AgentListEntry[];
}

interface BindingMatch extends Record<string, unknown> {
  channel?: string;
  accountId?: string;
}

interface BindingConfig extends Record<string, unknown> {
  agentId?: string;
  match?: BindingMatch;
}

interface ChannelBindingConfig extends BindingConfig {
  agentId: string;
  match: BindingMatch & { channel: string };
}

interface ChannelSectionConfig extends Record<string, unknown> {
  accounts?: Record<string, Record<string, unknown>>;
  defaultAccount?: string;
  enabled?: boolean;
}

interface AgentConfigDocument extends Record<string, unknown> {
  agents?: AgentsConfig;
  bindings?: BindingConfig[];
  channels?: Record<string, ChannelSectionConfig>;
  session?: {
    mainKey?: string;
    [key: string]: unknown;
  };
}

export interface AgentSummary {
  id: string;
  name: string;
  isDefault: boolean;
  modelDisplay: string;
  modelRef: string | null;
  overrideModelRef: string | null;
  inheritedModel: boolean;
  workspace: string;
  agentDir: string;
  mainSessionKey: string;
  channelTypes: string[];
  /** 身份配置（name/theme 等，供调用方判断身份是否变化） */
  identity?: IdentityConfigInput;
}

export interface AgentsSnapshot {
  agents: AgentSummary[];
  defaultAgentId: string;
  defaultModelRef: string | null;
  configuredChannelTypes: string[];
  channelOwners: Record<string, string>;
  channelAccountOwners: Record<string, string>;
}

function resolveModelRef(model: unknown): string | null {
  if (typeof model === 'string' && model.trim()) {
    return model.trim();
  }

  if (model && typeof model === 'object') {
    const primary = (model as AgentModelConfig).primary;
    if (typeof primary === 'string' && primary.trim()) {
      return primary.trim();
    }
  }

  return null;
}

function formatModelLabel(model: unknown): string | null {
  const modelRef = resolveModelRef(model);
  if (modelRef) {
    const trimmed = modelRef;
    const parts = trimmed.split('/');
    return parts[parts.length - 1] || trimmed;
  }

  return null;
}

function normalizeAgentName(name: string): string {
  return name.trim() || 'Agent';
}

function slugifyAgentId(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!normalized) return 'agent';
  if (normalized === MAIN_AGENT_ID) return 'agent';
  if (/^\d+$/.test(normalized)) return 'agent';
  return normalized;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function ensureDir(path: string): Promise<void> {
  if (!(await fileExists(path))) {
    await mkdir(path, { recursive: true });
  }
}

/* 根据 identity 配置生成 IDENTITY.md 内容（导出供 aiKK 等模块复用，保证格式统一） */
export function generateIdentityMdContent(
  identity: IdentityConfigInput,
): string {
  const lines: string[] = [];
  if (identity.name) {
    lines.push(`# ${identity.name}`);
    lines.push('');
  }
  if (identity.theme) {
    lines.push(identity.theme);
    lines.push('');
  }
  return lines.join('\n');
}

/* 将 identity 配置同步写入 Agent 工作区的 IDENTITY.md 文件 */
async function syncIdentityMdToWorkspace(
  agentEntry: AgentListEntry,
  identity: IdentityConfigInput,
): Promise<void> {
  const workspace = expandPath(
    agentEntry.workspace || `~/.openclaw/workspace-${agentEntry.id}`,
  );
  await ensureDir(workspace);
  const identityMdPath = join(workspace, 'IDENTITY.md');
  const content = generateIdentityMdContent(identity);
  if (content.trim()) {
    await writeFile(identityMdPath, content, 'utf-8');
    logger.info('Synced IDENTITY.md to workspace', {
      agentId: agentEntry.id,
      workspace,
    });
  }
}

function getDefaultWorkspacePath(config: AgentConfigDocument): string {
  const defaults =
    config.agents && typeof config.agents === 'object'
      ? (config.agents as AgentsConfig).defaults
      : undefined;
  return typeof defaults?.workspace === 'string' && defaults.workspace.trim()
    ? defaults.workspace
    : DEFAULT_WORKSPACE_PATH;
}

function getDefaultAgentDirPath(agentId: string): string {
  return `~/.openclaw/agents/${agentId}/agent`;
}

function createImplicitMainEntry(config: AgentConfigDocument): AgentListEntry {
  return {
    id: MAIN_AGENT_ID,
    name: MAIN_AGENT_NAME,
    default: true,
    workspace: getDefaultWorkspacePath(config),
    agentDir: getDefaultAgentDirPath(MAIN_AGENT_ID),
  };
}

function normalizeAgentsConfig(config: AgentConfigDocument): {
  agentsConfig: AgentsConfig;
  entries: AgentListEntry[];
  defaultAgentId: string;
  syntheticMain: boolean;
} {
  const agentsConfig = (
    config.agents && typeof config.agents === 'object'
      ? { ...(config.agents as AgentsConfig) }
      : {}
  ) as AgentsConfig;
  const rawEntries = Array.isArray(agentsConfig.list)
    ? agentsConfig.list.filter(
        (entry): entry is AgentListEntry =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof entry.id === 'string' &&
          entry.id.trim().length > 0,
      )
    : [];

  if (rawEntries.length === 0) {
    const main = createImplicitMainEntry(config);
    return {
      agentsConfig,
      entries: [main],
      defaultAgentId: MAIN_AGENT_ID,
      syntheticMain: true,
    };
  }

  const defaultEntry =
    rawEntries.find((entry) => entry.default) ?? rawEntries[0];
  return {
    agentsConfig,
    entries: rawEntries.map((entry) => ({ ...entry })),
    defaultAgentId: defaultEntry.id,
    syntheticMain: false,
  };
}

function isChannelBinding(binding: unknown): binding is ChannelBindingConfig {
  if (!binding || typeof binding !== 'object') return false;
  const candidate = binding as BindingConfig;
  if (typeof candidate.agentId !== 'string' || !candidate.agentId) return false;
  if (
    !candidate.match ||
    typeof candidate.match !== 'object' ||
    Array.isArray(candidate.match)
  )
    return false;
  if (typeof candidate.match.channel !== 'string' || !candidate.match.channel)
    return false;
  const keys = Object.keys(candidate.match);
  // Accept bindings with just {channel} or {channel, accountId}
  if (keys.length === 1 && keys[0] === 'channel') return true;
  if (
    keys.length === 2 &&
    keys.includes('channel') &&
    keys.includes('accountId')
  )
    return true;
  return false;
}

/** Normalize agent ID for consistent comparison (bindings vs entries). */
function normalizeAgentIdForBinding(id: string): string {
  return (id ?? '').trim().toLowerCase() || '';
}

function normalizeMainKey(value: unknown): string {
  if (typeof value !== 'string') return 'main';
  const trimmed = value.trim().toLowerCase();
  return trimmed || 'main';
}

function buildAgentMainSessionKey(
  config: AgentConfigDocument,
  agentId: string,
): string {
  return `agent:${normalizeAgentIdForBinding(agentId) || MAIN_AGENT_ID}:${normalizeMainKey(config.session?.mainKey)}`;
}

/**
 * Returns a map of channelType -> agentId from bindings.
 * Account-scoped bindings are preferred; channel-wide bindings serve as fallback.
 * Multiple agents can own the same channel type (different accounts).
 */
function getChannelBindingMap(bindings: unknown): {
  channelToAgent: Map<string, string>;
  accountToAgent: Map<string, string>;
} {
  const channelToAgent = new Map<string, string>();
  const accountToAgent = new Map<string, string>();
  if (!Array.isArray(bindings)) return { channelToAgent, accountToAgent };

  for (const binding of bindings) {
    if (!isChannelBinding(binding)) continue;
    const agentId = normalizeAgentIdForBinding(binding.agentId!);
    const channel = binding.match?.channel;
    if (!agentId || !channel) continue;

    const accountId = binding.match?.accountId;
    if (accountId) {
      accountToAgent.set(`${channel}:${accountId}`, agentId);
    } else {
      channelToAgent.set(channel, agentId);
    }
  }

  return { channelToAgent, accountToAgent };
}

function upsertBindingsForChannel(
  bindings: unknown,
  channelType: string,
  agentId: string | null,
  accountId?: string,
): BindingConfig[] | undefined {
  const normalizedAccountId = accountId?.trim() || '';
  const nextBindings = Array.isArray(bindings)
    ? [...(bindings as BindingConfig[])].filter((binding) => {
        if (!isChannelBinding(binding)) return true;
        if (binding.match?.channel !== channelType) return true;

        const bindingAccountId =
          typeof binding.match?.accountId === 'string'
            ? binding.match.accountId.trim()
            : '';

        // Account-scoped updates must only replace the exact account owner.
        // Otherwise rebinding one Feishu/Lark account can silently drop a
        // sibling account binding on the same agent, which looks like routing
        // or model config "drift" in multi-account setups.
        if (normalizedAccountId) {
          return bindingAccountId !== normalizedAccountId;
        }

        // No accountId: remove channel-wide binding (legacy)
        return Boolean(bindingAccountId);
      })
    : [];

  if (agentId) {
    const match: BindingMatch = { channel: channelType };
    if (normalizedAccountId) {
      match.accountId = normalizedAccountId;
    }
    nextBindings.push({ agentId, match });
  }

  return nextBindings.length > 0 ? nextBindings : undefined;
}

async function listExistingAgentIdsOnDisk(): Promise<Set<string>> {
  const ids = new Set<string>();
  const agentsDir = join(getOpenClawConfigDir(), 'agents');

  try {
    if (!(await fileExists(agentsDir))) return ids;
    const entries = await readdir(agentsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) ids.add(entry.name);
    }
  } catch {
    // ignore discovery failures
  }

  return ids;
}

async function removeAgentRuntimeDirectory(agentId: string): Promise<void> {
  const runtimeDir = join(getOpenClawConfigDir(), 'agents', agentId);
  try {
    await rm(runtimeDir, { recursive: true, force: true });
  } catch (error) {
    logger.warn('Failed to remove agent runtime directory', {
      agentId,
      runtimeDir,
      error: String(error),
    });
  }
}

function trimTrailingSeparators(path: string): string {
  return path.replace(/[\\/]+$/, '');
}

function getManagedWorkspaceDirectory(agent: AgentListEntry): string | null {
  if (agent.id === MAIN_AGENT_ID) return null;

  const configuredWorkspace = expandPath(
    agent.workspace || `~/.openclaw/workspace-${agent.id}`,
  );
  const managedWorkspace = join(
    getOpenClawConfigDir(),
    `workspace-${agent.id}`,
  );
  const normalizedConfigured = trimTrailingSeparators(
    normalize(configuredWorkspace),
  );
  const normalizedManaged = trimTrailingSeparators(normalize(managedWorkspace));

  return normalizedConfigured === normalizedManaged
    ? configuredWorkspace
    : null;
}

export async function removeAgentWorkspaceDirectory(agent: {
  id: string;
  workspace?: string;
}): Promise<void> {
  const workspaceDir = getManagedWorkspaceDirectory(agent as AgentListEntry);
  if (!workspaceDir) {
    logger.warn('Skipping agent workspace deletion for unmanaged path', {
      agentId: agent.id,
      workspace: agent.workspace,
    });
    return;
  }

  try {
    await rm(workspaceDir, { recursive: true, force: true });
  } catch (error) {
    logger.warn('Failed to remove agent workspace directory', {
      agentId: agent.id,
      workspaceDir,
      error: String(error),
    });
  }
}

async function copyBootstrapFiles(
  sourceWorkspace: string,
  targetWorkspace: string,
): Promise<void> {
  await ensureDir(targetWorkspace);

  for (const fileName of AGENT_BOOTSTRAP_FILES) {
    const source = join(sourceWorkspace, fileName);
    const target = join(targetWorkspace, fileName);
    if (!(await fileExists(source)) || (await fileExists(target))) continue;
    await copyFile(source, target);
  }
}

async function copyRuntimeFiles(
  sourceAgentDir: string,
  targetAgentDir: string,
): Promise<void> {
  await ensureDir(targetAgentDir);

  for (const fileName of AGENT_RUNTIME_FILES) {
    const source = join(sourceAgentDir, fileName);
    const target = join(targetAgentDir, fileName);
    if (!(await fileExists(source)) || (await fileExists(target))) continue;
    await copyFile(source, target);
  }
}

async function provisionAgentFilesystem(
  config: AgentConfigDocument,
  agent: AgentListEntry,
  options?: { inheritWorkspace?: boolean },
): Promise<void> {
  const { entries } = normalizeAgentsConfig(config);
  const mainEntry =
    entries.find((entry) => entry.id === MAIN_AGENT_ID) ??
    createImplicitMainEntry(config);
  const sourceWorkspace = expandPath(
    mainEntry.workspace || getDefaultWorkspacePath(config),
  );
  const targetWorkspace = expandPath(
    agent.workspace || `~/.openclaw/workspace-${agent.id}`,
  );
  const sourceAgentDir = expandPath(
    mainEntry.agentDir || getDefaultAgentDirPath(MAIN_AGENT_ID),
  );
  const targetAgentDir = expandPath(
    agent.agentDir || getDefaultAgentDirPath(agent.id),
  );
  const targetSessionsDir = join(
    getOpenClawConfigDir(),
    'agents',
    agent.id,
    'sessions',
  );

  await ensureDir(targetWorkspace);
  await ensureDir(targetAgentDir);
  await ensureDir(targetSessionsDir);

  // When inheritWorkspace is true, copy the main agent's workspace bootstrap
  // files (SOUL.md, AGENTS.md, etc.) so the new agent inherits the same
  // personality / instructions. When false (default), leave the workspace
  // empty and let OpenClaw Gateway seed the default bootstrap files on startup.
  if (options?.inheritWorkspace && targetWorkspace !== sourceWorkspace) {
    await copyBootstrapFiles(sourceWorkspace, targetWorkspace);
  }
  if (targetAgentDir !== sourceAgentDir) {
    await copyRuntimeFiles(sourceAgentDir, targetAgentDir);
  }
}

export function resolveAccountIdForAgent(agentId: string): string {
  return agentId === MAIN_AGENT_ID ? DEFAULT_ACCOUNT_ID : agentId;
}

function listConfiguredAccountIdsForChannel(
  config: AgentConfigDocument,
  channelType: string,
): string[] {
  const channelSection = config.channels?.[channelType];
  if (!channelSection || channelSection.enabled === false) {
    return [];
  }

  const accounts = channelSection.accounts;
  if (
    !accounts ||
    typeof accounts !== 'object' ||
    Object.keys(accounts).length === 0
  ) {
    return [DEFAULT_ACCOUNT_ID];
  }

  return Object.keys(accounts)
    .filter(Boolean)
    .sort((a, b) => {
      if (a === DEFAULT_ACCOUNT_ID) return -1;
      if (b === DEFAULT_ACCOUNT_ID) return 1;
      return a.localeCompare(b);
    });
}

/* 将 AgentListEntry 的 identity 字段收窄为 IdentityConfigInput（容错未知/畸形数据） */
function toIdentityConfigInput(
  value: unknown,
): IdentityConfigInput | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const obj = value as Record<string, unknown>;
  const pick = (
    key: 'name' | 'theme' | 'emoji' | 'avatar',
  ): string | undefined =>
    typeof obj[key] === 'string' ? obj[key] : undefined;

  return {
    name: pick('name'),
    theme: pick('theme'),
    emoji: pick('emoji'),
    avatar: pick('avatar'),
  };
}

async function buildSnapshotFromConfig(
  config: AgentConfigDocument,
  preloadedChannels?: string[],
): Promise<AgentsSnapshot> {
  const { entries, defaultAgentId } = normalizeAgentsConfig(config);
  const configuredChannels =
    preloadedChannels ?? (await listConfiguredChannelsFromConfig(config));
  const { channelToAgent, accountToAgent } = getChannelBindingMap(
    config.bindings,
  );
  const defaultAgentIdNorm = normalizeAgentIdForBinding(defaultAgentId);
  const channelOwners: Record<string, string> = {};
  const channelAccountOwners: Record<string, string> = {};

  // Build per-agent channel lists from account-scoped bindings
  const agentChannelSets = new Map<string, Set<string>>();

  for (const channelType of configuredChannels) {
    const accountIds = listConfiguredAccountIdsForChannel(config, channelType);
    let primaryOwner: string | undefined;
    for (const accountId of accountIds) {
      const owner =
        accountToAgent.get(`${channelType}:${accountId}`) ||
        (accountId === DEFAULT_ACCOUNT_ID
          ? channelToAgent.get(channelType)
          : undefined);

      if (!owner) {
        continue;
      }

      channelAccountOwners[`${channelType}:${accountId}`] = owner;
      primaryOwner ??= owner;
      const existing = agentChannelSets.get(owner) ?? new Set();
      existing.add(channelType);
      agentChannelSets.set(owner, existing);
    }

    if (!primaryOwner) {
      primaryOwner = channelToAgent.get(channelType) || defaultAgentIdNorm;
      const existing = agentChannelSets.get(primaryOwner) ?? new Set();
      existing.add(channelType);
      agentChannelSets.set(primaryOwner, existing);
    }

    channelOwners[channelType] = primaryOwner;
  }

  const defaultModelConfig = (config.agents as AgentsConfig | undefined)
    ?.defaults?.model;
  const defaultModelLabel = formatModelLabel(defaultModelConfig);
  const defaultModelRef = resolveModelRef(defaultModelConfig);
  const agents: AgentSummary[] = entries.map((entry) => {
    const explicitModelRef = resolveModelRef(entry.model);
    const modelLabel =
      formatModelLabel(entry.model) || defaultModelLabel || 'Not configured';
    const inheritedModel = !explicitModelRef && Boolean(defaultModelLabel);
    const entryIdNorm = normalizeAgentIdForBinding(entry.id);
    const ownedChannels =
      agentChannelSets.get(entryIdNorm) ?? new Set<string>();
    return {
      id: entry.id,
      name:
        entry.name || (entry.id === MAIN_AGENT_ID ? MAIN_AGENT_NAME : entry.id),
      isDefault: entry.id === defaultAgentId,
      modelDisplay: modelLabel,
      modelRef: explicitModelRef || defaultModelRef || null,
      overrideModelRef: explicitModelRef,
      inheritedModel,
      workspace:
        entry.workspace ||
        (entry.id === MAIN_AGENT_ID
          ? getDefaultWorkspacePath(config)
          : `~/.openclaw/workspace-${entry.id}`),
      agentDir: entry.agentDir || getDefaultAgentDirPath(entry.id),
      mainSessionKey: buildAgentMainSessionKey(config, entry.id),
      identity: toIdentityConfigInput(entry.identity),
      channelTypes: configuredChannels
        .filter((ct) => ownedChannels.has(ct))
        .map((channelType) => toUiChannelType(channelType)),
    };
  });

  return {
    agents,
    defaultAgentId,
    defaultModelRef,
    configuredChannelTypes: configuredChannels.map((channelType) =>
      toUiChannelType(channelType),
    ),
    channelOwners,
    channelAccountOwners,
  };
}

export async function listAgentsSnapshot(): Promise<AgentsSnapshot> {
  let snapshot: AgentsSnapshot | undefined;
  let prunedRuntimeModelRefs = false;
  // 动态 import 避免与 openclaw-auth 的循环依赖（openclaw-auth 顶部已 import 本模块）
  const { pruneStaleRuntimeAgentModelRefs } = await import('./openclaw-auth');
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    // 清除指向已删除 custom/ollama provider 的失效 agent 模型引用，避免 Gateway "Unknown model" 错误
    prunedRuntimeModelRefs = await pruneStaleRuntimeAgentModelRefs(
      config as unknown as Record<string, unknown>,
    );
    snapshot = await buildSnapshotFromConfig(config);
  });
  if (prunedRuntimeModelRefs) {
    logger.info('Pruned stale runtime agent model refs from openclaw.json');
  }
  return snapshot!;
}

/**
 * 从已有的 config 对象直接构造 snapshot，不再重新读文件。
 * openclaw-image-generation 等模块在持有 config 副本时可复用此函数，避免重复 IO。
 */
export async function listAgentsSnapshotFromConfig(
  config: OpenClawConfig,
  configuredChannels?: string[],
): Promise<AgentsSnapshot> {
  return buildSnapshotFromConfig(
    config as AgentConfigDocument,
    configuredChannels,
  );
}

export async function listConfiguredAgentIds(): Promise<string[]> {
  const config = (await readOpenClawConfig()) as AgentConfigDocument;
  const { entries } = normalizeAgentsConfig(config);
  const ids = [
    ...new Set(entries.map((entry) => entry.id.trim()).filter(Boolean)),
  ];
  return ids.length > 0 ? ids : [MAIN_AGENT_ID];
}

/* 身份配置接口 */
interface IdentityConfigInput {
  name?: string;
  theme?: string;
  emoji?: string;
  avatar?: string;
}

export async function createAgent(
  name: string,
  options?: { inheritWorkspace?: boolean; identity?: IdentityConfigInput },
): Promise<AgentsSnapshot> {
  let snapshot: AgentsSnapshot | undefined;
  let createdAgentId = '';
  let agentToProvision: AgentListEntry | undefined;
  let provisioningConfig: AgentConfigDocument | undefined;
  let hasIdentity = false;
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { agentsConfig, entries, syntheticMain } =
      normalizeAgentsConfig(config);
    const normalizedName = normalizeAgentName(name);
    const existingIds = new Set(entries.map((entry) => entry.id));
    const diskIds = await listExistingAgentIdsOnDisk();
    let nextId = slugifyAgentId(normalizedName);
    let suffix = 2;

    while (existingIds.has(nextId) || diskIds.has(nextId)) {
      nextId = `${slugifyAgentId(normalizedName)}-${suffix}`;
      suffix += 1;
    }

    const nextEntries = syntheticMain
      ? [
          createImplicitMainEntry(config),
          ...entries.filter((_, index) => index > 0),
        ]
      : [...entries];
    const newAgent: AgentListEntry = {
      id: nextId,
      name: normalizedName,
      workspace: `~/.openclaw/workspace-${nextId}`,
      agentDir: getDefaultAgentDirPath(nextId),
    };

    /* 如果传入了 identity 配置，添加到 agent 配置中 */
    if (options?.identity && typeof options.identity === 'object') {
      newAgent.identity = options.identity;
    }

    if (
      !nextEntries.some((entry) => entry.id === MAIN_AGENT_ID) &&
      syntheticMain
    ) {
      nextEntries.unshift(createImplicitMainEntry(config));
    }
    nextEntries.push(newAgent);

    config.agents = {
      ...agentsConfig,
      list: nextEntries,
    };

    createdAgentId = nextId;
    agentToProvision = newAgent;
    provisioningConfig = structuredClone(config);
    hasIdentity = !!options?.identity;
    snapshot = await buildSnapshotFromConfig(config);
  });
  const createdAgent = agentToProvision!;
  const workspaceExisted = await fileExists(expandPath(createdAgent.workspace!));
  const runtimeDirectory = join(getOpenClawConfigDir(), 'agents', createdAgent.id);
  const runtimeDirectoryExisted = await fileExists(runtimeDirectory);
  try {
    await provisionAgentFilesystem(provisioningConfig!, createdAgent, {
      inheritWorkspace: options?.inheritWorkspace,
    });
    /* 如果传入了 identity 配置，同步写入 IDENTITY.md 到工作区 */
    if (
      options?.identity &&
      (options.identity.theme || options.identity.name)
    ) {
      await syncIdentityMdToWorkspace(createdAgent, options.identity);
    }
  } catch (provisioningError) {
    let rollbackError: unknown;
    try {
      await mutateOpenClawConfig((configSnapshot) => {
        const config = configSnapshot as AgentConfigDocument;
        const { agentsConfig, entries } = normalizeAgentsConfig(config);
        const createdIndex = entries.findIndex(
          (entry) =>
            entry.id === createdAgent.id &&
            isDeepStrictEqual(entry, createdAgent),
        );
        if (createdIndex === -1) return;
        config.agents = {
          ...agentsConfig,
          list: entries.filter((_, index) => index !== createdIndex),
        };
      });
    } catch (error) {
      rollbackError = error;
    }

    if (!workspaceExisted) {
      await removeAgentWorkspaceDirectory(createdAgent);
    }
    if (!runtimeDirectoryExisted) {
      await removeAgentRuntimeDirectory(createdAgent.id);
    }
    if (rollbackError) {
      throw new AggregateError(
        [provisioningError, rollbackError],
        `Failed to provision agent "${createdAgent.id}" and roll back its config entry`,
        { cause: provisioningError },
      );
    }
    throw provisioningError;
  }
  logger.info('Created agent config entry', {
    agentId: createdAgentId,
    inheritWorkspace: !!options?.inheritWorkspace,
    hasIdentity,
  });
  return snapshot!;
}

function isValidModelRef(modelRef: string): boolean {
  const firstSlash = modelRef.indexOf('/');
  return firstSlash > 0 && firstSlash < modelRef.length - 1;
}

export async function deleteAgentConfig(
  agentId: string,
): Promise<{ snapshot: AgentsSnapshot; removedEntry: AgentListEntry }> {
  if (agentId === MAIN_AGENT_ID) {
    throw new Error('The main agent cannot be deleted');
  }

  let result:
    | { snapshot: AgentsSnapshot; removedEntry: AgentListEntry }
    | undefined;
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { agentsConfig, entries, defaultAgentId } =
      normalizeAgentsConfig(config);
    // 直接基于 bindings 计算 ownedLegacyAccounts，避免再构建一遍 snapshot
    const bindingsBeforeDeletion = Array.isArray(config.bindings)
      ? config.bindings.filter(isChannelBinding)
      : [];
    const removedEntry = entries.find((entry) => entry.id === agentId);
    const nextEntries = entries.filter((entry) => entry.id !== agentId);
    if (!removedEntry || nextEntries.length === entries.length) {
      throw new Error(`Agent "${agentId}" not found`);
    }

    config.agents = {
      ...agentsConfig,
      list: nextEntries,
    };
    config.bindings = Array.isArray(config.bindings)
      ? config.bindings.filter(
          (binding) =>
            !(isChannelBinding(binding) && binding.agentId === agentId),
        )
      : undefined;

    if (defaultAgentId === agentId && nextEntries.length > 0) {
      nextEntries[0] = {
        ...nextEntries[0],
        default: true,
      };
    }

    const normalizedAgentId = normalizeAgentIdForBinding(agentId);
    const legacyAccountId = resolveAccountIdForAgent(agentId);
    const { channelToAgent, accountToAgent } =
      getChannelBindingMap(bindingsBeforeDeletion);
    const boundChannelTypes = new Set(
      bindingsBeforeDeletion.map((binding) => binding.match.channel),
    );
    const ownedLegacyAccounts = new Set(
      [...boundChannelTypes]
        .filter((channelType) => {
          const accountOwner = accountToAgent.get(
            `${channelType}:${legacyAccountId}`,
          );
          const effectiveOwner =
            accountOwner ??
            (legacyAccountId === DEFAULT_ACCOUNT_ID
              ? channelToAgent.get(channelType)
              : undefined);
          return effectiveOwner === normalizedAgentId;
        })
        .map((channelType) => `${channelType}:${legacyAccountId}`),
    );

    await deleteAgentChannelAccounts(agentId, ownedLegacyAccounts);
    result = {
      snapshot: await buildSnapshotFromConfig(config),
      removedEntry,
    };
  });
  await removeAgentRuntimeDirectory(agentId);
  // NOTE: workspace directory is NOT deleted here intentionally.
  // The caller (route handler) defers workspace removal until after
  // the Gateway process has fully restarted, so that any in-flight
  // process.chdir(workspace) calls complete before the directory
  // disappears (otherwise process.cwd() throws ENOENT for the rest
  // of the Gateway's lifetime).
  logger.info('Deleted agent config entry', { agentId });
  return result!;
}

export async function assignChannelToAgent(
  agentId: string,
  channelType: string,
): Promise<AgentsSnapshot> {
  let snapshot: AgentsSnapshot | undefined;
  const accountId = resolveAccountIdForAgent(agentId);
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { entries } = normalizeAgentsConfig(config);
    if (!entries.some((entry) => entry.id === agentId)) {
      throw new Error(`Agent "${agentId}" not found`);
    }

    config.bindings = upsertBindingsForChannel(
      config.bindings,
      channelType,
      agentId,
      accountId,
    );
    snapshot = await buildSnapshotFromConfig(config);
  });
  logger.info('Assigned channel to agent', {
    agentId,
    channelType,
    accountId,
  });
  return snapshot!;
}

export async function assignChannelAccountToAgent(
  agentId: string,
  channelType: string,
  accountId: string,
  options?: { migrateLegacy?: boolean },
): Promise<AgentsSnapshot> {
  const trimmedAccountId = accountId.trim();
  if (!trimmedAccountId) {
    throw new Error('accountId is required');
  }
  let snapshot: AgentsSnapshot | undefined;
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { entries } = normalizeAgentsConfig(config);
    if (!entries.some((entry) => entry.id === agentId)) {
      throw new Error(`Agent "${agentId}" not found`);
    }
    if (options?.migrateLegacy) {
      const validAgentIds = new Set(
        entries.map((entry) => normalizeAgentIdForBinding(entry.id)),
      );
      migrateLegacyChannelBindingInConfig(config, channelType, validAgentIds);
    }
    config.bindings = upsertBindingsForChannel(
      config.bindings,
      channelType,
      agentId,
      trimmedAccountId,
    );
    snapshot = await buildSnapshotFromConfig(config);
  });
  logger.info('Assigned channel account to agent', {
    agentId,
    channelType,
    accountId: trimmedAccountId,
  });
  return snapshot!;
}

export async function clearChannelBinding(
  channelType: string,
  accountId?: string,
): Promise<AgentsSnapshot> {
  let snapshot: AgentsSnapshot | undefined;
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    config.bindings = upsertBindingsForChannel(
      config.bindings,
      channelType,
      null,
      accountId,
    );
    snapshot = await buildSnapshotFromConfig(config);
  });
  logger.info('Cleared channel binding', { channelType, accountId });
  return snapshot!;
}

export async function clearAllBindingsForChannel(
  channelType: string,
): Promise<void> {
  await mutateOpenClawConfig((configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    if (!Array.isArray(config.bindings)) return;

    const nextBindings = config.bindings.filter((binding) => {
      if (!isChannelBinding(binding)) return true;
      return binding.match?.channel !== channelType;
    });

    config.bindings = nextBindings.length > 0 ? nextBindings : undefined;
  });
  logger.info('Cleared all bindings for channel', { channelType });
}

/**
 * 将某个 channel 的 channel-wide（无 accountId）旧式绑定迁移为
 * account-scoped 绑定：优先保留 default account 的归属，并把 channel-wide
 * 绑定替换成 default account 绑定。
 */
function migrateLegacyChannelBindingInConfig(
  config: AgentConfigDocument,
  channelType: string,
  validAgentIds: Set<string>,
): void {
  const { channelToAgent, accountToAgent } = getChannelBindingMap(
    config.bindings,
  );
  const legacyOwner = channelToAgent.get(channelType);
  if (!legacyOwner) return;

  const explicitDefaultOwner = accountToAgent.get(
    `${channelType}:${DEFAULT_ACCOUNT_ID}`,
  );
  const defaultOwner =
    explicitDefaultOwner && validAgentIds.has(explicitDefaultOwner)
      ? explicitDefaultOwner
      : validAgentIds.has(legacyOwner)
        ? legacyOwner
        : null;
  if (defaultOwner) {
    config.bindings = upsertBindingsForChannel(
      config.bindings,
      channelType,
      defaultOwner,
      DEFAULT_ACCOUNT_ID,
    );
  }
  config.bindings = upsertBindingsForChannel(
    config.bindings,
    channelType,
    null,
  );
}

/**
 * 把指定 channel 的 channel-wide 旧式绑定迁移为 account-scoped 绑定。
 */
export async function migrateLegacyChannelWideBinding(
  channelType: string,
): Promise<void> {
  await mutateOpenClawConfig((configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { entries } = normalizeAgentsConfig(config);
    const validAgentIds = new Set(
      entries.map((entry) => normalizeAgentIdForBinding(entry.id)),
    );
    migrateLegacyChannelBindingInConfig(config, channelType, validAgentIds);
  });
  logger.info('Migrated legacy channel-wide binding', { channelType });
}

/**
 * 确保指定 (channel, account) 存在 account-scoped 绑定。
 * - 当 accountId === DEFAULT_ACCOUNT_ID 时，把 channel 绑定到 main agent。
 * - 其它 accountId：先迁移 channel-wide 旧绑定，再绑定到对应 agent。
 */
export async function ensureScopedChannelBinding(
  channelType: string,
  accountId?: string,
): Promise<void> {
  const normalizedAccountId = accountId?.trim();
  if (!normalizedAccountId) return;

  await mutateOpenClawConfig((configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { entries } = normalizeAgentsConfig(config);
    if (entries.length === 0) return;
    const validAgentIds = new Set(
      entries.map((entry) => normalizeAgentIdForBinding(entry.id)),
    );

    if (normalizedAccountId === DEFAULT_ACCOUNT_ID) {
      const mainAgent = entries.find((entry) => entry.id === MAIN_AGENT_ID);
      if (mainAgent) {
        config.bindings = upsertBindingsForChannel(
          config.bindings,
          channelType,
          mainAgent.id,
          DEFAULT_ACCOUNT_ID,
        );
      }
      return;
    }

    migrateLegacyChannelBindingInConfig(config, channelType, validAgentIds);
    const accountAgent = entries.find(
      (entry) => entry.id === normalizedAccountId,
    );
    if (accountAgent) {
      config.bindings = upsertBindingsForChannel(
        config.bindings,
        channelType,
        accountAgent.id,
        normalizedAccountId,
      );
    }
  });
  logger.info('Ensured scoped channel binding', {
    channelType,
    accountId: normalizedAccountId,
  });
}

/* Agent 高级配置更新参数 */
export interface AgentConfigUpdateParams {
  agentId: string;
  name?: string;
  modelRef?: string | null;
  identity?: IdentityConfig;
  subagents?: SubagentConfig;
  groupChat?: GroupChatConfig;
  skills?: string[];
  tools?: { allow?: string[]; deny?: string[] };
  thinkingDefault?: string;
  reasoningDefault?: string;
  fastModeDefault?: boolean;
  verboseDefault?: string;
  heartbeat?: {
    enabled?: boolean;
    intervalSeconds?: number;
    timeoutSeconds?: number;
  };
  memorySearch?: { enabled?: boolean; topK?: number; threshold?: number };
  humanDelay?: { enabled?: boolean; minMs?: number; maxMs?: number };
  runtime?: { type: 'embedded' | 'acp' };
  sandbox?: { enabled?: boolean; fsPolicy?: 'none' | 'ro' | 'rw' };
}

/* 身份配置接口 */
interface IdentityConfig {
  name?: string;
  theme?: string;
  emoji?: string;
  avatar?: string;
}

/* 子智能体配置接口 */
interface SubagentConfig {
  allowAgents?: string[];
  model?: string;
  requireAgentId?: boolean;
  maxConcurrent?: number;
  maxSpawnDepth?: number;
  maxChildrenPerAgent?: number;
  runTimeoutSeconds?: number;
  thinking?: string;
}

/* 群聊配置接口 */
interface GroupChatConfig {
  mentionPatterns?: string[];
  historyLimit?: number;
}

/* 更新 Agent 高级配置（支持批量更新多个字段） */
export async function updateAgentConfig(
  params: AgentConfigUpdateParams,
): Promise<AgentsSnapshot> {
  const {
    agentId,
    name,
    modelRef,
    identity,
    subagents,
    groupChat,
    skills,
    tools,
    thinkingDefault,
    reasoningDefault,
    fastModeDefault,
    verboseDefault,
    heartbeat,
    memorySearch,
    humanDelay,
    runtime,
    sandbox,
  } = params;

  let snapshot: AgentsSnapshot | undefined;
  let identityToSync: IdentityConfig | undefined;
  let identityEntry: AgentListEntry | undefined;
  await mutateOpenClawConfig(async (configSnapshot) => {
    const config = configSnapshot as AgentConfigDocument;
    const { agentsConfig, entries } = normalizeAgentsConfig(config);
    const index = entries.findIndex((entry) => entry.id === agentId);
    if (index === -1) {
      throw new Error(`Agent "${agentId}" not found`);
    }

    const nextEntry: AgentListEntry = { ...entries[index] };

    /* 更新名称 */
    if (name !== undefined) {
      nextEntry.name = normalizeAgentName(name);
    }

    /* 更新模型 */
    if (modelRef !== undefined) {
      const normalizedModelRef =
        typeof modelRef === 'string' ? modelRef.trim() : '';
      if (!normalizedModelRef) {
        delete nextEntry.model;
      } else {
        if (!isValidModelRef(normalizedModelRef)) {
          throw new Error('modelRef must be in "provider/model" format');
        }
        // 合并到现有的 model 块：直接覆盖会丢弃用户手工配置的字段（如 fallbacks）。
        const existingModel = entries[index].model;
        const nextModel: AgentModelConfig =
          existingModel && typeof existingModel === 'object'
            ? { ...existingModel, primary: normalizedModelRef }
            : { primary: normalizedModelRef };
        // OpenClaw runtime 会把缺少 fallbacks 字段的 per-agent model 块视为
        // 空的 fallback 覆盖，从而完全抑制 agents.defaults.model.fallbacks。
        // 这里继承默认链，确保切换模型时不会悄悄禁用 failover。
        if (!Array.isArray(nextModel.fallbacks)) {
          const defaultsModel = agentsConfig.defaults?.model;
          const defaultFallbacks =
            defaultsModel && typeof defaultsModel === 'object'
              ? (defaultsModel as AgentModelConfig).fallbacks
              : undefined;
          if (Array.isArray(defaultFallbacks)) {
            const inherited = defaultFallbacks.filter(
              (ref): ref is string =>
                typeof ref === 'string' && ref.trim().length > 0,
            );
            if (inherited.length > 0) {
              nextModel.fallbacks = inherited;
            }
          }
        }
        nextEntry.model = nextModel;
      }
    }

    // info 模型切换后即时重算压缩预留（25% 显式窗口），无需等下次启动 batch-sync
    if (modelRef !== undefined) {
      applyModelAwareCompactionReserveTokensFloor(
        config,
        resolveModelRef(nextEntry.model) ?? resolveModelRef(agentsConfig.defaults?.model),
      );
    }

    /* 更新身份配置（IDENTITY.md 的文件写入延迟到 mutator 之外执行） */
    if (identity !== undefined) {
      nextEntry.identity = identity;
      if (identity && (identity.theme || identity.name)) {
        identityToSync = identity;
        identityEntry = { ...nextEntry };
      }
    }

    /* 更新子智能体配置 */
    if (subagents !== undefined) {
      nextEntry.subagents = subagents;
    }

    /* 更新群聊配置 */
    if (groupChat !== undefined) {
      nextEntry.groupChat = groupChat;
    }

    /* 更新技能配置 */
    if (skills !== undefined) {
      nextEntry.skills = skills;
    }

    /* 更新工具配置 */
    if (tools !== undefined) {
      nextEntry.tools = tools;
    }

    /* 更新思考级别 */
    if (thinkingDefault !== undefined) {
      nextEntry.thinkingDefault = thinkingDefault;
    }

    /* 更新推理可见性 */
    if (reasoningDefault !== undefined) {
      nextEntry.reasoningDefault = reasoningDefault;
    }

    /* 更新快速模式 */
    if (fastModeDefault !== undefined) {
      nextEntry.fastModeDefault = fastModeDefault;
    }

    /* 更新详细模式 */
    if (verboseDefault !== undefined) {
      nextEntry.verboseDefault = verboseDefault;
    }

    /* 更新心跳配置 */
    if (heartbeat !== undefined) {
      nextEntry.heartbeat = heartbeat;
    }

    /* 更新记忆搜索配置 */
    if (memorySearch !== undefined) {
      nextEntry.memorySearch = memorySearch;
    }

    /* 更新人工延迟配置 */
    if (humanDelay !== undefined) {
      nextEntry.humanDelay = humanDelay;
    }

    /* 更新运行时配置 */
    if (runtime !== undefined) {
      nextEntry.runtime = runtime;
    }

    /* 更新沙箱配置 */
    if (sandbox !== undefined) {
      nextEntry.sandbox = sandbox;
    }

    entries[index] = nextEntry;
    config.agents = {
      ...agentsConfig,
      list: entries,
    };

    snapshot = await buildSnapshotFromConfig(config);
  });

  /* 同步写入 IDENTITY.md 到工作区（文件副作用外提，CAS 重放安全） */
  if (identityToSync && identityEntry) {
    await syncIdentityMdToWorkspace(identityEntry, identityToSync).catch(
      (err) => {
        logger.warn('Failed to sync IDENTITY.md to workspace', {
          agentId,
          error: String(err),
        });
      },
    );
  }

  logger.info('Updated agent config', {
    agentId,
    fields: Object.keys(params).filter((k) => k !== 'agentId'),
  });
  return snapshot!;
}
