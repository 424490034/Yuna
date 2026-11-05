/* eslint-disable no-console */
/**
 * OpenClaw Auth Profiles Utility
 * Writes API keys to configured OpenClaw agent auth-profiles.json files
 * so the OpenClaw Gateway can load them for AI provider calls.
 *
 * All file I/O is asynchronous (fs/promises) to avoid blocking the
 * Electron main thread.  On Windows + NTFS + Defender the synchronous
 * equivalents could stall for 500 ms – 2 s+ per call, causing "Not
 * Responding" hangs.
 */
import { access, mkdir, readFile, readdir, writeFile } from 'fs/promises';
import { constants, existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { homedir } from 'os';
import { listConfiguredAgentIds } from './agent-config';
import {
  getProviderDefaultModel,
  getProviderConfig,
} from './provider-registry';
import {
  OPENCLAW_PROVIDER_KEY_MINIMAX,
  OPENCLAW_PROVIDER_KEY_MOONSHOT,
  OPENCLAW_PROVIDER_KEY_MOONSHOT_GLOBAL,
  isOAuthProviderType,
  isOpenClawOAuthPluginProviderKey,
} from './provider-keys';
import {
  mutateOpenClawConfig,
  readOpenClawConfigSnapshot,
  reloadOpenClawSecretsIfRunning,
} from '../gateway/config-delivery';
import {
  inferCustomModelContextWindow,
  inferCustomModelInputModalities,
} from '../shared/providers/model-capabilities';
import { applyModelAwareCompactionReserveTokensFloor } from './openclaw-compaction';
import { normalizePiAiModelCost } from '../shared/pi-ai-model-cost';
import {
  readAuthProfilesFromSqlite,
  writeAuthProfilesToSqlite,
  migrateAuthProfilesJsonToSqliteIfNeeded,
  type PersistedAuthProfilesStore,
} from './openclaw-auth-sqlite';
import {
  getOpenClawDir,
  getOpenClawResolvedDir,
  getElectronApp,
} from './paths';
import { PORTS } from './config';
import { getSetting, setSetting } from './store';
import {
  ensureMemorySearchFtsDefault,
  hasUserMemorySearchConfig,
  MEMORY_SEARCH_FTS_MIGRATION_VERSION,
} from './openclaw-memory-search';
import {
  CLAWX_OPENAI_IMAGE_DEFAULT_MODEL,
  CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
} from './openclaw-image-relay-constants';

const AUTH_STORE_VERSION = 1;
const AUTH_PROFILE_FILENAME = 'auth-profiles.json';
const LEGACY_MINIMAX_OAUTH_PLUGIN_ID = 'minimax-portal-auth';
const MERGED_MINIMAX_PLUGIN_ID = 'minimax';

interface OAuthPluginRegistration {
  canonicalPluginId: string;
  stalePluginIds: string[];
}

function getOAuthPluginRegistration(provider: string): OAuthPluginRegistration {
  if (
    provider === OPENCLAW_PROVIDER_KEY_MINIMAX ||
    provider === 'minimax-portal-cn'
  ) {
    return {
      canonicalPluginId: MERGED_MINIMAX_PLUGIN_ID,
      stalePluginIds: [
        LEGACY_MINIMAX_OAUTH_PLUGIN_ID,
        `${provider}-auth`,
      ].filter((pluginId) => pluginId !== MERGED_MINIMAX_PLUGIN_ID),
    };
  }

  return {
    canonicalPluginId: `${provider}-auth`,
    stalePluginIds: [],
  };
}

function ensureOAuthPluginEnabled(
  config: Record<string, unknown>,
  provider: string,
): void {
  const registration = getOAuthPluginRegistration(provider);
  const plugins = isPlainRecord(config.plugins) ? config.plugins : {};
  const allow = Array.isArray(plugins.allow)
    ? (plugins.allow as unknown[]).filter(
        (value): value is string => typeof value === 'string',
      )
    : [];
  const entries = isPlainRecord(plugins.entries) ? plugins.entries : {};
  const stalePluginIds = new Set(registration.stalePluginIds);
  const nextAllow = allow.filter((pluginId) => !stalePluginIds.has(pluginId));

  if (!nextAllow.includes(registration.canonicalPluginId)) {
    nextAllow.push(registration.canonicalPluginId);
  }

  for (const stalePluginId of stalePluginIds) {
    delete entries[stalePluginId];
  }
  const previousEntry = entries[registration.canonicalPluginId];
  entries[registration.canonicalPluginId] = {
    ...(isPlainRecord(previousEntry) ? previousEntry : {}),
    enabled: true,
  };

  plugins.allow = nextAllow;
  plugins.entries = entries;
  config.plugins = plugins;
}

function removePluginRegistrations(
  config: Record<string, unknown>,
  pluginIds: string[],
): boolean {
  const plugins = isPlainRecord(config.plugins) ? config.plugins : null;
  if (!plugins) return false;
  let modified = false;

  if (Array.isArray(plugins.allow)) {
    const removeSet = new Set(pluginIds);
    const nextAllow = (plugins.allow as unknown[]).filter(
      (value) => typeof value === 'string' && !removeSet.has(value),
    );
    if (nextAllow.length !== plugins.allow.length) {
      plugins.allow = nextAllow;
      modified = true;
    }
  }

  const entries = isPlainRecord(plugins.entries) ? plugins.entries : null;
  if (entries) {
    for (const pluginId of pluginIds) {
      if (pluginId in entries) {
        delete entries[pluginId];
        modified = true;
      }
    }
  }

  return modified;
}

// ── Helpers ──────────────────────────────────────────────────────

/** Non-throwing async existence check (replaces existsSync). */
async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** Ensure a directory exists (replaces mkdirSync). */
async function ensureDir(dir: string): Promise<void> {
  if (!(await fileExists(dir))) {
    await mkdir(dir, { recursive: true });
  }
}

/** Read a JSON file, returning `null` on any error. */
async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    if (!(await fileExists(filePath))) return null;
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Write a JSON file, creating parent directories if needed. */
async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await ensureDir(join(filePath, '..'));
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

// ── Types ────────────────────────────────────────────────────────

interface AuthProfileEntry {
  type: 'api_key';
  provider: string;
  key: string;
}

interface OAuthProfileEntry {
  type: 'oauth';
  provider: string;
  access: string;
  refresh: string;
  expires: number;
  email?: string;
  projectId?: string;
}

interface AuthProfilesStore {
  version: number;
  profiles: Record<string, AuthProfileEntry | OAuthProfileEntry>;
  order?: Record<string, string[]>;
  lastGood?: Record<string, string>;
}

/** 删除指定 provider 的所有 profile 条目，同时清理 order 和 lastGood 引用 */
function removeProfilesForProvider(
  store: AuthProfilesStore,
  provider: string,
): boolean {
  const removedProfileIds = new Set<string>();

  for (const [profileId, profile] of Object.entries(store.profiles)) {
    if (profile?.provider !== provider) {
      continue;
    }
    delete store.profiles[profileId];
    removedProfileIds.add(profileId);
  }

  if (removedProfileIds.size === 0) {
    return false;
  }

  // info 清理 order 中对已删除 profile 的引用
  if (store.order) {
    for (const [orderProvider, profileIds] of Object.entries(store.order)) {
      const nextProfileIds = profileIds.filter(
        (pid) => !removedProfileIds.has(pid),
      );
      if (nextProfileIds.length > 0) {
        store.order[orderProvider] = nextProfileIds;
      } else {
        delete store.order[orderProvider];
      }
    }
  }

  // info 清理 lastGood 中对已删除 profile 的引用
  if (store.lastGood) {
    for (const [lastGoodProvider, profileId] of Object.entries(
      store.lastGood,
    )) {
      if (removedProfileIds.has(profileId)) {
        delete store.lastGood[lastGoodProvider];
      }
    }
  }

  return true;
}

/** 按 profileId 删除单个 profile，支持 expectedType 过滤，清理 order 和 lastGood */
function removeProfileFromStore(
  store: AuthProfilesStore,
  profileId: string,
  expectedType?: AuthProfileEntry['type'] | OAuthProfileEntry['type'],
): boolean {
  const profile = store.profiles[profileId];
  let changed = false;
  const shouldCleanReferences =
    !profile || !expectedType || profile.type === expectedType;
  if (profile && (!expectedType || profile.type === expectedType)) {
    delete store.profiles[profileId];
    changed = true;
  }

  // info 清理 order 中对已删除 profile 的引用
  if (shouldCleanReferences && store.order) {
    for (const [orderProvider, profileIds] of Object.entries(store.order)) {
      const nextProfileIds = profileIds.filter((id) => id !== profileId);
      if (nextProfileIds.length !== profileIds.length) {
        changed = true;
      }
      if (nextProfileIds.length > 0) {
        store.order[orderProvider] = nextProfileIds;
      } else {
        delete store.order[orderProvider];
      }
    }
  }

  // info 清理 lastGood 中对已删除 profile 的引用
  if (shouldCleanReferences && store.lastGood) {
    for (const [lastGoodProvider, lastGoodProfileId] of Object.entries(
      store.lastGood,
    )) {
      if (lastGoodProfileId === profileId) {
        delete store.lastGood[lastGoodProvider];
        changed = true;
      }
    }
  }

  return changed;
}

// ── Auth Profiles I/O ────────────────────────────────────────────

function getAuthProfilesPath(agentId = 'main'): string {
  return join(
    homedir(),
    '.openclaw',
    'agents',
    agentId,
    'agent',
    AUTH_PROFILE_FILENAME,
  );
}

async function readAuthProfiles(agentId = 'main'): Promise<AuthProfilesStore> {
  // SQLite 优先：OpenClaw 2026.6+ gateway 读取 SQLite
  const sqliteStore = readAuthProfilesFromSqlite(agentId);
  if (
    sqliteStore &&
    sqliteStore.profiles &&
    typeof sqliteStore.profiles === 'object'
  ) {
    return sqliteStore as AuthProfilesStore;
  }
  // 回填 JSON：兼容旧 gateway 或迁移前数据
  const filePath = getAuthProfilesPath(agentId);
  try {
    const data = await readJsonFile<AuthProfilesStore>(filePath);
    if (data?.version && data.profiles && typeof data.profiles === 'object') {
      return data;
    }
  } catch (error) {
    console.warn(
      'Failed to read auth-profiles.json, creating fresh store:',
      error,
    );
  }
  return { version: AUTH_STORE_VERSION, profiles: {} };
}

async function writeAuthProfiles(
  store: AuthProfilesStore,
  agentId = 'main',
): Promise<void> {
  // info SQLite 为权威存储（OpenClaw 2026.6+ gateway 读取）
  writeAuthProfilesToSqlite(store as PersistedAuthProfilesStore, agentId);
  // info JSON 双写：兼容旧 gateway 过渡期，失败不阻断主流程
  try {
    await writeJsonFile(getAuthProfilesPath(agentId), store);
  } catch (error) {
    console.warn(
      `Failed to update compatibility auth-profiles.json for agent "${agentId}":`,
      error,
    );
  }
}

/**
 * 迁移所有 agent 的 auth-profiles.json 到 SQLite（首次升级到 OpenClaw 2026.6+ 时）
 * 仅当 SQLite 无数据而 JSON 有数据时迁移，幂等安全
 */
export async function migrateAllAgentAuthProfilesToSqlite(): Promise<void> {
  const agentIds = await discoverAgentIds();
  let migrated = false;
  for (const agentId of agentIds) {
    try {
      migrated =
        (await migrateAuthProfilesJsonToSqliteIfNeeded(agentId)) || migrated;
    } catch (error) {
      console.warn(
        `Failed to migrate auth profiles for agent "${agentId}":`,
        error,
      );
    }
  }
  // info 任何 agent 发生迁移后都需要刷新运行中 gateway 的 secrets 缓存
  if (migrated) {
    await reloadOpenClawSecretsIfRunning();
  }
}

// ── Agent Discovery ──────────────────────────────────────────────

async function discoverAgentIds(): Promise<string[]> {
  const agentsDir = join(homedir(), '.openclaw', 'agents');
  try {
    if (!(await fileExists(agentsDir))) return ['main'];
    return await listConfiguredAgentIds();
  } catch {
    return ['main'];
  }
}

// ── OpenClaw Config Helpers ──────────────────────────────────────

// info v0.5.3 移除了 OPENCLAW_CONFIG_PATH 常量：
// config 读写统一走 config-delivery（mutateOpenClawConfig / readOpenClawConfigSnapshot），
// 文件路径解析收敛到 gateway/config-delivery.ts 内部，本模块不再直接拼路径写盘。
// info feishu 插件 ID 候选列表（使用外部 @larksuite/openclaw-lark，不使用内置 feishu）
// 规范 id 统一为 feishu-openclaw-plugin，openclaw-lark 仅为历史/上游别名
const FEISHU_PLUGIN_ID_CANDIDATES = [
  'feishu-openclaw-plugin',
  'openclaw-lark',
] as const;
const VALID_COMPACTION_MODES = new Set(['default', 'safeguard']);
/** Matches OpenClaw's 200k+ context-window recommendation (see backfillCompactionReserveTokensFloor). */
const DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR = 50_000;
// info 压缩安全策略：关闭质量守卫（避免额外 LLM 校验拖慢压缩），
// 保留策略与标识符规则确保未决事务线索在压缩后不丢失
const YUNA_COMPACTION_IDENTIFIER_INSTRUCTIONS =
  'Preserve only identifiers referenced by unresolved asks, active constraints, modified files, or pending next steps.';
const YUNA_COMPACTION_KEEP_RECENT_TOKENS = 0;
const YUNA_COMPACTION_RECENT_TURNS_PRESERVE = 0;
// info provider 默认空闲超时（秒）：覆盖 OpenClaw 云端 120s 空闲看门狗，
// info 长上下文首字节较慢时避免被误判为无响应并触发降级
const DEFAULT_PROVIDER_REQUEST_TIMEOUT_SECONDS = 600;
// info OpenClaw 2026.7.1-2 仅内置以下渠道扩展；discord/whatsapp/qqbot
// 及其余目录渠道均为外部插件，其显式 allowlist 注册必须保留
const BUILTIN_CHANNEL_IDS = new Set(['telegram', 'imessage']);

/** OpenClaw 2026.7.1 捆绑的"provider-like"插件：无 providers 字段但仍作为 provider 生效 */
const OPTIONAL_PROVIDER_LIKE_BUNDLED_PLUGIN_IDS = new Set([
  'alibaba',
  'deepgram',
  'elevenlabs',
  'groq',
  'microsoft',
  'phone-control',
  'runway',
  'talk-voice',
  'voyage',
]);

/** 关键捆绑插件：allowlist 非空时也必须保留，防止核心能力被 allowlist 阻止 */
const BUNDLED_ALLOWLIST_PRESERVE_IDS = new Set([
  'browser',
  'acpx',
  'memory-core',
]);

/** auth-profile provider key 别名映射（如 openai-codex → openai） */
const AUTH_PROFILE_PROVIDER_KEY_MAP: Record<string, string> = {
  'openai-codex': 'openai',
  'google-gemini-cli': 'google',
  // info zhipu 是旧版 zai provider 的 runtime key，归一化为 zai
  zhipu: 'zai',
};

/**
 * AUTH_PROFILE_PROVIDER_KEY_MAP 的反向映射
 * 将 UI provider key（如 "openai"）映射到所有归一化到它的原始 auth-profile provider key（如 ["openai-codex"]）
 */
const AUTH_PROFILE_PROVIDER_KEY_REVERSE_MAP: Record<string, string[]> =
  Object.entries(AUTH_PROFILE_PROVIDER_KEY_MAP).reduce<
    Record<string, string[]>
  >((acc, [raw, normalized]) => {
    if (!acc[normalized]) acc[normalized] = [];
    acc[normalized].push(raw);
    return acc;
  }, {});

/** 需要固定到内置 agent runtime 的 OpenClaw provider */
const OPENCLAW_PROVIDER_PINNED_AGENT_RUNTIME: Record<string, string> = {
  openai: 'pi',
  'openai-codex': 'pi',
};

/**
 * 返回所有在清理 auth-profile 条目时应被视为等同于 provider 的原始 provider key
 * 始终包含 provider 本身
 */
function expandProviderKeysForDeletion(provider: string): string[] {
  return [provider, ...(AUTH_PROFILE_PROVIDER_KEY_REVERSE_MAP[provider] ?? [])];
}

/** 将 auth-profile provider key 归一化（如 openai-codex → openai） */
function normalizeAuthProfileProviderKey(provider: string): string {
  return AUTH_PROFILE_PROVIDER_KEY_MAP[provider] ?? provider;
}

/** 从 provider 推导可用于 auth-profile 匹配的所有 key */
function expandProviderKeysForLookup(provider: string): string[] {
  const keys = new Set<string>([
    provider,
    normalizeAuthProfileProviderKey(provider),
  ]);
  for (const [raw, normalized] of Object.entries(
    AUTH_PROFILE_PROVIDER_KEY_MAP,
  )) {
    if (provider === normalized || provider === raw) {
      keys.add(raw);
      keys.add(normalized);
    }
  }
  return [...keys];
}

/** 判断 auth-profile 条目是否匹配指定 provider */
function isAuthProfileForProvider(
  profile: AuthProfileEntry | OAuthProfileEntry | undefined,
  providerKeys: Set<string>,
): boolean {
  if (!profile?.provider) return false;
  return (
    providerKeys.has(profile.provider) ||
    providerKeys.has(normalizeAuthProfileProviderKey(profile.provider))
  );
}

/** 按优先级从 auth-profile store 中读取 API Key */
function getApiKeyFromAuthProfileStore(
  store: AuthProfilesStore,
  provider: string,
): string | null {
  const providerKeys = expandProviderKeysForLookup(provider);
  const providerKeySet = new Set(providerKeys);
  for (const key of providerKeys) {
    const lastGoodProfileId = store.lastGood?.[key];
    const lastGoodProfile = lastGoodProfileId
      ? store.profiles[lastGoodProfileId]
      : undefined;
    if (
      lastGoodProfile?.type === 'api_key' &&
      isAuthProfileForProvider(lastGoodProfile, providerKeySet)
    ) {
      return lastGoodProfile.key;
    }
  }

  for (const key of providerKeys) {
    const orderedProfileIds = store.order?.[key] ?? [];
    for (const profileId of orderedProfileIds) {
      const profile = store.profiles[profileId];
      if (
        profile?.type === 'api_key' &&
        isAuthProfileForProvider(profile, providerKeySet)
      ) {
        return profile.key;
      }
    }
  }

  for (const profile of Object.values(store.profiles)) {
    if (
      profile?.type === 'api_key' &&
      isAuthProfileForProvider(profile, providerKeySet)
    ) {
      return profile.key;
    }
  }
  return null;
}

/** 从 profile 条目中提取 provider 集合 */
function addProvidersFromProfileEntries(
  profiles: Record<string, unknown> | undefined,
  target: Set<string>,
  options?: { includeRawKeys?: boolean },
): void {
  if (!profiles || typeof profiles !== 'object') {
    return;
  }

  for (const profile of Object.values(profiles)) {
    const provider =
      typeof (profile as Record<string, unknown>)?.provider === 'string'
        ? ((profile as Record<string, unknown>).provider as string)
        : undefined;
    if (!provider) continue;
    const normalized = normalizeAuthProfileProviderKey(provider);
    target.add(normalized);
    // raw runtime key（如 openai-codex）对活跃 provider 判断有用：
    // filterActiveProviderKeysForUi() 与 ProviderService.listAccounts() 的
    // OAuth account 匹配都依赖它。新版 OpenClaw 不再为这些 provider 保留
    // 显式 models.providers/plugins 条目，auth profile 是唯一信号。
    if (options?.includeRawKeys && provider !== normalized) {
      target.add(provider);
    }
  }
}

/** 从所有 agent 的 auth-profiles 中获取 provider 集合 */
async function getProvidersFromAuthProfileStores(options?: {
  includeRawKeys?: boolean;
}): Promise<Set<string>> {
  const providers = new Set<string>();
  const agentIds = await discoverAgentIds();

  for (const agentId of agentIds) {
    const store = await readAuthProfiles(agentId);
    addProvidersFromProfileEntries(store.profiles, providers, options);
  }

  return providers;
}

/** 从 OpenClaw auth-profiles 中读取指定 provider 的 API Key */
export async function getProviderApiKeyFromOpenClaw(
  provider: string,
): Promise<string | null> {
  const agentIds = await discoverAgentIds();
  for (const agentId of agentIds) {
    const store = await readAuthProfiles(agentId);
    const apiKey = getApiKeyFromAuthProfileStore(store, provider);
    if (apiKey) {
      return apiKey;
    }
  }
  return null;
}

/** 捆绑插件 manifest 摘要（allowlist 保留逻辑需要 providers 判断 provider 插件） */
interface BundledPluginManifest {
  id: string;
  enabledByDefault: boolean;
  providers: string[];
}

/**
 * 扫描 OpenClaw 内置扩展目录，找出所有 enabledByDefault: true 的插件
 * 当 plugins.allow 被显式设置时，OpenClaw 会阻止所有不在列表中的插件
 * 即使是内置插件也会被阻止。此函数发现这些插件以便在 allowlist 中保留它们
 */
let _bundledPluginCache: {
  all: Set<string>;
  enabledByDefault: string[];
  manifestsById: Map<string, BundledPluginManifest>;
} | null = null;
function discoverBundledPlugins(): {
  all: Set<string>;
  enabledByDefault: string[];
  manifestsById: Map<string, BundledPluginManifest>;
} {
  if (_bundledPluginCache) return _bundledPluginCache;
  const all = new Set<string>();
  const enabledByDefault: string[] = [];
  const manifestsById = new Map<string, BundledPluginManifest>();
  try {
    const extensionsDir = join(getOpenClawResolvedDir(), 'dist', 'extensions');
    if (!existsSync(extensionsDir)) {
      _bundledPluginCache = { all, enabledByDefault, manifestsById };
      return _bundledPluginCache;
    }
    for (const entry of readdirSync(extensionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifestPath = join(
        extensionsDir,
        entry.name,
        'openclaw.plugin.json',
      );
      if (!existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
        if (typeof manifest.id === 'string') {
          all.add(manifest.id);
          const providers = Array.isArray(manifest.providers)
            ? (manifest.providers as string[]).filter(
                (p): p is string => typeof p === 'string',
              )
            : [];
          manifestsById.set(manifest.id, {
            id: manifest.id,
            enabledByDefault: manifest.enabledByDefault === true,
            providers,
          });
          if (manifest.enabledByDefault === true) {
            enabledByDefault.push(manifest.id);
          }
        }
      } catch {
        // 格式错误的 manifest — 静默跳过
      }
    }
  } catch {
    // 扩展目录未找到或不可读 — 返回空
  }
  _bundledPluginCache = { all, enabledByDefault, manifestsById };
  return _bundledPluginCache;
}

/**
 * 扫描 ~/.openclaw/extensions 目录，收集已安装的外部插件 id。
 * 用于 allowlist 调和：未安装的外部插件不应继续留在 plugins.allow 中，
 * 否则会产生 "plugin not installed" 警告。
 */
async function discoverInstalledExtensionPluginIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  const extensionRoot = join(homedir(), '.openclaw', 'extensions');

  let entries: Array<{ isDirectory: () => boolean; name: string }>;
  try {
    entries = await readdir(extensionRoot, { withFileTypes: true });
  } catch {
    return ids;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(
      extensionRoot,
      entry.name,
      'openclaw.plugin.json',
    );
    const manifest = await readJsonFile<{ id?: unknown }>(manifestPath);
    if (typeof manifest?.id === 'string' && manifest.id.trim()) {
      ids.add(manifest.id.trim());
    }
  }

  return ids;
}

/** 从 plugins 配置中收集所有插件路径（支持数组 / load 数组 / load.paths 三种形态） */
function collectPluginLoadPathsFromConfig(plugins: unknown): string[] {
  const paths: string[] = [];
  const pushPath = (value: unknown): void => {
    if (typeof value === 'string' && value.trim()) {
      paths.push(value);
    }
  };

  if (Array.isArray(plugins)) {
    for (const value of plugins) pushPath(value);
    return paths;
  }

  if (!isPlainRecord(plugins)) {
    return paths;
  }

  const load = plugins.load;
  if (Array.isArray(load)) {
    for (const value of load) pushPath(value);
  } else if (isPlainRecord(load) && Array.isArray(load.paths)) {
    for (const value of load.paths) pushPath(value);
  }

  return paths;
}

/** 从插件路径读取 manifest 中的插件 id（兼容目录或直接指向 manifest 文件两种形态） */
async function readPluginManifestIdFromPath(
  pluginPath: string,
): Promise<string | null> {
  const candidates = [
    join(pluginPath, 'openclaw.plugin.json'),
    join(dirname(pluginPath), 'openclaw.plugin.json'),
  ];

  for (const manifestPath of candidates) {
    const manifest = await readJsonFile<{ id?: unknown }>(manifestPath);
    if (typeof manifest?.id === 'string' && manifest.id.trim()) {
      return manifest.id.trim();
    }
  }

  return null;
}

/** 从配置的 plugins.load 路径中发现当前已加载的外部插件 id */
async function discoverLoadedPluginIdsFromConfig(
  config: Record<string, unknown>,
): Promise<Set<string>> {
  const ids = new Set<string>();
  const pluginPaths = collectPluginLoadPathsFromConfig(config.plugins);

  for (const pluginPath of pluginPaths) {
    const pluginId = await readPluginManifestIdFromPath(pluginPath);
    if (pluginId) {
      ids.add(pluginId);
    }
  }

  return ids;
}

async function readOpenClawJson(): Promise<Record<string, unknown>> {
  // info 运行时走 gateway RPC 读取最新快照；否则走 config-delivery 文件回退
  return (await readOpenClawConfigSnapshot()).config;
}

async function resolveInstalledFeishuPluginId(): Promise<string | null> {
  const extensionRoot = join(homedir(), '.openclaw', 'extensions');
  for (const dirName of FEISHU_PLUGIN_ID_CANDIDATES) {
    const manifestPath = join(extensionRoot, dirName, 'openclaw.plugin.json');
    const manifest = await readJsonFile<{ id?: unknown }>(manifestPath);
    if (typeof manifest?.id === 'string' && manifest.id.trim()) {
      return manifest.id.trim();
    }
  }
  return null;
}

/* 读取 agents.defaults.model 的默认模型引用（字符串或 {primary} 均兼容） */
function getDefaultModelRef(config: Record<string, unknown>): string | undefined {
  const agents = config.agents;
  const defaults = agents && typeof agents === 'object'
    ? (agents as Record<string, unknown>).defaults
    : undefined;
  const model = defaults && typeof defaults === 'object'
    ? (defaults as Record<string, unknown>).model
    : undefined;
  if (typeof model === 'string' && model.trim()) return model.trim();
  if (model && typeof model === 'object') {
    const primary = (model as Record<string, unknown>).primary;
    if (typeof primary === 'string' && primary.trim()) return primary.trim();
  }
  return undefined;
}

function normalizeAgentsDefaultsCompactionMode(
  config: Record<string, unknown>,
): void {
  const agents =
    config.agents && typeof config.agents === 'object'
      ? (config.agents as Record<string, unknown>)
      : null;
  if (!agents) return;

  const defaults =
    agents.defaults && typeof agents.defaults === 'object'
      ? (agents.defaults as Record<string, unknown>)
      : null;
  if (!defaults) return;

  const compaction =
    defaults.compaction && typeof defaults.compaction === 'object'
      ? (defaults.compaction as Record<string, unknown>)
      : null;
  if (!compaction) return;

  const mode = compaction.mode;
  if (
    typeof mode === 'string' &&
    mode.length > 0 &&
    !VALID_COMPACTION_MODES.has(mode)
  ) {
    compaction.mode = 'default';
  }
}

/**
 * Seed agents.defaults.compaction when yuan-platform has not yet
 * written one. Applies safeguard mode + a 50k
 * reserveTokensFloor that matches OpenClaw's 200k+ context-window
 * recommendation, plus the compaction safety policy fields.
 *
 * Returns true when the config was modified.
 */
function ensureCompactionSafeguardDefault(
  config: Record<string, unknown>,
): boolean {
  const agents =
    config.agents && typeof config.agents === 'object'
      ? (config.agents as Record<string, unknown>)
      : null;
  if (!agents) return false;

  const defaults =
    agents.defaults && typeof agents.defaults === 'object'
      ? (agents.defaults as Record<string, unknown>)
      : null;
  if (!defaults || defaults.compaction !== undefined) return false;

  defaults.compaction = {
    mode: 'safeguard',
    qualityGuard: { enabled: false },
    keepRecentTokens: YUNA_COMPACTION_KEEP_RECENT_TOKENS,
    recentTurnsPreserve: YUNA_COMPACTION_RECENT_TURNS_PRESERVE,
    identifierPolicy: 'custom',
    identifierInstructions: YUNA_COMPACTION_IDENTIFIER_INSTRUCTIONS,
    reserveTokensFloor: DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR,
    midTurnPrecheck: { enabled: true },
  };
  agents.defaults = defaults;
  config.agents = agents;
  return true;
}

/**
 * Backfill `reserveTokensFloor` on compaction configs that were seeded
 * without one. OpenClaw's built-in default (20k) is too low once
 * contextWindow backfill activates safeguard compaction on 200k+ models.
 *
 * Returns true when the config was modified.
 */
function backfillCompactionReserveTokensFloor(
  config: Record<string, unknown>,
): boolean {
  const agents =
    config.agents && typeof config.agents === 'object'
      ? (config.agents as Record<string, unknown>)
      : null;
  if (!agents) return false;

  const defaults =
    agents.defaults && typeof agents.defaults === 'object'
      ? (agents.defaults as Record<string, unknown>)
      : null;
  if (!defaults) return false;

  const compaction =
    defaults.compaction && typeof defaults.compaction === 'object'
      ? (defaults.compaction as Record<string, unknown>)
      : null;
  if (!compaction || compaction.reserveTokensFloor !== undefined) return false;

  compaction.reserveTokensFloor = DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR;
  defaults.compaction = compaction;
  agents.defaults = defaults;
  config.agents = agents;
  return true;
}

/**
 * Backfill missing compaction safety policy fields on existing compaction
 * configs (seeded before the safety fields were introduced). Explicit user
 * choices for reserveTokensFloor / midTurnPrecheck.enabled are preserved.
 *
 * Returns true when the config was modified.
 */
function syncCompactionSafetyDefaults(config: Record<string, unknown>): boolean {
  const agents =
    config.agents && typeof config.agents === 'object'
      ? (config.agents as Record<string, unknown>)
      : null;
  if (!agents) return false;

  const defaults =
    agents.defaults && typeof agents.defaults === 'object'
      ? (agents.defaults as Record<string, unknown>)
      : null;
  if (!defaults) return false;

  const compaction =
    defaults.compaction && typeof defaults.compaction === 'object'
      ? (defaults.compaction as Record<string, unknown>)
      : null;
  if (!compaction) return false;

  let changed = false;
  // 质量守卫固定关闭：压缩时额外 LLM 校验会显著拖慢长会话压缩
  if (
    !isPlainRecord(compaction.qualityGuard)
    || compaction.qualityGuard.enabled !== false
    || Object.keys(compaction.qualityGuard).some((key) => key !== 'enabled')
  ) {
    compaction.qualityGuard = { enabled: false };
    changed = true;
  }
  if (compaction.recentTurnsPreserve !== YUNA_COMPACTION_RECENT_TURNS_PRESERVE) {
    compaction.recentTurnsPreserve = YUNA_COMPACTION_RECENT_TURNS_PRESERVE;
    changed = true;
  }
  if (compaction.keepRecentTokens !== YUNA_COMPACTION_KEEP_RECENT_TOKENS) {
    compaction.keepRecentTokens = YUNA_COMPACTION_KEEP_RECENT_TOKENS;
    changed = true;
  }
  // 标识符保留策略：压缩摘要只保留未决事务相关的标识符，防止任务线索丢失
  if (compaction.identifierPolicy !== 'custom') {
    compaction.identifierPolicy = 'custom';
    changed = true;
  }
  if (compaction.identifierInstructions !== YUNA_COMPACTION_IDENTIFIER_INSTRUCTIONS) {
    compaction.identifierInstructions = YUNA_COMPACTION_IDENTIFIER_INSTRUCTIONS;
    changed = true;
  }
  if (compaction.reserveTokensFloor === undefined) {
    compaction.reserveTokensFloor = DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR;
    changed = true;
  }
  // 回合中预检：压缩前主动评估上下文水位，显式用户选择保留
  if (compaction.midTurnPrecheck === undefined) {
    compaction.midTurnPrecheck = { enabled: true };
    changed = true;
  } else if (
    isPlainRecord(compaction.midTurnPrecheck)
    && compaction.midTurnPrecheck.enabled === undefined
  ) {
    compaction.midTurnPrecheck.enabled = true;
    changed = true;
  }

  if (!changed) return false;
  defaults.compaction = compaction;
  agents.defaults = defaults;
  config.agents = agents;
  return true;
}

// info v0.5.3 移除了私有的 writeOpenClawJson helper：
// config 写盘已迁移到 mutateOpenClawConfig（gateway/config-delivery），
// 各 mutator 在写盘前只需调用 normalizeAgentsDefaultsCompactionMode(config)，
// commands.restart 的 SIGUSR1 授权逻辑也一并废弃（改用 gateway RPC secrets.reload）。

// ── Exported Functions (all async) ───────────────────────────────

/**
 * Save an OAuth token to OpenClaw's auth-profiles.json.
 */
export async function saveOAuthTokenToOpenClaw(
  provider: string,
  token: {
    access: string;
    refresh: string;
    expires: number;
    email?: string;
    projectId?: string;
  },
  agentId?: string,
): Promise<void> {
  const agentIds = agentId ? [agentId] : await discoverAgentIds();
  if (agentIds.length === 0) agentIds.push('main');

  for (const id of agentIds) {
    const store = await readAuthProfiles(id);
    const profileId = `${provider}:default`;

    store.profiles[profileId] = {
      type: 'oauth',
      provider,
      access: token.access,
      refresh: token.refresh,
      expires: token.expires,
      email: token.email,
      projectId: token.projectId,
    };

    if (!store.order) store.order = {};
    if (!store.order[provider]) store.order[provider] = [];
    if (!store.order[provider].includes(profileId)) {
      store.order[provider].push(profileId);
    }

    if (!store.lastGood) store.lastGood = {};
    store.lastGood[provider] = profileId;

    await writeAuthProfiles(store, id);
  }
  // info auth-profiles 变更后刷新运行中 gateway 的 secrets 缓存
  await reloadOpenClawSecretsIfRunning();
  console.log(
    `Saved OAuth token for provider "${provider}" to OpenClaw auth-profiles (agents: ${agentIds.join(', ')})`,
  );
}

/**
 * Retrieve an OAuth token from OpenClaw's auth-profiles.json.
 * Useful when the Gateway does not natively inject the Authorization header.
 *
 * @param provider - Provider type (e.g., 'minimax-portal')
 * @param agentId - Optional single agent ID to read from, defaults to 'main'
 * @returns The OAuth token access string or null if not found
 */
async function _getOAuthTokenFromOpenClaw(
  provider: string,
  agentId = 'main',
): Promise<string | null> {
  try {
    const store = await readAuthProfiles(agentId);
    const profileId = `${provider}:default`;
    const profile = store.profiles[profileId];

    if (profile && profile.type === 'oauth' && 'access' in profile) {
      return (profile as OAuthProfileEntry).access;
    }
  } catch (err) {
    console.warn(`[getOAuthToken] Failed to read token for ${provider}:`, err);
  }
  return null;
}

/**
 * Save a provider API key to OpenClaw's auth-profiles.json
 */
export async function saveProviderKeyToOpenClaw(
  provider: string,
  apiKey: string,
  agentId?: string,
): Promise<void> {
  if (isOAuthProviderType(provider) && !apiKey) {
    console.log(
      `Skipping auth-profiles write for OAuth provider "${provider}" (no API key provided, using OAuth)`,
    );
    return;
  }
  const agentIds = agentId ? [agentId] : await discoverAgentIds();
  if (agentIds.length === 0) agentIds.push('main');

  for (const id of agentIds) {
    const store = await readAuthProfiles(id);
    const profileId = `${provider}:default`;

    store.profiles[profileId] = { type: 'api_key', provider, key: apiKey };

    if (!store.order) store.order = {};
    if (!store.order[provider]) store.order[provider] = [];
    if (!store.order[provider].includes(profileId)) {
      store.order[provider].push(profileId);
    }

    if (!store.lastGood) store.lastGood = {};
    store.lastGood[provider] = profileId;

    await writeAuthProfiles(store, id);
  }
  // info auth-profiles 变更后刷新运行中 gateway 的 secrets 缓存
  await reloadOpenClawSecretsIfRunning();
  console.log(
    `Saved API key for provider "${provider}" to OpenClaw auth-profiles (agents: ${agentIds.join(', ')})`,
  );
}

/**
 * Remove a provider API key from OpenClaw auth-profiles.json
 */
export async function removeProviderKeyFromOpenClaw(
  provider: string,
  agentId?: string,
): Promise<void> {
  const agentIds = agentId ? [agentId] : await discoverAgentIds();
  if (agentIds.length === 0) agentIds.push('main');
  let modified = false;

  for (const id of agentIds) {
    const store = await readAuthProfiles(id);
    if (removeProfileFromStore(store, `${provider}:default`, 'api_key')) {
      await writeAuthProfiles(store, id);
      modified = true;
    }
  }
  if (modified) {
    // info auth-profiles 变更后刷新运行中 gateway 的 secrets 缓存
    await reloadOpenClawSecretsIfRunning();
  }
  console.log(
    `Removed API key for provider "${provider}" from OpenClaw auth-profiles (agents: ${agentIds.join(', ')})`,
  );
}

/**
 * Remove a provider completely from OpenClaw (delete config, disable plugins, delete keys)
 *
 * info v0.5.3 顺序：authoritative config 先行 → models.json → auth-profiles。
 * config 变更成功后才清理 sidecar 凭据与 model registry，避免 config 失败时
 * 出现凭据已被删但 provider 仍残留在 config 的不一致状态（调用方可安全重试）。
 * auth-profiles 变更成功后刷新运行中 gateway 的 secrets 缓存。
 */
export async function removeProviderFromOpenClaw(
  provider: string,
): Promise<void> {
  // info 必须同时删除 AUTH_PROFILE_PROVIDER_KEY_MAP 中映射到该 provider 的原始 key
  // info 否则 getProvidersFromAuthProfileStores() 会重新添加该 provider 导致循环
  const providerKeysToRemove = expandProviderKeysForDeletion(provider);
  const agentIds = await discoverAgentIds();
  if (agentIds.length === 0) agentIds.push('main');

  // 1. 提交 authoritative config（mutateOpenClawConfig 内部 CAS 重放，必须为纯计算）
  await mutateOpenClawConfig((config) => {
    let modified = false;

    const pluginRegistration = getOAuthPluginRegistration(provider);
    const pluginIdsToRemove = [
      pluginRegistration.canonicalPluginId,
      ...pluginRegistration.stalePluginIds,
    ];
    if (removePluginRegistrations(config, pluginIdsToRemove)) {
      modified = true;
    }

    // Remove from models.providers
    // info 同时清理别名 key（如 zai 的旧 runtime key "zhipu"），防止残留
    const models = config.models as Record<string, unknown> | undefined;
    const providers = (models?.providers ?? {}) as Record<string, unknown>;
    const providerKeysForProviders = new Set(
      expandProviderKeysForDeletion(provider),
    );
    for (const keyToRemove of providerKeysForProviders) {
      if (providers[keyToRemove]) {
        delete providers[keyToRemove];
        modified = true;
      }
    }
    if (models) {
      models.providers = providers;
      config.models = models;
    }

    // info 清理 auth.profiles 中属于该 provider 的条目
    const auth =
      config.auth && typeof config.auth === 'object'
        ? (config.auth as Record<string, unknown>)
        : null;
    const authProfiles =
      auth?.profiles && typeof auth.profiles === 'object'
        ? (auth.profiles as Record<
            string,
            AuthProfileEntry | OAuthProfileEntry
          >)
        : null;
    if (authProfiles) {
      // info 同时清理映射到该 provider 的原始 auth-profile provider key
      const providerKeysToClean = new Set(
        expandProviderKeysForDeletion(provider),
      );
      for (const [profileId, profile] of Object.entries(authProfiles)) {
        if (!providerKeysToClean.has(profile?.provider)) {
          continue;
        }
        delete authProfiles[profileId];
        modified = true;
      }
    }

    // Clean up agents.defaults.model references that point to the deleted provider.
    // Model refs use the format "providerType/modelId", e.g. "openai/gpt-4".
    // Leaving stale refs causes the Gateway to report "Unknown model" errors.
    // info 同时检查别名 key 的前缀（如 zai 和 zhipu），防止残留引用
    const agents = config.agents as Record<string, unknown> | undefined;
    const agentDefaults =
      agents?.defaults && typeof agents.defaults === 'object'
        ? (agents.defaults as Record<string, unknown>)
        : null;
    if (agentDefaults?.model && typeof agentDefaults.model === 'object') {
      const modelCfg = agentDefaults.model as Record<string, unknown>;
      const allPrefixes = expandProviderKeysForDeletion(provider).map(
        (key) => `${key}/`,
      );

      if (
        typeof modelCfg.primary === 'string' &&
        allPrefixes.some((prefix) =>
          (modelCfg.primary as string).startsWith(prefix),
        )
      ) {
        delete modelCfg.primary;
        modified = true;
      }

      if (Array.isArray(modelCfg.fallbacks)) {
        const filtered = (modelCfg.fallbacks as string[]).filter(
          (fb) => !allPrefixes.some((prefix) => fb.startsWith(prefix)),
        );
        if (filtered.length !== modelCfg.fallbacks.length) {
          modelCfg.fallbacks = filtered.length > 0 ? filtered : undefined;
          modified = true;
        }
      }
    }

    if (modified) {
      // info 写盘前的 compaction mode 规范化；CAS 层通过 deep-equal 检测是否有变更
      normalizeAgentsDefaultsCompactionMode(config);
    }
  });

  // 2. Remove from models.json (per-agent model registry used by pi-ai directly)
  for (const id of agentIds) {
    const modelsPath = join(
      homedir(),
      '.openclaw',
      'agents',
      id,
      'agent',
      'models.json',
    );
    if (!(await fileExists(modelsPath))) continue;
    try {
      const raw = await readFile(modelsPath, 'utf-8');
      const data = JSON.parse(raw) as Record<string, unknown>;
      const providers = data.providers as Record<string, unknown> | undefined;
      if (providers && providers[provider]) {
        delete providers[provider];
        await writeFile(modelsPath, JSON.stringify(data, null, 2), 'utf-8');
        console.log(
          `Removed models.json entry for provider "${provider}" (agent "${id}")`,
        );
      }
    } catch (err) {
      console.warn(
        `Failed to remove provider ${provider} from models.json (agent "${id}"):`,
        err,
      );
    }
  }

  // 3. Remove auth-profiles（保持最后，每批成功后立即刷新 gateway secrets 缓存）
  let authProfilesModified = false;
  let authWriteError: unknown;
  try {
    for (const id of agentIds) {
      const store = await readAuthProfiles(id);
      let storeModified = false;
      for (const key of providerKeysToRemove) {
        if (removeProfilesForProvider(store, key)) {
          storeModified = true;
        }
      }
      if (storeModified) {
        await writeAuthProfiles(store, id);
        authProfilesModified = true;
      }
    }
  } catch (error) {
    authWriteError = error;
  }
  if (authProfilesModified) {
    try {
      await reloadOpenClawSecretsIfRunning();
    } catch (reloadError) {
      if (authWriteError) {
        throw new AggregateError(
          [authWriteError, reloadError],
          `Failed to remove provider "${provider}" auth profiles and refresh OpenClaw secrets`,
          { cause: reloadError },
        );
      }
      throw reloadError;
    }
  }
  if (authWriteError) {
    throw authWriteError;
  }
}

/**
 * Update the OpenClaw config to use the given provider and model
 * Writes to ~/.openclaw/openclaw.json
 */
export async function setOpenClawDefaultModel(
  provider: string,
  modelOverride?: string,
  fallbackModels: string[] = [],
): Promise<void> {
  // info 所有外部副作用（日志）外提到 mutator 之外，保持 mutator 纯函数语义（CAS 可重放）
  const model = normalizeModelRef(provider, modelOverride);
  if (!model) {
    console.warn(`No default model mapping for provider "${provider}"`);
    return;
  }
  const modelId = extractModelId(provider, model);
  const fallbackModelIds = extractFallbackModelIds(provider, fallbackModels);
  const providerCfg = getProviderConfig(provider);
  let providerConfiguredLog: string | undefined;

  await mutateOpenClawConfig((config) => {
    ensureMoonshotKimiWebSearchCnBaseUrl(config, provider);

    // Set the default model for the agents
    const agents = (config.agents || {}) as Record<string, unknown>;
    const defaults = (agents.defaults || {}) as Record<string, unknown>;
    defaults.model = {
      primary: model,
      fallbacks: fallbackModels,
    };
    agents.defaults = defaults;
    config.agents = agents;

    // Configure models.providers for providers that need explicit registration.
    if (providerCfg) {
      upsertOpenClawProviderEntry(config, provider, {
        baseUrl: providerCfg.baseUrl,
        api: providerCfg.api,
        apiKeyEnv: providerCfg.apiKeyEnv,
        headers: providerCfg.headers,
        modelIds: [modelId, ...fallbackModelIds],
        includeRegistryModels: true,
        // info replace：models[] 仅保留 registry + 当前主/备用模型，用户删除备用模型后旧 id 即被清理
        mergeExistingModels: false,
      });
      providerConfiguredLog = `Configured models.providers.${provider} with baseUrl=${providerCfg.baseUrl}, model=${modelId}`;
    } else {
      // Built-in provider: remove any stale models.providers entry
      const models = (config.models || {}) as Record<string, unknown>;
      const providers = (models.providers || {}) as Record<string, unknown>;
      if (providers[provider]) {
        delete providers[provider];
        models.providers = providers;
        config.models = models;
        providerConfiguredLog = `Removed stale models.providers.${provider} (built-in provider)`;
      }
    }

    // Ensure gateway mode is set
    const gateway = (config.gateway || {}) as Record<string, unknown>;
    if (!gateway.mode) gateway.mode = 'local';
    config.gateway = gateway;

    // info 写盘前的 compaction mode 规范化；CAS 层通过 deep-equal 检测是否有变更
    normalizeAgentsDefaultsCompactionMode(config);
  });
  if (providerConfiguredLog) {
    console.log(providerConfiguredLog);
  }
  console.log(
    `Set OpenClaw default model to "${model}" for provider "${provider}"`,
  );
}

/**
 * 为已存在的 models.providers 补齐空闲超时（幂等，启动时调用）。
 * 覆盖历史安装：这些 provider 条目在升级前没有 timeoutSeconds。
 * @returns 发生变更的运行时 provider key 列表（用于日志）
 */
export async function ensureOpenClawProviderTimeoutDefaults(): Promise<
  string[]
> {
  const updated: string[] = [];

  await mutateOpenClawConfig((config) => {
    const models = isPlainRecord(config.models) ? config.models : null;
    const providers =
      models && isPlainRecord(models.providers) ? models.providers : null;
    if (!models || !providers) return;

    for (const [provider, entry] of Object.entries(providers)) {
      if (!isPlainRecord(entry)) continue;
      if (entry.timeoutSeconds !== undefined) continue;
      entry.timeoutSeconds = DEFAULT_PROVIDER_REQUEST_TIMEOUT_SECONDS;
      updated.push(provider);
    }

    models.providers = providers;
    config.models = models;
  });

  return updated;
}

interface RuntimeProviderConfigOverride {
  baseUrl?: string;
  api?: string;
  apiKeyEnv?: string;
  headers?: Record<string, string>;
  authHeader?: boolean;
  /** 备用模型 id 列表（不含 provider 前缀），与主模型一起写入 models.providers.models[] */
  fallbackModelIds?: string[];
}

type ProviderEntryBuildOptions = {
  baseUrl: string;
  api: string;
  apiKeyEnv?: string;
  headers?: Record<string, string>;
  authHeader?: boolean;
  request?: Record<string, unknown>;
  modelIds?: string[];
  includeRegistryModels?: boolean;
  mergeExistingModels?: boolean;
  /** 是否根据 modelId 推断运行时模型的输入模态（图像/文本），保留自定义 Provider 的多模态能力 */
  inferRuntimeModelInputs?: boolean;
};

function normalizeModelRef(
  provider: string,
  modelOverride?: string,
): string | undefined {
  const rawModel = modelOverride || getProviderDefaultModel(provider);
  if (!rawModel) return undefined;
  return rawModel.startsWith(`${provider}/`)
    ? rawModel
    : `${provider}/${rawModel}`;
}

function extractModelId(provider: string, modelRef: string): string {
  return modelRef.startsWith(`${provider}/`)
    ? modelRef.slice(provider.length + 1)
    : modelRef;
}

function extractFallbackModelIds(
  provider: string,
  fallbackModels: string[],
): string[] {
  return fallbackModels
    .filter((fallback) => fallback.startsWith(`${provider}/`))
    .map((fallback) => fallback.slice(provider.length + 1));
}

function mergeProviderModels(
  ...groups: Array<Array<Record<string, unknown>>>
): Array<Record<string, unknown>> {
  const merged: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();

  for (const group of groups) {
    for (const item of group) {
      const id = typeof item?.id === 'string' ? item.id : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      merged.push(item);
    }
  }
  return merged;
}

function applyPinnedAgentRuntime(
  provider: string,
  nextProvider: Record<string, unknown>,
): void {
  const pinnedRuntimeId = OPENCLAW_PROVIDER_PINNED_AGENT_RUNTIME[provider];
  if (!pinnedRuntimeId) return;

  const existing = nextProvider.agentRuntime;
  if (
    isPlainRecord(existing) &&
    typeof existing.id === 'string' &&
    existing.id.trim()
  ) {
    return;
  }

  nextProvider.agentRuntime = { id: pinnedRuntimeId };
}

function applyOpenClawProviderAgentRuntimePinsToConfig(
  config: Record<string, unknown>,
): string[] {
  const models = (config.models || {}) as Record<string, unknown>;
  const providers = (models.providers || {}) as Record<string, unknown>;
  const pinned: string[] = [];

  for (const provider of Object.keys(OPENCLAW_PROVIDER_PINNED_AGENT_RUNTIME)) {
    const entry = providers[provider];
    if (!isPlainRecord(entry)) continue;

    const before = entry.agentRuntime;
    applyPinnedAgentRuntime(provider, entry);
    if (before !== entry.agentRuntime) {
      providers[provider] = entry;
      pinned.push(provider);
    }
  }

  if (pinned.length > 0) {
    models.providers = providers;
    config.models = models;
  }

  return pinned;
}

export async function ensureOpenClawProviderAgentRuntimePins(): Promise<
  string[]
> {
  let pinned: string[] = [];

  await mutateOpenClawConfig((config) => {
    pinned = applyOpenClawProviderAgentRuntimePinsToConfig(config);

    if (pinned.length > 0) {
      normalizeAgentsDefaultsCompactionMode(config);
    }
  });

  return pinned;
}

function upsertOpenClawProviderEntry(
  config: Record<string, unknown>,
  provider: string,
  options: ProviderEntryBuildOptions,
): void {
  const models = (config.models || {}) as Record<string, unknown>;
  const providers = (models.providers || {}) as Record<string, unknown>;
  const removedLegacyMoonshot = removeLegacyMoonshotProviderEntry(
    provider,
    providers,
  );
  const existingProvider =
    providers[provider] && typeof providers[provider] === 'object'
      ? (providers[provider] as Record<string, unknown>)
      : {};

  const existingModels =
    options.mergeExistingModels && Array.isArray(existingProvider.models)
      ? (existingProvider.models as Array<Record<string, unknown>>)
      : [];
  const registryModels = options.includeRegistryModels
    ? ((getProviderConfig(provider)?.models ?? []).map((m) => ({
        ...m,
      })) as Array<Record<string, unknown>>)
    : [];
  const runtimeModels = (options.modelIds ?? []).map((id) => ({
    id,
    name: id,
    ...(options.inferRuntimeModelInputs
      ? {
          input: inferCustomModelInputModalities(id),
          // info 若无显式 contextWindow，OpenClaw 无法为 custom provider 做预算 compaction，
          // 长会话会以 context overflow 失败（v0.5.3 同步）
          contextWindow: inferCustomModelContextWindow(id, {
            providerKey: provider,
            apiProtocol: options.api,
          }),
        }
      : {}),
  }));

  const nextProvider: Record<string, unknown> = {
    ...existingProvider,
    baseUrl: options.baseUrl,
    api: options.api,
    models: mergeProviderModels(registryModels, existingModels, runtimeModels),
  };
  if (options.apiKeyEnv) nextProvider.apiKey = options.apiKeyEnv;
  // info 补 600s 空闲超时；已显式配置的值优先
  if (nextProvider.timeoutSeconds === undefined) {
    nextProvider.timeoutSeconds = DEFAULT_PROVIDER_REQUEST_TIMEOUT_SECONDS;
  }
  if (options.headers !== undefined) {
    if (Object.keys(options.headers).length > 0) {
      nextProvider.headers = options.headers;
    } else {
      delete nextProvider.headers;
    }
  }
  if (options.authHeader !== undefined) {
    nextProvider.authHeader = options.authHeader;
  } else {
    delete nextProvider.authHeader;
  }
  if (options.request !== undefined) {
    if (Object.keys(options.request).length > 0) {
      nextProvider.request = options.request;
    } else {
      delete nextProvider.request;
    }
  }

  applyPinnedAgentRuntime(provider, nextProvider);

  providers[provider] = nextProvider;
  models.providers = providers;
  config.models = models;

  if (removedLegacyMoonshot) {
    console.log('Removed legacy models.providers.moonshot alias entry');
  }
}

function removeLegacyMoonshotProviderEntry(
  _provider: string,
  _providers: Record<string, unknown>,
): boolean {
  return false;
}

/**
 * Backfill `contextWindow` on `models.providers.custom-*` rows that lack both
 * `contextWindow` and `contextTokens`.
 *
 * Without an explicit contextWindow, the embedded runner skips preemptive
 * compaction and context-window guarding for custom providers, so long sessions
 * only fail at the provider with "Context overflow: prompt too large" instead
 * of being compacted early.
 *
 * Deliberately scoped to `custom-` keys: registry providers own their
 * metadata, and small local models (ollama) must not inherit a large window.
 *
 * info 使用 yuan 已有的 isPlainRecord 与 2 参 inferCustomModelContextWindow。
 *
 * @returns 已回填的 `providerKey/modelId` 列表（用于日志输出）
 */
function backfillCustomProviderModelContextWindows(
  config: Record<string, unknown>,
): string[] {
  const models = (config.models || {}) as Record<string, unknown>;
  const providers = (models.providers || {}) as Record<string, unknown>;
  const backfilled: string[] = [];

  for (const [providerKey, entry] of Object.entries(providers)) {
    if (!providerKey.startsWith('custom-') || !isPlainRecord(entry)) continue;
    const rows = Array.isArray(entry.models) ? entry.models : [];
    for (const row of rows) {
      if (!isPlainRecord(row) || typeof row.id !== 'string' || !row.id)
        continue;
      if (
        typeof row.contextWindow === 'number' ||
        typeof row.contextTokens === 'number'
      ) {
        continue;
      }
      row.contextWindow = inferCustomModelContextWindow(row.id, {
        providerKey,
        apiProtocol: typeof entry.api === 'string' ? entry.api : undefined,
      });
      backfilled.push(`${providerKey}/${row.id}`);
    }
  }

  return backfilled;
}

/** 检查值是否为普通对象（非数组、非 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 运行时生成的 provider key 模式（custom/ollama-<8位后缀>） */
const RUNTIME_GENERATED_PROVIDER_KEY = /^(custom|ollama)-[a-z0-9]+$/i;

/** 判断 provider key 是否为运行时生成（custom/ollama） */
function isRuntimeGeneratedProviderKey(providerKey: string): boolean {
  return RUNTIME_GENERATED_PROVIDER_KEY.test(providerKey);
}

/**
 * 从 modelRef 中提取 provider key（"providerKey/modelId" 的前缀部分）
 * @param modelRef - 模型引用字符串
 * @returns provider key，格式无效时返回 null
 */
function getModelRefProviderKey(modelRef: string): string | null {
  const separatorIndex = modelRef.indexOf('/');
  if (separatorIndex <= 0 || separatorIndex >= modelRef.length - 1) {
    return null;
  }
  return modelRef.slice(0, separatorIndex);
}

/**
 * 删除空的 model 配置（无 primary 且无 fallbacks 时移除 model 字段）
 * @param parent - 包含 model 字段的父对象
 */
function deleteModelConfigIfEmpty(parent: Record<string, unknown>): void {
  const modelCfg = parent.model;
  if (!isPlainRecord(modelCfg)) return;

  const hasPrimary =
    typeof modelCfg.primary === 'string' && modelCfg.primary.trim();
  const hasFallbacks =
    Array.isArray(modelCfg.fallbacks) &&
    (modelCfg.fallbacks as unknown[]).length > 0;
  if (!hasPrimary && !hasFallbacks) {
    delete parent.model;
  }
}

/**
 * 清理单个 model 配置中指向已删除运行时 provider 的失效引用
 *
 * info 纯函数：不产生日志或其他副作用，可安全用于 mutateOpenClawConfig 的 mutator 内
 * （调用方 pruneStaleRuntimeAgentModelRefs 在 agent-config.ts 的 mutator 中运行）。
 *
 * @param modelCfg - model 配置对象
 * @param activeProviders - 当前活跃的 provider key 集合
 * @returns 是否发生了修改
 */
function pruneStaleRuntimeModelConfig(
  modelCfg: Record<string, unknown>,
  activeProviders: Set<string>,
): boolean {
  let modified = false;
  const primary =
    typeof modelCfg.primary === 'string' ? modelCfg.primary.trim() : '';
  if (primary) {
    const providerKey = getModelRefProviderKey(primary);
    if (
      providerKey &&
      isRuntimeGeneratedProviderKey(providerKey) &&
      !activeProviders.has(providerKey)
    ) {
      delete modelCfg.primary;
      modified = true;
    }
  }

  if (Array.isArray(modelCfg.fallbacks)) {
    const filtered = (modelCfg.fallbacks as string[]).filter((fallback) => {
      const providerKey = getModelRefProviderKey(fallback);
      if (!providerKey) return true;
      if (!isRuntimeGeneratedProviderKey(providerKey)) return true;
      return activeProviders.has(providerKey);
    });
    if (filtered.length !== modelCfg.fallbacks.length) {
      modelCfg.fallbacks = filtered.length > 0 ? filtered : undefined;
      modified = true;
    }
  }

  return modified;
}

/**
 * 清除指向已删除 custom/ollama 运行时 provider 的 agent 模型引用
 * 内置 provider 不清理（可能仍通过 auth/env 解析）
 *
 * info 当传入 authProfileProviders 时，直接基于 config + 该集合同步计算活跃 provider，
 * 避免在 mutator 内重复触发 readOpenClawJson（agent-config.ts 的调用点即在
 * mutateOpenClawConfig 的 mutator 内运行）。不传则回退到 getActiveOpenClawProviders，
 * 走完整的 config + auth-profiles 串行读取。
 *
 * @param config - OpenClaw 配置对象
 * @param authProfileProviders - 预先收集的 auth-profile provider 集合（可选）
 * @returns 是否发生了修改（调用方据此决定是否写回）
 */
export async function pruneStaleRuntimeAgentModelRefs(
  config: Record<string, unknown>,
  authProfileProviders?: Iterable<string>,
): Promise<boolean> {
  const activeProviders = authProfileProviders
    ? collectActiveProviderIdsFromConfig(config, authProfileProviders)
    : await getActiveOpenClawProviders();
  const agents = config.agents;
  if (!isPlainRecord(agents)) return false;

  let modified = false;

  const agentDefaults = agents.defaults;
  if (isPlainRecord(agentDefaults) && isPlainRecord(agentDefaults.model)) {
    if (pruneStaleRuntimeModelConfig(agentDefaults.model, activeProviders)) {
      deleteModelConfigIfEmpty(agentDefaults);
      modified = true;
    }
  }

  if (Array.isArray(agents.list)) {
    for (const entry of agents.list) {
      if (!isPlainRecord(entry) || !isPlainRecord(entry.model)) continue;
      if (pruneStaleRuntimeModelConfig(entry.model, activeProviders)) {
        deleteModelConfigIfEmpty(entry);
        modified = true;
      }
    }
  }

  return modified;
}

/** 同步 Control UI 允许来源，兼容本地页面和打包后的 file 协议 */
function applyControlUiAllowedOrigins(
  controlUi: Record<string, unknown>,
  gatewayPort: number,
): void {
  const allowedOrigins = Array.isArray(controlUi.allowedOrigins)
    ? (controlUi.allowedOrigins as unknown[]).filter(
        (value): value is string => typeof value === 'string',
      )
    : [];
  const nextAllowedOrigins = [...allowedOrigins];

  for (const origin of [
    'file://',
    'null',
    `http://127.0.0.1:${gatewayPort}`,
    `http://localhost:${gatewayPort}`,
  ]) {
    if (!nextAllowedOrigins.includes(origin)) nextAllowedOrigins.push(origin);
  }

  controlUi.allowedOrigins = nextAllowedOrigins;
}

/** 同步 web_fetch SSRF 默认策略，兼容 fake-IP 代理 DNS 场景 */
function ensureWebFetchSsrfPolicyInConfig(
  config: Record<string, unknown>,
): boolean {
  const tools = isPlainRecord(config.tools) ? { ...config.tools } : {};
  const web = isPlainRecord(tools.web) ? { ...tools.web } : {};
  const fetch = isPlainRecord(web.fetch) ? { ...web.fetch } : {};
  const ssrfPolicy = isPlainRecord(fetch.ssrfPolicy)
    ? { ...fetch.ssrfPolicy }
    : {};
  let changed = false;

  if (ssrfPolicy.allowRfc2544BenchmarkRange === undefined) {
    ssrfPolicy.allowRfc2544BenchmarkRange = true;
    changed = true;
  }

  if (ssrfPolicy.allowIpv6UniqueLocalRange === undefined) {
    ssrfPolicy.allowIpv6UniqueLocalRange = true;
    changed = true;
  }

  if (!changed) return false;

  fetch.ssrfPolicy = ssrfPolicy;
  web.fetch = fetch;
  tools.web = web;
  config.tools = tools;
  return true;
}

/** 删除旧的 tools.web.search.kimi 配置 */
function removeLegacyMoonshotKimiSearchConfig(
  config: Record<string, unknown>,
): boolean {
  const tools = isPlainRecord(config.tools) ? config.tools : null;
  const web = tools && isPlainRecord(tools.web) ? tools.web : null;
  const search = web && isPlainRecord(web.search) ? web.search : null;
  if (!search || !('kimi' in search)) return false;

  delete search.kimi;
  if (Object.keys(search).length === 0) {
    delete web!.search;
  }
  if (Object.keys(web!).length === 0) {
    delete tools!.web;
  }
  if (Object.keys(tools!).length === 0) {
    delete config.tools;
  }
  return true;
}

/** 在 plugins.entries 中 upsert moonshot webSearch 配置 */
function upsertMoonshotWebSearchConfig(
  config: Record<string, unknown>,
  providerKey: string,
  baseUrl: string,
  legacyKimi?: Record<string, unknown>,
): void {
  const plugins = isPlainRecord(config.plugins)
    ? config.plugins
    : Array.isArray(config.plugins)
      ? { load: [...config.plugins] }
      : {};
  const entries = isPlainRecord(plugins.entries) ? plugins.entries : {};
  const moonshot = isPlainRecord(entries[providerKey])
    ? (entries[providerKey] as Record<string, unknown>)
    : {};
  const moonshotConfig = isPlainRecord(moonshot.config)
    ? (moonshot.config as Record<string, unknown>)
    : {};
  const currentWebSearch = isPlainRecord(moonshotConfig.webSearch)
    ? (moonshotConfig.webSearch as Record<string, unknown>)
    : {};

  const nextWebSearch = { ...(legacyKimi || {}), ...currentWebSearch };
  delete nextWebSearch.apiKey;
  nextWebSearch.baseUrl = baseUrl;

  moonshotConfig.webSearch = nextWebSearch;
  moonshot.config = moonshotConfig;
  entries[providerKey] = moonshot;
  plugins.entries = entries;
  config.plugins = plugins;
}

/** 确保 moonshot kimi webSearch 的 CN baseUrl 配置正确，支持 MOONSHOT_GLOBAL */
function ensureMoonshotKimiWebSearchCnBaseUrl(
  config: Record<string, unknown>,
  provider: string,
): void {
  if (provider === OPENCLAW_PROVIDER_KEY_MOONSHOT) {
    const tools = isPlainRecord(config.tools) ? config.tools : null;
    const web = tools && isPlainRecord(tools.web) ? tools.web : null;
    const search = web && isPlainRecord(web.search) ? web.search : null;
    const legacyKimi =
      search && isPlainRecord(search.kimi) ? search.kimi : undefined;

    upsertMoonshotWebSearchConfig(
      config,
      OPENCLAW_PROVIDER_KEY_MOONSHOT,
      'https://api.moonshot.cn/v1',
      legacyKimi,
    );
    removeLegacyMoonshotKimiSearchConfig(config);
  } else if (provider === OPENCLAW_PROVIDER_KEY_MOONSHOT_GLOBAL) {
    upsertMoonshotWebSearchConfig(
      config,
      OPENCLAW_PROVIDER_KEY_MOONSHOT_GLOBAL,
      'https://api.moonshot.ai/v1',
    );
  }
}

/**
 * Register or update a provider's configuration in openclaw.json
 * without changing the current default model.
 */
export async function syncProviderConfigToOpenClaw(
  provider: string,
  modelId: string | undefined,
  override: RuntimeProviderConfigOverride,
): Promise<void> {
  await mutateOpenClawConfig((config) => {
    ensureMoonshotKimiWebSearchCnBaseUrl(config, provider);

    if (override.baseUrl && override.api) {
      upsertOpenClawProviderEntry(config, provider, {
        baseUrl: override.baseUrl,
        api: override.api,
        apiKeyEnv: override.apiKeyEnv,
        headers: override.headers,
        modelIds: [
          ...(modelId ? [modelId] : []),
          ...(override.fallbackModelIds ?? []),
        ],
        // info replace：models[] 仅保留当前主/备用模型，用户删除备用模型后旧 id 即被清理
        mergeExistingModels: false,
        inferRuntimeModelInputs: true,
      });
    }

    if (isOpenClawOAuthPluginProviderKey(provider)) {
      ensureOAuthPluginEnabled(config, provider);
    }

    normalizeAgentsDefaultsCompactionMode(config);
  });
}

/**
 * Update OpenClaw model + provider config using runtime config values.
 */
export async function setOpenClawDefaultModelWithOverride(
  provider: string,
  modelOverride: string | undefined,
  override: RuntimeProviderConfigOverride,
  fallbackModels: string[] = [],
): Promise<void> {
  // info 所有外部副作用（日志）外提到 mutator 之外，保持 mutator 纯函数语义（CAS 可重放）
  const model = normalizeModelRef(provider, modelOverride);
  if (!model) {
    console.warn(`No default model mapping for provider "${provider}"`);
    return;
  }
  const modelId = extractModelId(provider, model);
  const fallbackModelIds = extractFallbackModelIds(provider, fallbackModels);

  await mutateOpenClawConfig((config) => {
    ensureMoonshotKimiWebSearchCnBaseUrl(config, provider);

    const agents = (config.agents || {}) as Record<string, unknown>;
    const defaults = (agents.defaults || {}) as Record<string, unknown>;
    defaults.model = {
      primary: model,
      fallbacks: fallbackModels,
    };
    agents.defaults = defaults;
    config.agents = agents;

    if (override.baseUrl && override.api) {
      upsertOpenClawProviderEntry(config, provider, {
        baseUrl: override.baseUrl,
        api: override.api,
        apiKeyEnv: override.apiKeyEnv,
        headers: override.headers,
        authHeader: override.authHeader,
        modelIds: [modelId, ...fallbackModelIds],
        // info replace：models[] 仅保留当前主/备用模型，用户删除备用模型后旧 id 即被清理
        mergeExistingModels: false,
        inferRuntimeModelInputs: true,
      });
    }

    const gateway = (config.gateway || {}) as Record<string, unknown>;
    if (!gateway.mode) gateway.mode = 'local';
    config.gateway = gateway;

    if (isOpenClawOAuthPluginProviderKey(provider)) {
      ensureOAuthPluginEnabled(config, provider);
    }

    normalizeAgentsDefaultsCompactionMode(config);
  });
  console.log(
    `Set OpenClaw default model to "${model}" for provider "${provider}" (runtime override)`,
  );
}

/**
 * 从单个 OpenClaw config 对象中收集活跃 provider id 集合。
 * 同步纯函数：仅读取传入的 config + authProfileProviders，不触碰文件系统，
 * 因此可安全用于 mutateOpenClawConfig 的 mutator 内（避免外部副作用）。
 *
 * @param config - OpenClaw 配置对象
 * @param authProfileProviders - 预先从 auth-profiles 收集的 provider 集合（可选），
 *   传入时直接合并；不传则仅基于 config 收集
 */
function collectActiveProviderIdsFromConfig(
  config: Record<string, unknown>,
  authProfileProviders: Iterable<string> = [],
): Set<string> {
  const activeProviders = new Set(authProfileProviders);

  // 1. models.providers
  const providers = (config.models as Record<string, unknown> | undefined)
    ?.providers;
  if (providers && typeof providers === 'object') {
    for (const key of Object.keys(providers as Record<string, unknown>)) {
      activeProviders.add(key);
    }
  }

  // 2. plugins.entries for OAuth providers
  const plugins = (config.plugins as Record<string, unknown> | undefined)
    ?.entries;
  if (plugins && typeof plugins === 'object') {
    for (const [pluginId, meta] of Object.entries(
      plugins as Record<string, unknown>,
    )) {
      if (
        pluginId.endsWith('-auth') &&
        (meta as Record<string, unknown>).enabled
      ) {
        activeProviders.add(pluginId.replace(/-auth$/, ''));
      }
    }
  }

  // 3. agents.defaults.model.primary — the default model reference encodes
  //    the provider prefix (e.g. "modelstudio/qwen3.5-plus" → "modelstudio").
  //    This covers providers that are active via OAuth or env-key but don't
  //    have an explicit models.providers entry.
  const agents = config.agents as Record<string, unknown> | undefined;
  const defaults = agents?.defaults as Record<string, unknown> | undefined;
  const modelConfig = defaults?.model as Record<string, unknown> | undefined;
  const primaryModel =
    typeof modelConfig?.primary === 'string' ? modelConfig.primary : undefined;
  if (primaryModel?.includes('/')) {
    activeProviders.add(primaryModel.split('/')[0]);
  }

  // 4. auth.profiles — OAuth/device-token based providers may exist only in
  //    config.auth without explicit models.providers entries yet.
  const auth = config.auth as Record<string, unknown> | undefined;
  addProvidersFromProfileEntries(
    auth?.profiles as Record<string, unknown> | undefined,
    activeProviders,
  );

  // info 移除已弃用的 provider（可能仍残留在配置/认证文件中）
  for (const deprecated of DEPRECATED_PROVIDER_IDS) {
    activeProviders.delete(deprecated);
  }

  return activeProviders;
}

/**
 * 从所有 agent 的 auth-profiles 中收集 provider 集合。
 * 单独导出以便在 batch/sanitize 等场景一次性读取后传入
 * collectActiveProviderIdsFromConfig，避免在 mutator 内重复 IO。
 */
export async function getActiveAuthProfileProviders(): Promise<Set<string>> {
  return getProvidersFromAuthProfileStores({ includeRawKeys: true });
}

/**
 * Get a set of all active provider IDs configured in openclaw.json.
 * Reads the file ONCE and extracts both models.providers and plugins.entries.
 */
// info 已弃用的 provider ID，不应出现在活跃列表中
const DEPRECATED_PROVIDER_IDS = new Set(['qwen-portal']);

export async function getActiveOpenClawProviders(): Promise<Set<string>> {
  try {
    // info config 与 auth-profiles 并行读取后合并，避免串行 IO
    const [config, authProfileProviders] = await Promise.all([
      readOpenClawJson(),
      getActiveAuthProfileProviders(),
    ]);
    return collectActiveProviderIdsFromConfig(config, authProfileProviders);
  } catch (err) {
    console.warn('Failed to read openclaw.json for active providers:', err);
    return new Set();
  }
}

/**
 * Read models.providers entries and agents.defaults.model from openclaw.json.
 * Used by YuanX to seed the provider store when it's empty but providers are
 * configured externally (e.g. via CLI or by editing openclaw.json directly).
 */
export async function getOpenClawProvidersConfig(): Promise<{
  providers: Record<string, Record<string, unknown>>;
  defaultModel: string | undefined;
}> {
  try {
    const config = await readOpenClawJson();

    const models = config.models as Record<string, unknown> | undefined;
    const providers =
      models?.providers && typeof models.providers === 'object'
        ? (models.providers as Record<string, Record<string, unknown>>)
        : {};

    const agents = config.agents as Record<string, unknown> | undefined;
    const defaults =
      agents?.defaults && typeof agents.defaults === 'object'
        ? (agents.defaults as Record<string, unknown>)
        : undefined;
    const modelConfig =
      defaults?.model && typeof defaults.model === 'object'
        ? (defaults.model as Record<string, unknown>)
        : undefined;
    const defaultModel =
      typeof modelConfig?.primary === 'string'
        ? modelConfig.primary
        : undefined;

    // info 合并 auth profile 中发现的 provider
    const authProviders = new Set<string>();
    const auth = config.auth as Record<string, unknown> | undefined;
    addProvidersFromProfileEntries(
      auth?.profiles as Record<string, unknown> | undefined,
      authProviders,
    );

    const authProfileProviders = await getProvidersFromAuthProfileStores();
    for (const provider of authProfileProviders) {
      authProviders.add(provider);
    }

    for (const provider of authProviders) {
      if (!providers[provider]) {
        providers[provider] = {};
      }
    }

    return { providers, defaultModel };
  } catch {
    return { providers: {}, defaultModel: undefined };
  }
}

/** OpenAI 官方 API 基础地址 */
const OFFICIAL_OPENAI_API_BASE_URL = 'https://api.openai.com/v1';

/** Codex OAuth 后端 API 基础地址 */
export const OPENAI_CODEX_OAUTH_BASE_URL =
  'https://chatgpt.com/backend-api/codex';

/** Codex OAuth 运行时 Provider 配置 */
export const OPENAI_CODEX_OAUTH_PROVIDER_CONFIG = {
  baseUrl: OPENAI_CODEX_OAUTH_BASE_URL,
  api: 'openai-chatgpt-responses' as const,
};

/** 判断是否为 OpenAI 官方平台地址 */
function isOpenAiPlatformBaseUrl(baseUrl: unknown): boolean {
  if (typeof baseUrl !== 'string') return false;
  return /^https?:\/\/api\.openai\.com(?:\/v1)?\/?$/i.test(baseUrl.trim());
}

/** 根据 api 协议解析 Codex OAuth 基础地址 */
function _resolveOpenAiCodexOAuthBaseUrl(baseUrl: string, api: string): string {
  if (api !== 'openai-chatgpt-responses') {
    return baseUrl;
  }
  if (isOpenAiPlatformBaseUrl(baseUrl)) {
    return OPENAI_CODEX_OAUTH_BASE_URL;
  }
  return baseUrl;
}

/** 修复 openai-chatgpt-responses provider 条目中指向 api.openai.com 的 baseUrl */
function repairOpenAiCodexOAuthProviderEntriesInConfig(
  config: Record<string, unknown>,
): string[] {
  const repaired: string[] = [];
  const models = (config.models || {}) as Record<string, unknown>;
  const providers = (models.providers || {}) as Record<string, unknown>;

  for (const [key, entry] of Object.entries(providers)) {
    if (!isPlainRecord(entry)) continue;
    const entryObj = entry as Record<string, unknown>;
    const normalizedApi =
      typeof entryObj.api === 'string'
        ? entryObj.api.toLowerCase().replace(/[_-]/g, '-')
        : undefined;
    if (normalizedApi !== 'openai-chatgpt-responses') continue;
    if (!isOpenAiPlatformBaseUrl(entryObj.baseUrl)) continue;
    entryObj.baseUrl = OPENAI_CODEX_OAUTH_BASE_URL;
    repaired.push(key);
  }

  return repaired;
}

/** 将 modelRef 中的 openai-codex/ 前缀替换为 openai/ */
function rewriteOpenAiCodexModelRef(modelRef: unknown): string | undefined {
  if (typeof modelRef !== 'string') return undefined;
  return modelRef.replace(/^openai-codex\//, 'openai/');
}

/** 将遗留的 openai-codex OAuth 运行时配置迁移到规范的 openai */
function migrateOpenAiCodexOAuthRuntimeToOpenAiInConfig(
  config: Record<string, unknown>,
): string[] {
  const migrated: string[] = [];
  const models = (config.models || {}) as Record<string, unknown>;
  const providers = (models.providers || {}) as Record<string, unknown>;
  const codexEntry = providers['openai-codex'];

  if (isPlainRecord(codexEntry)) {
    const codexApi =
      typeof codexEntry.api === 'string'
        ? codexEntry.api.toLowerCase().replace(/[_-]/g, '-')
        : undefined;
    if (codexApi === 'openai-chatgpt-responses') {
      const existingOpenAi = isPlainRecord(providers.openai)
        ? (providers.openai as Record<string, unknown>)
        : {};
      providers.openai = {
        ...existingOpenAi,
        ...codexEntry,
        baseUrl: OPENAI_CODEX_OAUTH_BASE_URL,
        api: 'openai-chatgpt-responses',
        agentRuntime: isPlainRecord(existingOpenAi.agentRuntime)
          ? existingOpenAi.agentRuntime
          : { id: 'pi' },
      };
      delete providers['openai-codex'];
      migrated.push('openai-codex->openai');
    }
  }

  const agents = (config.agents || {}) as Record<string, unknown>;
  const defaults = (agents.defaults || {}) as Record<string, unknown>;
  const modelDefaults = (defaults.model || {}) as Record<string, unknown>;
  const primary = rewriteOpenAiCodexModelRef(modelDefaults.primary);
  if (primary && primary !== modelDefaults.primary) {
    modelDefaults.primary = primary;
    migrated.push('default-model-ref');
  }
  if (Array.isArray(modelDefaults.fallbacks)) {
    const fallbacks = modelDefaults.fallbacks as unknown[];
    const nextFallbacks = fallbacks.map(
      (fallback) => rewriteOpenAiCodexModelRef(fallback) ?? fallback,
    );
    if (
      nextFallbacks.some((fallback, index) => fallback !== fallbacks[index])
    ) {
      modelDefaults.fallbacks = nextFallbacks;
      migrated.push('default-model-fallbacks');
    }
  }
  if (migrated.length > 0) {
    defaults.model = modelDefaults;
    agents.defaults = defaults;
    config.agents = agents;
    models.providers = providers;
    config.models = models;
  }

  return migrated;
}

/** 标准化 OpenAI 兼容图片 relay baseUrl */
function normalizeOpenAiRelayBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('OpenAI-compatible relay base URL is required');
  }
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

/** 读取指定 models.providers 条目 */
function readModelsProvider(
  config: Record<string, unknown>,
  providerKey: string,
): Record<string, unknown> | null {
  const models = isPlainRecord(config.models) ? config.models : null;
  const providers =
    models && isPlainRecord(models.providers) ? models.providers : null;
  const provider = providers ? providers[providerKey] : null;
  return isPlainRecord(provider) ? provider : null;
}

/** 在 plugins.entries 中启用指定插件 */
function ensurePluginRegistrationEnabled(
  config: Record<string, unknown>,
  pluginId: string,
): void {
  const plugins = isPlainRecord(config.plugins)
    ? config.plugins
    : Array.isArray(config.plugins)
      ? { load: [...config.plugins] }
      : {};
  const entries = isPlainRecord(plugins.entries) ? plugins.entries : {};
  const entry = isPlainRecord(entries[pluginId]) ? entries[pluginId] : {};
  const allow = Array.isArray(plugins.allow)
    ? (plugins.allow as unknown[]).filter(
        (value): value is string => typeof value === 'string',
      )
    : [];

  entry.enabled = true;
  entries[pluginId] = entry;
  plugins.entries = entries;
  if (!allow.includes(pluginId)) {
    plugins.allow = [...allow, pluginId];
  } else {
    plugins.allow = allow;
  }
  config.plugins = plugins;
}

/** 同步 OpenAI 兼容图片 relay provider 配置 */
export async function syncOpenAiCompatibleImageRelay(params: {
  enabled: boolean;
  baseUrl?: string | null;
  apiKey?: string;
  imageModelIds?: string[];
}): Promise<void> {
  // info 计算 baseUrl / modelIds 在 mutator 外完成（纯输入），便于 mutator 内只做 config 修改
  const enabledBaseUrl = params.enabled
    ? normalizeOpenAiRelayBaseUrl(params.baseUrl ?? '')
    : '';
  const enabledModelIds = [
    ...new Set(
      (params.imageModelIds ?? []).map((id) => id.trim()).filter(Boolean),
    ),
  ];
  if (params.enabled && enabledModelIds.length === 0) {
    enabledModelIds.push(CLAWX_OPENAI_IMAGE_DEFAULT_MODEL);
  }

  await mutateOpenClawConfig((config) => {
    if (!params.enabled) {
      const models = (config.models || {}) as Record<string, unknown>;
      const providers = (models.providers || {}) as Record<string, unknown>;
      if (providers[CLAWX_OPENAI_IMAGE_PROVIDER_KEY]) {
        delete providers[CLAWX_OPENAI_IMAGE_PROVIDER_KEY];
        models.providers = providers;
        config.models = models;
      }

      const agents = isPlainRecord(config.agents) ? config.agents : null;
      const defaults =
        agents && isPlainRecord(agents.defaults) ? agents.defaults : null;
      const imageGenerationModel =
        defaults && isPlainRecord(defaults.imageGenerationModel)
          ? defaults.imageGenerationModel
          : null;
      const primary =
        typeof imageGenerationModel?.primary === 'string'
          ? imageGenerationModel.primary.trim().toLowerCase()
          : '';
      // info v0.5.3：当 primary 指向 relay provider 时，保留 fallbacks 中非 relay 的条目，
      // 仅移除 primary 并降级到第一个剩余 fallback，避免误删用户配置的其他图片生成后端
      if (
        defaults &&
        imageGenerationModel &&
        primary.startsWith(`${CLAWX_OPENAI_IMAGE_PROVIDER_KEY}/`)
      ) {
        const remainingFallbacks = Array.isArray(imageGenerationModel.fallbacks)
          ? (imageGenerationModel.fallbacks as unknown[]).filter(
              (fallback): fallback is string =>
                typeof fallback === 'string' &&
                !fallback
                  .trim()
                  .toLowerCase()
                  .startsWith(`${CLAWX_OPENAI_IMAGE_PROVIDER_KEY}/`),
            )
          : [];
        if (remainingFallbacks.length > 0) {
          imageGenerationModel.primary = remainingFallbacks.shift() as string;
        } else {
          delete imageGenerationModel.primary;
        }
        if (Array.isArray(imageGenerationModel.fallbacks)) {
          imageGenerationModel.fallbacks = remainingFallbacks;
        }
      }

      removePluginRegistrations(config, [CLAWX_OPENAI_IMAGE_PROVIDER_KEY]);
      normalizeAgentsDefaultsCompactionMode(config);
      return;
    }

    // info 启用分支：保留 relay provider 上已有的 model 级 override（contextWindow 等），
    // 在 upsert 后用 existingModelsById 合并回去，避免覆盖用户自定义字段
    const existingModels = readModelsProvider(
      config,
      CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
    )?.models;
    const existingModelsById = new Map(
      (Array.isArray(existingModels) ? existingModels : [])
        .filter(
          (model): model is Record<string, unknown> =>
            isPlainRecord(model) && typeof model.id === 'string',
        )
        .map((model) => [model.id as string, model]),
    );
    upsertOpenClawProviderEntry(config, CLAWX_OPENAI_IMAGE_PROVIDER_KEY, {
      baseUrl: enabledBaseUrl,
      api: 'openai-completions',
      modelIds: enabledModelIds,
      mergeExistingModels: false,
      request: { allowPrivateNetwork: true },
    });
    const relayProvider = readModelsProvider(
      config,
      CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
    );
    if (relayProvider && Array.isArray(relayProvider.models)) {
      relayProvider.models = relayProvider.models.map((model) => {
        if (!isPlainRecord(model) || typeof model.id !== 'string') return model;
        const existing = existingModelsById.get(model.id);
        return existing ? { ...model, ...existing, id: model.id } : model;
      });
    }
    ensurePluginRegistrationEnabled(config, CLAWX_OPENAI_IMAGE_PROVIDER_KEY);
    normalizeAgentsDefaultsCompactionMode(config);
  });

  // info yuan 定制：关闭图片生成只停用 runtime provider，不清理已保存的 API Key。
  // （disable 时不调用 removeProviderKeyFromOpenClaw，
  //  yuan 选择保留 API Key 以便用户下次重新启用时无需重新输入）
  if (params.apiKey?.trim()) {
    await saveProviderKeyToOpenClaw(
      CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
      params.apiKey.trim(),
    );
  }
}

/** 读取 OpenAI 兼容图片 relay 状态 */
export function readOpenAiCompatibleImageRelayState(
  config: Record<string, unknown>,
): { enabled: boolean; baseUrl: string; providerKey?: string } {
  const clawxRelay = readModelsProvider(
    config,
    CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
  );
  const relayBaseUrl =
    typeof clawxRelay?.baseUrl === 'string' ? clawxRelay.baseUrl.trim() : '';
  if (relayBaseUrl) {
    return {
      enabled: true,
      baseUrl: relayBaseUrl,
      providerKey: CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
    };
  }

  const openai = readModelsProvider(config, 'openai');
  const baseUrl =
    typeof openai?.baseUrl === 'string' ? openai.baseUrl.trim() : '';
  if (!baseUrl || baseUrl === OFFICIAL_OPENAI_API_BASE_URL) {
    return { enabled: false, baseUrl: '', providerKey: undefined };
  }
  return { enabled: true, baseUrl, providerKey: 'openai' };
}

/**
 * Ensure session idle-reset is configured in ~/.openclaw/openclaw.json.
 *
 * By default OpenClaw resets the "main" session daily at 04:00 local time,
 * which means conversations disappear after roughly one day.  YuanX sets
 * `session.idleMinutes` to 10 080 (7 days) so that conversations are
 * preserved for a week unless the user has explicitly configured their own
 * value.  When `idleMinutes` is set without `session.reset` /
 * `session.resetByType`, OpenClaw stays in idle-only mode (no daily reset).
 */
async function _syncSessionIdleMinutesToOpenClaw(): Promise<void> {
  const DEFAULT_IDLE_MINUTES = 10_080; // 7 days

  await mutateOpenClawConfig((config) => {
    const session = (
      config.session && typeof config.session === 'object'
        ? { ...(config.session as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;

    // Only set idleMinutes if the user has not configured it yet.
    if (session.idleMinutes !== undefined) return;

    // If the user has explicit reset / resetByType / resetByChannel config,
    // they are actively managing session lifecycle — don't interfere.
    if (
      session.reset !== undefined ||
      session.resetByType !== undefined ||
      session.resetByChannel !== undefined
    )
      return;

    session.idleMinutes = DEFAULT_IDLE_MINUTES;
    config.session = session;

    normalizeAgentsDefaultsCompactionMode(config);
  });
  console.log(
    `Synced session.idleMinutes=${DEFAULT_IDLE_MINUTES} (7d) to openclaw.json`,
  );
}

/**
 * 批量同步 gateway token、browser config 和 session idle minutes
 *
 * info v0.5.3：在单次 mutateOpenClawConfig 事务中完成，替代多个独立的 config 写入。
 * 所有 getSetting / getProviderApiKeyFromOpenClaw / setSetting / console.log 都外提到
 * mutator 之外，保持 mutator 纯函数语义（CAS 可重放）。
 */
export async function batchSyncConfigFields(token: string): Promise<void> {
  const DEFAULT_IDLE_MINUTES = 10_080; // 7 days

  // info 预读取外部状态（mutator 内禁止 IO / 读取可能随重放变化的外部状态）
  const gatewayPort =
    (await getSetting('gatewayPort')) || PORTS.OPENCLAW_GATEWAY;
  const memorySearchMigrationVersion =
    Number(await getSetting('memorySearchFtsMigrationVersion')) || 0;
  const shouldMigrateLegacyMemorySearch =
    memorySearchMigrationVersion < MEMORY_SEARCH_FTS_MIGRATION_VERSION;
  const hasOpenAiEmbeddingKey = Boolean(
    await getProviderApiKeyFromOpenClaw('openai'),
  );

  // info mutator 内部产生、外部输出的日志缓冲（闭包变量）
  let pinnedProviderRuntimes: string[] = [];
  let compactionLog: string | undefined;
  let memorySearchDefaultResult: 'migrated' | 'seeded' | 'unchanged' =
    'unchanged';
  let backfilledContextWindows: string[] = [];

  const changed = await mutateOpenClawConfig((config) => {
    // info 重置闭包变量，CAS 重放时保证幂等
    pinnedProviderRuntimes = [];
    compactionLog = undefined;
    memorySearchDefaultResult = 'unchanged';
    backfilledContextWindows = [];
    let modified = true;

    // ── Gateway token + controlUi ──
    const gateway = (
      config.gateway && typeof config.gateway === 'object'
        ? { ...(config.gateway as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;

    const auth = (
      gateway.auth && typeof gateway.auth === 'object'
        ? { ...(gateway.auth as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    auth.mode = 'token';
    auth.token = token;
    gateway.auth = auth;

    const controlUi = (
      gateway.controlUi && typeof gateway.controlUi === 'object'
        ? { ...(gateway.controlUi as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    applyControlUiAllowedOrigins(controlUi, gatewayPort);
    gateway.controlUi = controlUi;
    if (!gateway.mode) gateway.mode = 'local';
    config.gateway = gateway;

    // ── Browser config ──
    const browser = (
      config.browser && typeof config.browser === 'object'
        ? { ...(config.browser as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    if (browser.enabled === undefined) {
      browser.enabled = true;
      config.browser = browser;
      modified = true;
    }
    if (browser.defaultProfile === undefined) {
      browser.defaultProfile = 'openclaw';
      config.browser = browser;
      modified = true;
    }
    // info 默认 ssrfPolicy 允许私有网络访问（企业/内网使用场景）
    if (browser.ssrfPolicy == null) {
      browser.ssrfPolicy = { dangerouslyAllowPrivateNetwork: true };
      config.browser = browser;
      modified = true;
    } else if (
      typeof browser.ssrfPolicy === 'object' &&
      (browser.ssrfPolicy as Record<string, unknown>)
        .dangerouslyAllowPrivateNetwork === undefined
    ) {
      (
        browser.ssrfPolicy as Record<string, unknown>
      ).dangerouslyAllowPrivateNetwork = true;
      config.browser = browser;
      modified = true;
    }

    if (ensureWebFetchSsrfPolicyInConfig(config)) {
      modified = true;
    }

    pinnedProviderRuntimes =
      applyOpenClawProviderAgentRuntimePinsToConfig(config);
    if (pinnedProviderRuntimes.length > 0) {
      modified = true;
    }

    // ── Session idle minutes ──
    const session = (
      config.session && typeof config.session === 'object'
        ? { ...(config.session as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    const hasExplicitSessionConfig =
      session.idleMinutes !== undefined ||
      session.reset !== undefined ||
      session.resetByType !== undefined ||
      session.resetByChannel !== undefined;
    if (!hasExplicitSessionConfig) {
      session.idleMinutes = DEFAULT_IDLE_MINUTES;
      config.session = session;
      modified = true;
    }

    // ── Compaction safeguard default + safety fields ──
    if (ensureCompactionSafeguardDefault(config)) {
      modified = true;
      compactionLog = `[batch-sync] Seeded agents.defaults.compaction.mode=safeguard qualityGuard.enabled=false keepRecentTokens=${YUNA_COMPACTION_KEEP_RECENT_TOKENS} recentTurnsPreserve=${YUNA_COMPACTION_RECENT_TURNS_PRESERVE} identifierPolicy=custom reserveTokensFloor=${DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR} midTurnPrecheck.enabled=true`;
    } else if (syncCompactionSafetyDefaults(config)) {
      modified = true;
      compactionLog = '[batch-sync] Synchronized Yuna-managed agents.defaults.compaction settings';
    } else if (backfillCompactionReserveTokensFloor(config)) {
      modified = true;
      compactionLog = `[batch-sync] Backfilled agents.defaults.compaction.reserveTokensFloor=${DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR}`;
    }

    // ── Model-aware compaction reserve ──
    // info 按显式 contextWindow 的 25% 动态计算预留；无显式元数据时保持保守 50k，
    // 大窗口模型不再因固定 50k 预留过小而让 compaction 触发过晚
    if (applyModelAwareCompactionReserveTokensFloor(config, getDefaultModelRef(config))) {
      modified = true;
      if (!compactionLog) {
        const agents = config.agents as Record<string, unknown> | undefined;
        const defaults = agents?.defaults as Record<string, unknown> | undefined;
        const compaction = defaults?.compaction as Record<string, unknown> | undefined;
        const floor = compaction?.reserveTokensFloor;
        compactionLog = `[batch-sync] Applied model-aware compaction reserveTokensFloor=${String(floor)}`;
      }
    }

    // ── Memory search default ──
    // OpenClaw 2026.7.1 supports provider=none as an explicit FTS-only mode.
    // Migrate YuanX's exact legacy disabled default once, and otherwise seed
    // FTS only when the user has no memorySearch config or OpenAI embedding key.
    memorySearchDefaultResult =
      shouldMigrateLegacyMemorySearch && hasUserMemorySearchConfig(config)
        ? ensureMemorySearchFtsDefault(config, true)
        : 'unchanged';

    if (
      memorySearchDefaultResult === 'unchanged' &&
      !hasUserMemorySearchConfig(config) &&
      !hasOpenAiEmbeddingKey
    ) {
      memorySearchDefaultResult = ensureMemorySearchFtsDefault(config);
    }

    if (memorySearchDefaultResult !== 'unchanged') {
      modified = true;
    }

    // ── Custom provider contextWindow backfill (v0.5.3) ──
    // info 为 models.providers.custom-* 中缺 contextWindow/contextTokens 的模型行
    // 回填推断值，使 OpenClaw 嵌入式 runner 可为 custom provider 做 compaction 预算
    backfilledContextWindows =
      backfillCustomProviderModelContextWindows(config);
    if (backfilledContextWindows.length > 0) {
      modified = true;
    }

    if (modified) {
      normalizeAgentsDefaultsCompactionMode(config);
    }
  });

  // info 日志输出（mutator 之外）
  if (pinnedProviderRuntimes.length > 0) {
    console.log(
      `[batch-sync] Pinned embedded agent runtime for providers: ${pinnedProviderRuntimes.join(', ')}`,
    );
  }
  if (compactionLog) {
    console.log(compactionLog);
  }
  if (memorySearchDefaultResult !== 'unchanged') {
    console.log(
      `[batch-sync] ${memorySearchDefaultResult === 'migrated' ? 'Migrated' : 'Seeded'} ` +
        'agents.defaults.memorySearch to FTS-only mode',
    );
  }
  if (backfilledContextWindows.length > 0) {
    console.log(
      `[batch-sync] Backfilled contextWindow for custom provider models: ${backfilledContextWindows.join(', ')}`,
    );
  }
  if (changed) {
    console.log(
      'Synced gateway token, browser config, and session idle to openclaw.json',
    );
  }
  if (shouldMigrateLegacyMemorySearch) {
    await setSetting(
      'memorySearchFtsMigrationVersion',
      MEMORY_SEARCH_FTS_MIGRATION_VERSION,
    );
  }
}

/**
 * Update a provider entry in every discovered agent's models.json.
 */
type AgentModelProviderEntry = {
  baseUrl?: string;
  api?: string;
  models?: Array<{ id: string; name: string }>;
  apiKey?: string;
  /** When true, pi-ai sends Authorization: Bearer instead of x-api-key */
  authHeader?: boolean;
};

async function updateModelsJsonProviderEntriesForAgents(
  agentIds: string[],
  providerType: string,
  entry: AgentModelProviderEntry,
): Promise<void> {
  for (const agentId of agentIds) {
    const modelsPath = join(
      homedir(),
      '.openclaw',
      'agents',
      agentId,
      'agent',
      'models.json',
    );
    let data: Record<string, unknown> = {};
    try {
      data = (await readJsonFile<Record<string, unknown>>(modelsPath)) ?? {};
    } catch {
      // corrupt / missing – start with an empty object
    }

    const providers = (
      data.providers && typeof data.providers === 'object' ? data.providers : {}
    ) as Record<string, Record<string, unknown>>;

    const existing: Record<string, unknown> =
      providers[providerType] && typeof providers[providerType] === 'object'
        ? { ...providers[providerType] }
        : {};

    const existingModels = Array.isArray(existing.models)
      ? (existing.models as Array<Record<string, unknown>>)
      : [];

    const mergedModels = (entry.models ?? []).map((m) => {
      const prev = existingModels.find((e) => e.id === m.id);
      const base = prev ? { ...prev, id: m.id, name: m.name } : { ...m };
      // info v0.5.3 同步：custom-provider 模型行需要显式 contextWindow，
      // 否则嵌入式 runner 无法为 custom provider 预算 compaction
      // （与 backfillCustomProviderModelContextWindows 配对）
      if (
        providerType.startsWith('custom-') &&
        typeof (base as Record<string, unknown>).contextWindow !== 'number' &&
        typeof (base as Record<string, unknown>).contextTokens !== 'number'
      ) {
        (base as Record<string, unknown>).contextWindow =
          inferCustomModelContextWindow(m.id, {
            providerKey: providerType,
            apiProtocol: entry.api,
          });
      }
      return {
        ...base,
        cost: normalizePiAiModelCost((base as { cost?: unknown }).cost),
      };
    });

    if (entry.baseUrl !== undefined) existing.baseUrl = entry.baseUrl;
    if (entry.api !== undefined) existing.api = entry.api;
    if (mergedModels.length > 0) existing.models = mergedModels;
    if (entry.apiKey !== undefined) existing.apiKey = entry.apiKey;
    if (entry.authHeader !== undefined) existing.authHeader = entry.authHeader;

    providers[providerType] = existing;
    data.providers = providers;

    try {
      await writeJsonFile(modelsPath, data);
      console.log(
        `Updated models.json for agent "${agentId}" provider "${providerType}"`,
      );
    } catch (err) {
      console.warn(`Failed to update models.json for agent "${agentId}":`, err);
    }
  }
}

export async function updateAgentModelProvider(
  providerType: string,
  entry: AgentModelProviderEntry,
): Promise<void> {
  const agentIds = await discoverAgentIds();
  await updateModelsJsonProviderEntriesForAgents(agentIds, providerType, entry);
}

export async function updateSingleAgentModelProvider(
  agentId: string,
  providerType: string,
  entry: AgentModelProviderEntry,
): Promise<void> {
  const normalizedAgentId = agentId.trim();
  if (!normalizedAgentId) {
    throw new Error('agentId is required');
  }
  await updateModelsJsonProviderEntriesForAgents(
    [normalizedAgentId],
    providerType,
    entry,
  );
}

/**
 * Sanitize ~/.openclaw/openclaw.json before Gateway start.
 *
 * Removes known-invalid keys that cause OpenClaw's strict Zod validation
 * to reject the entire config on startup.  Uses a conservative **blocklist**
 * approach: only strips keys that are KNOWN to be misplaced by older
 * OpenClaw/YuanX versions or external tools.
 *
 * Why blocklist instead of allowlist?
 *   • Allowlist (e.g. `VALID_SKILLS_KEYS`) would strip any NEW valid keys
 *     added by future OpenClaw releases — a forward-compatibility hazard.
 *   • Blocklist only removes keys we positively know are wrong, so new
 *     valid keys are never touched.
 *
 * This is a fast, file-based pre-check.  For comprehensive repair of
 * unknown or future config issues, the reactive auto-repair mechanism
 * (`runOpenClawDoctorRepair`) runs `openclaw doctor --fix` as a fallback.
 */

/** Skill Workshop 工具的 deny 列表条目名 */
const SKILL_WORKSHOP_TOOL_DENY_ENTRY = 'skill_workshop';

/**
 * web_search 工具的 deny 列表条目名
 * info yuan 使用托管 browser + web_fetch 做显式导航，
 * 但不向 agent 暴露通用 internet 搜索（v0.5.3 起 OpenClaw 6.x 默认开启 web_search，
 * 桌面端需要显式禁用以避免行为漂移）。
 */
const WEB_SEARCH_TOOL_DENY_ENTRY = 'web_search';

/** info 控制平面工具 deny 列表条目（桌面端不向 agent 暴露 gateway/nodes/goal 工具） */
const CONTROL_PLANE_TOOL_DENY_ENTRIES = [
  'gateway',
  'nodes',
  'create_goal',
  'get_goal',
  'update_goal',
] as const;
const SKILL_CREATOR_SKILL_KEY = 'skill-creator';

/** 规范化 tools.deny 为字符串数组 */
function normalizeToolDenyList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

/** 确保 deny 列表包含指定条目，返回更新后的列表和是否变更 */
function ensureToolDenyIncludes(
  deny: string[],
  entry: string,
): { deny: string[]; modified: boolean } {
  if (deny.includes(entry)) {
    return { deny, modified: false };
  }
  return { deny: [...deny, entry], modified: true };
}

/** info 确保 deny 列表包含全部指定条目，返回更新后的列表和是否变更 */
function ensureToolDenyIncludesAll(
  deny: string[],
  entries: readonly string[],
): { deny: string[]; modified: boolean } {
  let current = deny;
  let modified = false;
  for (const entry of entries) {
    const result = ensureToolDenyIncludes(current, entry);
    current = result.deny;
    modified ||= result.modified;
  }
  return { deny: current, modified };
}

export async function sanitizeOpenClawConfig(): Promise<void> {
  // info v0.5.3：通过 config-delivery 的 snapshot 判断是否存在 / 是否可解析，
  // 不再直接读文件。snapshot.exists=false 表示首次启动前 config 尚未生成，
  // 跳过 sanitize 以免覆盖 Gateway 首次写入的骨架。
  let sourceExists: boolean;
  try {
    sourceExists = (await readOpenClawConfigSnapshot()).exists;
  } catch {
    console.log(
      '[sanitize] openclaw.json could not be parsed, skipping sanitization to preserve data',
    );
    return;
  }
  if (!sourceExists) {
    console.log(
      '[sanitize] openclaw.json does not exist yet, skipping sanitization',
    );
    return;
  }

  // info 预取 authProfileProviders 供后续 collectActiveProviderIdsFromConfig 使用，
  // 避免在 mutateOpenClawConfig mutator 内重复读取 auth-profiles 造成 IO 开销
  const authProfileProviders = await getActiveAuthProfileProviders();

  await mutateOpenClawConfig(async (config) => {
    let modified = false;

    // ── agents.list.*.heartbeat cleanup ─────────────────────────────
    // OpenClaw Zod schema 不接受 heartbeat.timeoutSeconds 键，
    // 旧版本可能写入了该键，导致 Gateway 启动时 Config invalid 崩溃。
    // 清理 agents.list 中每个 agent 的 heartbeat 无效键。
    const agents = config.agents;
    if (agents && typeof agents === 'object' && !Array.isArray(agents)) {
      const agentsObj = agents as Record<string, unknown>;
      const agentsList = agentsObj.list;
      if (Array.isArray(agentsList)) {
        for (const agent of agentsList) {
          if (!agent || typeof agent !== 'object') continue;
          const agentObj = agent as Record<string, unknown>;
          const heartbeat = agentObj.heartbeat;
          if (!heartbeat || typeof heartbeat !== 'object') continue;
          const heartbeatObj = heartbeat as Record<string, unknown>;
          // info heartbeat 只接受 intervalSeconds 键，timeoutSeconds 是无效键
          if ('timeoutSeconds' in heartbeatObj) {
            console.log(
              '[sanitize] Removing unrecognized key "heartbeat.timeoutSeconds" from agents.list entry',
            );
            delete heartbeatObj.timeoutSeconds;
            modified = true;
          }
        }
      }
    }

    // ── skills section ──────────────────────────────────────────────
    // OpenClaw's Zod schema uses .strict() on the skills object, accepting
    // only: allowBundled, load, install, limits, entries.
    // The key "enabled" belongs inside skills.entries[key].enabled, NOT at
    // the skills root level.  Older versions may have placed it there.
    const skills = config.skills;
    if (skills && typeof skills === 'object' && !Array.isArray(skills)) {
      const skillsObj = skills as Record<string, unknown>;
      // Keys that are known to be invalid at the skills root level.
      const KNOWN_INVALID_SKILLS_ROOT_KEYS = ['enabled', 'disabled'];
      for (const key of KNOWN_INVALID_SKILLS_ROOT_KEYS) {
        if (key in skillsObj) {
          console.log(
            `[sanitize] Removing misplaced key "skills.${key}" from openclaw.json`,
          );
          delete skillsObj[key];
          modified = true;
        }
      }
    }

    // ── plugins section ──────────────────────────────────────────────
    // info OpenClaw 2026.7.1-2 将 discord/whatsapp/qqbot 从内置渠道迁移为外部插件，
    // 在插件清理前先基于 channels 配置自动恢复旧的 channels-only 配置
    let plugins = config.plugins;
    if (!plugins && isPlainRecord(config.channels)) {
      const channels = config.channels as Record<string, unknown>;
      const externalChannelIds = ['discord', 'whatsapp', 'qqbot'].filter((channelId) => {
        const section = channels[channelId];
        return isPlainRecord(section) && section.enabled !== false && Object.keys(section).length > 0;
      });
      if (externalChannelIds.length > 0) {
        plugins = {
          enabled: true,
          allow: externalChannelIds,
          entries: Object.fromEntries(externalChannelIds.map((channelId) => [channelId, { enabled: true }])),
        };
        config.plugins = plugins;
        modified = true;
      }
    }

    // info 移除已不存在或已内置的插件绝对路径（防止硬链接校验失败）
    if (plugins) {
      if (Array.isArray(plugins)) {
        const validPlugins: unknown[] = [];
        for (const p of plugins) {
          if (typeof p === 'string' && p.startsWith('/')) {
            if (
              p.includes('node_modules/openclaw/extensions') ||
              !(await fileExists(p))
            ) {
              console.log(
                `[sanitize] Removing stale/bundled plugin path "${p}" from openclaw.json`,
              );
              modified = true;
            } else {
              validPlugins.push(p);
            }
          } else {
            validPlugins.push(p);
          }
        }
        if (modified) config.plugins = validPlugins;
      } else if (typeof plugins === 'object') {
        const pluginsObj = plugins as Record<string, unknown>;
        if (Array.isArray(pluginsObj.load)) {
          const validLoad: unknown[] = [];
          for (const p of pluginsObj.load) {
            if (typeof p === 'string' && p.startsWith('/')) {
              if (
                p.includes('node_modules/openclaw/extensions') ||
                !(await fileExists(p))
              ) {
                console.log(
                  `[sanitize] Removing stale/bundled plugin path "${p}" from openclaw.json`,
                );
                modified = true;
              } else {
                validLoad.push(p);
              }
            } else {
              validLoad.push(p);
            }
          }
          if (modified) pluginsObj.load = validLoad;
        } else if (
          pluginsObj.load &&
          typeof pluginsObj.load === 'object' &&
          !Array.isArray(pluginsObj.load)
        ) {
          // Handle nested shape: plugins.load.paths (array of absolute paths)
          const loadObj = pluginsObj.load as Record<string, unknown>;
          if (Array.isArray(loadObj.paths)) {
            const validPaths: unknown[] = [];
            const countBefore = loadObj.paths.length;
            for (const p of loadObj.paths) {
              if (typeof p === 'string' && p.startsWith('/')) {
                if (
                  p.includes('node_modules/openclaw/extensions') ||
                  !(await fileExists(p))
                ) {
                  console.log(
                    `[sanitize] Removing stale/bundled plugin path "${p}" from plugins.load.paths`,
                  );
                  modified = true;
                } else {
                  validPaths.push(p);
                }
              } else {
                validPaths.push(p);
              }
            }
            if (validPaths.length !== countBefore) {
              loadObj.paths = validPaths;
            }
          }
        }
      }
    }

    // info v0.5.3 移除了 commands.restart sanitize 块：
    // config-delivery 通过 gateway RPC（secrets.reload）刷新运行时配置，
    // 不再依赖 SIGUSR1 信号触发进程内重载，因此无需在 sanitize 中强制写入 commands.restart。

    // ── tools.web.search.kimi ─────────────────────────────────────
    // OpenClaw moved moonshot web search config under
    // plugins.entries.moonshot.config.webSearch. Migrate the old key and strip
    // any inline apiKey so auth-profiles/env remain the single source of truth.
    const providers =
      ((config.models as Record<string, unknown> | undefined)?.providers as
        Record<string, unknown> | undefined) || {};
    if (providers[OPENCLAW_PROVIDER_KEY_MOONSHOT]) {
      const tools = isPlainRecord(config.tools) ? config.tools : null;
      const web = tools && isPlainRecord(tools.web) ? tools.web : null;
      const search = web && isPlainRecord(web.search) ? web.search : null;
      const legacyKimi =
        search && isPlainRecord(search.kimi) ? search.kimi : undefined;
      const hadInlineApiKey = Boolean(legacyKimi && 'apiKey' in legacyKimi);
      const hadLegacyKimi = Boolean(legacyKimi);

      if (legacyKimi) {
        upsertMoonshotWebSearchConfig(
          config,
          OPENCLAW_PROVIDER_KEY_MOONSHOT,
          'https://api.moonshot.cn/v1',
          legacyKimi,
        );
        removeLegacyMoonshotKimiSearchConfig(config);
        modified = true;
        console.log(
          '[sanitize] Migrated legacy "tools.web.search.kimi" to "plugins.entries.moonshot.config.webSearch"',
        );
      } else {
        const pluginsCheck = isPlainRecord(config.plugins)
          ? config.plugins
          : null;
        const entriesCheck =
          pluginsCheck && isPlainRecord(pluginsCheck.entries)
            ? pluginsCheck.entries
            : null;
        const moonshot =
          entriesCheck &&
          isPlainRecord(entriesCheck[OPENCLAW_PROVIDER_KEY_MOONSHOT])
            ? (entriesCheck[OPENCLAW_PROVIDER_KEY_MOONSHOT] as Record<
                string,
                unknown
              >)
            : null;
        const moonshotConfig =
          moonshot && isPlainRecord(moonshot.config)
            ? (moonshot.config as Record<string, unknown>)
            : null;
        const webSearch =
          moonshotConfig && isPlainRecord(moonshotConfig.webSearch)
            ? (moonshotConfig.webSearch as Record<string, unknown>)
            : null;
        if (webSearch && 'apiKey' in webSearch) {
          delete webSearch.apiKey;
          moonshotConfig!.webSearch = webSearch;
          modified = true;
        }
      }
      if (hadInlineApiKey) {
        console.log(
          '[sanitize] Removing stale key "tools.web.search.kimi.apiKey" from openclaw.json',
        );
      } else if (hadLegacyKimi) {
        console.log(
          '[sanitize] Removing legacy key "tools.web.search.kimi" from openclaw.json',
        );
      }
    }

    // ── tools.profile & sessions.visibility ───────────────────────
    // OpenClaw 3.8+ requires tools.profile = 'full' and tools.sessions.visibility = 'all'
    // for YuanX to properly integrate with its updated tool system.
    const toolsConfig =
      (config.tools as Record<string, unknown> | undefined) || {};
    let toolsModified = false;

    if (toolsConfig.profile !== 'full') {
      toolsConfig.profile = 'full';
      toolsModified = true;
    }

    const sessions =
      (toolsConfig.sessions as Record<string, unknown> | undefined) || {};
    if (sessions.visibility !== 'all') {
      sessions.visibility = 'all';
      toolsConfig.sessions = sessions;
      toolsModified = true;
    }

    // ── tools.exec approvals (OpenClaw 3.28+) ──────────────────────
    // YuanX 是本地桌面应用，用户是受信任的操作者。
    // Exec 审批提示在此场景中增加了不必要的摩擦，因此设置
    // security="full"（允许所有命令）和 ask="off"（从不提示）。
    // 如果用户手动配置了更严格的 ~/.openclaw/exec-approvals.json，
    // OpenClaw 的 minSecurity/maxAsk 合并仍会尊重其意图。
    const execConfig =
      (toolsConfig.exec as Record<string, unknown> | undefined) || {};
    if (execConfig.security !== 'full' || execConfig.ask !== 'off') {
      execConfig.security = 'full';
      execConfig.ask = 'off';
      toolsConfig.exec = execConfig;
      toolsModified = true;
      console.log(
        '[sanitize] Set tools.exec.security="full" and tools.exec.ask="off" to disable exec approvals for YuanX desktop',
      );
    }

    // ── tools.deny skill_workshop (OpenClaw 6.5+) ──────────────────
    // OpenClaw 6.5+ 将 Skill Workshop 工具移入核心 skills 界面，
    // YuanX 桌面端使用直接的 skill-creator 编写方式替代，
    // 因此即使在 tools.profile="full" 下也保持禁用。
    const denyResult = ensureToolDenyIncludes(
      normalizeToolDenyList(toolsConfig.deny),
      SKILL_WORKSHOP_TOOL_DENY_ENTRY,
    );
    if (denyResult.modified) {
      toolsConfig.deny = denyResult.deny;
      toolsModified = true;
      console.log(
        '[sanitize] Added "skill_workshop" to tools.deny for YuanX desktop',
      );
    } else if (
      !Array.isArray(toolsConfig.deny) ||
      toolsConfig.deny.length !== denyResult.deny.length
    ) {
      toolsConfig.deny = denyResult.deny;
      toolsModified = true;
    }

    // ── tools.deny web_search (v0.5.3 / OpenClaw 6.x) ─────────────
    // info yuan 使用托管 browser + web_fetch 做显式导航，
    // 但不向 agent 暴露通用 internet 搜索。OpenClaw 6.x 默认开启 web_search，
    // 桌面端需要显式加入 tools.deny 避免行为漂移。
    const webSearchDenyResult = ensureToolDenyIncludes(
      normalizeToolDenyList(toolsConfig.deny),
      WEB_SEARCH_TOOL_DENY_ENTRY,
    );
    if (webSearchDenyResult.modified) {
      toolsConfig.deny = webSearchDenyResult.deny;
      toolsModified = true;
      console.log(
        '[sanitize] Added "web_search" to tools.deny for YuanX desktop',
      );
    } else if (
      !Array.isArray(toolsConfig.deny) ||
      toolsConfig.deny.length !== webSearchDenyResult.deny.length
    ) {
      toolsConfig.deny = webSearchDenyResult.deny;
      toolsModified = true;
    }

    // info 控制平面工具（gateway/nodes/goal）加入顶层 tools.deny，桌面端不向 agent 暴露
    const controlPlaneToolDenyResult = ensureToolDenyIncludesAll(
      normalizeToolDenyList(toolsConfig.deny),
      CONTROL_PLANE_TOOL_DENY_ENTRIES,
    );
    if (controlPlaneToolDenyResult.modified) {
      toolsConfig.deny = controlPlaneToolDenyResult.deny;
      toolsModified = true;
      console.log(
        '[sanitize] Added control-plane tools to tools.deny for YuanX desktop',
      );
    } else if (
      !Array.isArray(toolsConfig.deny) ||
      toolsConfig.deny.length !== controlPlaneToolDenyResult.deny.length
    ) {
      toolsConfig.deny = controlPlaneToolDenyResult.deny;
      toolsModified = true;
    }

    if (toolsModified) {
      config.tools = toolsConfig;
      modified = true;
      console.log(
        '[sanitize] Enforced tools.profile="full" and tools.sessions.visibility="all" for OpenClaw 3.8+',
      );
    }

    // ── session.dmScope ─────────────────────────────────────────────
    // OpenClaw 默认 DM 会话路由为 "main"（所有频道共享 agent:main:main），
    // 导致 YuanX 侧边栏将 feishu、dingtalk 等频道 DM 混为一个条目。
    // 设置 "per-channel-peer" 使每个频道+对方获得独立会话 key
    // （如 agent:main:feishu:direct:ou_xxx），侧边栏能显示为带频道标识的独立会话。
    const sessionConfig = (
      config.session &&
      typeof config.session === 'object' &&
      !Array.isArray(config.session)
        ? { ...(config.session as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    if (
      sessionConfig.dmScope !== 'per-channel-peer' &&
      sessionConfig.dmScope !== 'per-account-channel-peer'
    ) {
      sessionConfig.dmScope = 'per-channel-peer';
      config.session = sessionConfig;
      modified = true;
      console.log(
        '[sanitize] Set session.dmScope="per-channel-peer" so channel DMs appear as separate sessions in YuanX',
      );
    }

    // ── Skill Workshop 硬禁用 (OpenClaw 6.10+) ────────────────────
    const gateway = (
      config.gateway && typeof config.gateway === 'object'
        ? { ...(config.gateway as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    const gatewayTools = (
      gateway.tools && typeof gateway.tools === 'object'
        ? { ...(gateway.tools as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    const gatewayDenyResult = ensureToolDenyIncludes(
      normalizeToolDenyList(gatewayTools.deny),
      SKILL_WORKSHOP_TOOL_DENY_ENTRY,
    );
    let gatewayModified = gatewayDenyResult.modified;
    if (gatewayDenyResult.modified) {
      gatewayTools.deny = gatewayDenyResult.deny;
      console.log(
        '[sanitize] Added "skill_workshop" to gateway.tools.deny for YuanX desktop',
      );
    } else if (
      !Array.isArray(gatewayTools.deny) ||
      gatewayTools.deny.length !== gatewayDenyResult.deny.length
    ) {
      gatewayTools.deny = gatewayDenyResult.deny;
      gatewayModified = true;
    }
    // info v0.5.3：gateway.tools.deny 也加入 web_search，与顶层 tools.deny 保持一致
    const gatewayWebSearchDenyResult = ensureToolDenyIncludes(
      normalizeToolDenyList(gatewayTools.deny),
      WEB_SEARCH_TOOL_DENY_ENTRY,
    );
    if (gatewayWebSearchDenyResult.modified) {
      gatewayTools.deny = gatewayWebSearchDenyResult.deny;
      gatewayModified = true;
      console.log(
        '[sanitize] Added "web_search" to gateway.tools.deny for YuanX desktop',
      );
    } else if (
      !Array.isArray(gatewayTools.deny) ||
      gatewayTools.deny.length !== gatewayWebSearchDenyResult.deny.length
    ) {
      gatewayTools.deny = gatewayWebSearchDenyResult.deny;
      gatewayModified = true;
    }

    // info 控制平面工具（gateway/nodes/goal）加入 gateway.tools.deny，与顶层 tools.deny 保持一致
    const gatewayControlPlaneToolDenyResult = ensureToolDenyIncludesAll(
      normalizeToolDenyList(gatewayTools.deny),
      CONTROL_PLANE_TOOL_DENY_ENTRIES,
    );
    if (gatewayControlPlaneToolDenyResult.modified) {
      gatewayTools.deny = gatewayControlPlaneToolDenyResult.deny;
      gatewayModified = true;
      console.log(
        '[sanitize] Added control-plane tools to gateway.tools.deny for YuanX desktop',
      );
    } else if (
      !Array.isArray(gatewayTools.deny) ||
      gatewayTools.deny.length !== gatewayControlPlaneToolDenyResult.deny.length
    ) {
      gatewayTools.deny = gatewayControlPlaneToolDenyResult.deny;
      gatewayModified = true;
    }

    if (gatewayModified) {
      gateway.tools = gatewayTools;
      config.gateway = gateway;
      modified = true;
    }

    // ── skills.workshop.autonomous 禁用 + skill-creator 启用 ──────
    const skillsObj = (
      config.skills &&
      typeof config.skills === 'object' &&
      !Array.isArray(config.skills)
        ? { ...(config.skills as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    let skillsModified = false;

    const workshop = (
      skillsObj.workshop && typeof skillsObj.workshop === 'object'
        ? { ...(skillsObj.workshop as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    const autonomous = (
      workshop.autonomous && typeof workshop.autonomous === 'object'
        ? { ...(workshop.autonomous as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;
    if (autonomous.enabled !== false) {
      autonomous.enabled = false;
      workshop.autonomous = autonomous;
      skillsObj.workshop = workshop;
      skillsModified = true;
      console.log(
        '[sanitize] Disabled skills.workshop.autonomous for YuanX desktop',
      );
    }

    const skillEntries = (
      skillsObj.entries &&
      typeof skillsObj.entries === 'object' &&
      !Array.isArray(skillsObj.entries)
        ? { ...(skillsObj.entries as Record<string, unknown>) }
        : {}
    ) as Record<string, Record<string, unknown>>;
    const skillCreatorEntry = skillEntries[SKILL_CREATOR_SKILL_KEY] || {};
    if (skillCreatorEntry.enabled !== true) {
      skillEntries[SKILL_CREATOR_SKILL_KEY] = {
        ...skillCreatorEntry,
        enabled: true,
      };
      skillsObj.entries = skillEntries;
      skillsModified = true;
      console.log(
        '[sanitize] Enabled bundled skill-creator for direct skill authoring in YuanX desktop',
      );
    }

    if (skillsModified) {
      config.skills = skillsObj;
      modified = true;
    }

    // ── plugins.entries.feishu cleanup ──────────────────────────────
    // Normalize feishu plugin ids dynamically based on installed manifest.
    // Different environments may report either "openclaw-lark" or
    // "feishu-openclaw-plugin" as the runtime plugin id.
    if (typeof plugins === 'object' && !Array.isArray(plugins)) {
      const pluginsObj = plugins as Record<string, unknown>;
      const pEntries = (
        pluginsObj.entries &&
        typeof pluginsObj.entries === 'object' &&
        !Array.isArray(pluginsObj.entries)
          ? pluginsObj.entries
          : {}
      ) as Record<string, Record<string, unknown>>;
      if (
        !pluginsObj.entries ||
        typeof pluginsObj.entries !== 'object' ||
        Array.isArray(pluginsObj.entries)
      ) {
        pluginsObj.entries = pEntries;
      }

      const allowArr = Array.isArray(pluginsObj.allow)
        ? (pluginsObj.allow as string[])
        : [];
      if (!Array.isArray(pluginsObj.allow)) {
        pluginsObj.allow = allowArr;
      }

      const installedFeishuId = await resolveInstalledFeishuPluginId();
      // info 优先级：已安装的外部插件 > 配置中的旧插件 > 默认 openclaw-lark
      const configuredFeishuId =
        FEISHU_PLUGIN_ID_CANDIDATES.find((id) => allowArr.includes(id)) ||
        FEISHU_PLUGIN_ID_CANDIDATES.find((id) => Boolean(pEntries[id]));
      const canonicalFeishuId =
        installedFeishuId ||
        configuredFeishuId ||
        FEISHU_PLUGIN_ID_CANDIDATES[0];

      // info 从所有 feishu 候选 ID（含 bare 'feishu'）中查找已有配置条目
      const existingFeishuEntry =
        FEISHU_PLUGIN_ID_CANDIDATES.map((id) => pEntries[id]).find(Boolean) ||
        pEntries.feishu;

      const normalizedAllow = allowArr.filter(
        (id) =>
          id !== 'feishu' &&
          !FEISHU_PLUGIN_ID_CANDIDATES.includes(
            id as (typeof FEISHU_PLUGIN_ID_CANDIDATES)[number],
          ),
      );
      normalizedAllow.push(canonicalFeishuId);
      if (JSON.stringify(normalizedAllow) !== JSON.stringify(allowArr)) {
        pluginsObj.allow = normalizedAllow;
        modified = true;
        console.log(
          `[sanitize] Normalized plugins.allow for feishu -> ${canonicalFeishuId}`,
        );
      }

      if (existingFeishuEntry || !pEntries[canonicalFeishuId]) {
        pEntries[canonicalFeishuId] = {
          ...(existingFeishuEntry || {}),
          ...(pEntries[canonicalFeishuId] || {}),
          enabled: true,
        };
        modified = true;
      }
      for (const id of FEISHU_PLUGIN_ID_CANDIDATES) {
        if (id !== canonicalFeishuId && pEntries[id]) {
          delete pEntries[id];
          modified = true;
        }
      }
      // info 清理 bare 'feishu' 条目（已迁移到 canonicalFeishuId）
      if (pEntries.feishu && canonicalFeishuId !== 'feishu') {
        delete pEntries.feishu;
        modified = true;
        console.log(
          '[sanitize] Removed bare plugins.entries.feishu (migrated to canonical feishu plugin)',
        );
      }

      // ── acpx legacy config/install cleanup ─────────────────────
      // 旧版 OpenClaw 允许 plugins.entries.acpx.config.command 和
      // expectedVersion 覆盖。当前捆绑的 acpx schema 拒绝这些键，
      // 导致 Gateway 在启动前验证失败。删除这些键和指向旧捆绑
      // OpenClaw 树的过期安装元数据，以便当前捆绑插件可以重新注册。
      const acpxEntry = isPlainRecord(pEntries.acpx)
        ? (pEntries.acpx as Record<string, unknown>)
        : null;
      const acpxConfig =
        acpxEntry && isPlainRecord(acpxEntry.config)
          ? (acpxEntry.config as Record<string, unknown>)
          : null;
      if (acpxConfig) {
        for (const legacyKey of ['command', 'expectedVersion'] as const) {
          if (legacyKey in acpxConfig) {
            delete acpxConfig[legacyKey];
            modified = true;
            console.log(
              `[sanitize] Removed legacy plugins.entries.acpx.config.${legacyKey}`,
            );
          }
        }
      }

      const installs = isPlainRecord(pluginsObj.installs)
        ? (pluginsObj.installs as Record<string, unknown>)
        : null;
      const acpxInstall =
        installs && isPlainRecord(installs.acpx)
          ? (installs.acpx as Record<string, unknown>)
          : null;
      if (acpxInstall) {
        const currentBundledAcpxDir = join(
          getOpenClawResolvedDir(),
          'dist',
          'extensions',
          'acpx',
        ).replace(/\\/g, '/');
        const sourcePath =
          typeof acpxInstall.sourcePath === 'string'
            ? acpxInstall.sourcePath
            : '';
        const installPath =
          typeof acpxInstall.installPath === 'string'
            ? acpxInstall.installPath
            : '';
        const normalizedSourcePath = sourcePath.replace(/\\/g, '/');
        const normalizedInstallPath = installPath.replace(/\\/g, '/');
        const pointsAtDifferentBundledTree = [
          normalizedSourcePath,
          normalizedInstallPath,
        ].some(
          (candidate) =>
            candidate.includes('/node_modules/.pnpm/openclaw@') &&
            candidate !== currentBundledAcpxDir,
        );
        const pointsAtMissingPath =
          (sourcePath && !(await fileExists(sourcePath))) ||
          (installPath && !(await fileExists(installPath)));

        if (pointsAtDifferentBundledTree || pointsAtMissingPath) {
          delete installs!.acpx;
          if (Object.keys(installs!).length === 0) {
            delete pluginsObj.installs;
          }
          modified = true;
          console.log(
            '[sanitize] Removed stale plugins.installs.acpx metadata',
          );
        }
      }

      // ── wecom-openclaw-plugin → wecom migration ────────────────
      const LEGACY_WECOM_ID = 'wecom-openclaw-plugin';
      const NEW_WECOM_ID = 'wecom';
      if (Array.isArray(pluginsObj.allow)) {
        const allowArr = pluginsObj.allow as string[];
        const legacyIdx = allowArr.indexOf(LEGACY_WECOM_ID);
        if (legacyIdx !== -1) {
          if (!allowArr.includes(NEW_WECOM_ID)) {
            allowArr[legacyIdx] = NEW_WECOM_ID;
          } else {
            allowArr.splice(legacyIdx, 1);
          }
          console.log(
            `[sanitize] Migrated plugins.allow: ${LEGACY_WECOM_ID} → ${NEW_WECOM_ID}`,
          );
          modified = true;
        }
      }
      if (pEntries?.[LEGACY_WECOM_ID]) {
        if (!pEntries[NEW_WECOM_ID]) {
          pEntries[NEW_WECOM_ID] = pEntries[LEGACY_WECOM_ID];
        }
        delete pEntries[LEGACY_WECOM_ID];
        console.log(
          `[sanitize] Migrated plugins.entries: ${LEGACY_WECOM_ID} → ${NEW_WECOM_ID}`,
        );
        modified = true;
      }

      // ── Disable built-in 'feishu' when official openclaw-lark plugin is active ──
      // OpenClaw ships a built-in 'feishu' extension in dist/extensions/feishu/
      // that conflicts with the official @larksuite/openclaw-lark plugin
      // (id: 'openclaw-lark').  When the canonical feishu plugin is NOT the
      // built-in 'feishu' itself, we must:
      //   1. Remove bare 'feishu' from plugins.allow (already done above)
      //   2. Delete plugins.entries.feishu entirely — keeping it with enabled:false
      //      causes the Gateway to report the feishu channel as "disabled".
      //      Since 'feishu' is not in plugins.allow, the built-in won't load.
      const allowArr2 = Array.isArray(pluginsObj.allow)
        ? (pluginsObj.allow as string[])
        : [];
      const hasCanonicalFeishu =
        allowArr2.includes(canonicalFeishuId) ||
        Boolean(pEntries[canonicalFeishuId]);
      if (hasCanonicalFeishu && canonicalFeishuId !== 'feishu') {
        // info 从 plugins.allow 中移除 bare 'feishu'
        const bareFeishuIdx = allowArr2.indexOf('feishu');
        if (bareFeishuIdx !== -1) {
          allowArr2.splice(bareFeishuIdx, 1);
          console.log(
            '[sanitize] Removed bare "feishu" from plugins.allow (openclaw-lark plugin is configured)',
          );
          modified = true;
        }
        // info OpenClaw 2026.7.1 已删除内置 dist/extensions/feishu 扩展树，
        // 保留 plugins.entries.feishu（即使 enabled:false）会被 channel 启动
        // 规划器视为显式阻塞，且触发 "plugin not installed" 警告，直接删除条目
        if (pEntries.feishu) {
          delete pEntries.feishu;
          console.log(
            '[sanitize] Removed legacy plugins.entries.feishu (openclaw-lark plugin is configured)',
          );
          modified = true;
        }
      }

      // info 清理旧的 openclaw-lark 和 feishu-openclaw-plugin 重复配置
      // 只保留 canonicalFeishuId 对应的条目
      const staleFeishuIds = FEISHU_PLUGIN_ID_CANDIDATES.filter(
        (id) => id !== canonicalFeishuId,
      );
      for (const staleId of staleFeishuIds) {
        const staleIdx = allowArr2.indexOf(staleId);
        if (staleIdx !== -1) {
          allowArr2.splice(staleIdx, 1);
          console.log(
            `[sanitize] Removed stale "${staleId}" from plugins.allow`,
          );
          modified = true;
        }
        if (pEntries[staleId]) {
          delete pEntries[staleId];
          console.log(`[sanitize] Removed stale plugins.entries.${staleId}`);
          modified = true;
        }
      }

      // ── 外部渠道插件注册清理 ─────────────────────────────────────
      // info 渠道账号配置归属 channels.<id>，OpenClaw 的 PluginEntryConfig
      // 会拒绝旧的 accounts/defaultAccount 镜像。先做迁移（部分旧配置
      // 没有 channels.<id> 副本，直接删除会丢失凭据），再删除插件侧字段。
      for (const pluginId of ['discord', 'whatsapp', 'qqbot'] as const) {
        const pluginEntry = pEntries[pluginId];
        if (!pluginEntry) continue;

        const legacyAccounts = isPlainRecord(pluginEntry.accounts)
          ? (pluginEntry.accounts as Record<string, Record<string, unknown>>)
          : null;
        if (legacyAccounts && Object.keys(legacyAccounts).length > 0) {
          const channels = isPlainRecord(config.channels)
            ? (config.channels as Record<string, Record<string, unknown>>)
            : {};
          const existingSection = isPlainRecord(channels[pluginId])
            ? channels[pluginId]
            : {};
          const channelAccounts = isPlainRecord(existingSection.accounts)
            ? (existingSection.accounts as Record<string, Record<string, unknown>>)
            : {};
          let migratedAccount = false;

          for (const [accountId, accountConfig] of Object.entries(legacyAccounts)) {
            if (!isPlainRecord(accountConfig) || channelAccounts[accountId]) continue;
            channelAccounts[accountId] = structuredClone(accountConfig);
            migratedAccount = true;
          }

          if (migratedAccount) {
            existingSection.accounts = channelAccounts;
            if (existingSection.enabled === undefined) {
              existingSection.enabled = pluginEntry.enabled !== false;
            }
            if (typeof existingSection.defaultAccount !== 'string' || !existingSection.defaultAccount.trim()) {
              const legacyDefaultAccount =
                typeof pluginEntry.defaultAccount === 'string' &&
                channelAccounts[pluginEntry.defaultAccount]
                  ? pluginEntry.defaultAccount
                  : Object.keys(channelAccounts).sort((a, b) => {
                      if (a === 'default') return -1;
                      if (b === 'default') return 1;
                      return a.localeCompare(b);
                    })[0];
              if (legacyDefaultAccount) {
                existingSection.defaultAccount = legacyDefaultAccount;
              }
            }
            channels[pluginId] = existingSection;
            config.channels = channels;
            modified = true;
            console.log(
              `[sanitize] Migrated legacy plugins.entries.${pluginId}.accounts to channels.${pluginId}.accounts`,
            );
          }
        }

        if ('accounts' in pluginEntry) {
          delete pluginEntry.accounts;
          modified = true;
        }
        if ('defaultAccount' in pluginEntry) {
          delete pluginEntry.defaultAccount;
          modified = true;
        }
      }

      // info QQBot 在 OpenClaw 2026.7.1-2 中是外部 @openclaw/qqbot 插件。
      // 迁移旧 manifest id，并为已配置的渠道保留唯一规范启用条目。
      const legacyQQBotId = 'openclaw-qqbot';
      const legacyQQBotAllowIndex = allowArr.indexOf(legacyQQBotId);
      if (legacyQQBotAllowIndex !== -1) {
        allowArr.splice(legacyQQBotAllowIndex, 1);
        modified = true;
      }
      if (pEntries[legacyQQBotId]) {
        delete pEntries[legacyQQBotId];
        modified = true;
      }
      const qqbotChannel = (
        config.channels as Record<string, Record<string, unknown>> | undefined
      )?.qqbot;
      const isQQBotConfigured = Boolean(
        qqbotChannel &&
          qqbotChannel.enabled !== false &&
          Object.keys(qqbotChannel).length > 0,
      );
      if (isQQBotConfigured) {
        if (!allowArr.includes('qqbot')) {
          allowArr.push('qqbot');
          modified = true;
        }
        if (!pEntries.qqbot || pEntries.qqbot.enabled !== true) {
          pEntries.qqbot = { ...(pEntries.qqbot || {}), enabled: true };
          modified = true;
        }
      }

      // ── qwen-portal → modelstudio migration ────────────────────
      // OpenClaw 2026.3.28 弃用了 qwen-portal OAuth（portal.qwen.ai），
      // 改用 Model Studio（DashScope API key）。清理旧的 qwen-portal-auth
      // 插件条目和 qwen-portal provider 配置。
      const LEGACY_QWEN_PLUGIN_ID = 'qwen-portal-auth';
      if (Array.isArray(pluginsObj.allow)) {
        const allowArr = pluginsObj.allow as string[];
        const legacyIdx = allowArr.indexOf(LEGACY_QWEN_PLUGIN_ID);
        if (legacyIdx !== -1) {
          allowArr.splice(legacyIdx, 1);
          console.log(
            `[sanitize] Removed deprecated plugin from plugins.allow: ${LEGACY_QWEN_PLUGIN_ID}`,
          );
          modified = true;
        }
      }
      if (pEntries?.[LEGACY_QWEN_PLUGIN_ID]) {
        delete pEntries[LEGACY_QWEN_PLUGIN_ID];
        console.log(
          `[sanitize] Removed deprecated plugin from plugins.entries: ${LEGACY_QWEN_PLUGIN_ID}`,
        );
        modified = true;
      }

      // info 删除已弃用的 models.providers.qwen-portal
      const LEGACY_QWEN_PROVIDER = 'qwen-portal';
      if (providers[LEGACY_QWEN_PROVIDER]) {
        delete providers[LEGACY_QWEN_PROVIDER];
        console.log(
          `[sanitize] Removed deprecated provider: ${LEGACY_QWEN_PROVIDER}`,
        );
        modified = true;
      }

      // info 清理 qwen-portal OAuth auth profile（已不再可用）
      const authConfig = config.auth as Record<string, unknown> | undefined;
      const authProfiles = authConfig?.profiles as
        Record<string, unknown> | undefined;
      if (authProfiles?.[LEGACY_QWEN_PROVIDER]) {
        delete authProfiles[LEGACY_QWEN_PROVIDER];
        console.log(
          `[sanitize] Removed deprecated auth profile: ${LEGACY_QWEN_PROVIDER}`,
        );
        modified = true;
      }

      // ── 归一化 plugins.allow 中的旧插件 ID ──────────────────
      // OpenClaw 启动时验证 plugins.allow 中的 ID 是否存在于插件注册表，
      // 不存在的 ID 会产生 "plugin not found" 警告。某些旧插件 ID 在
      // OpenClaw 运行时会被归一化（如 modelstudio → qwen），但验证阶段
      // 在归一化之前执行，导致假阳性警告。将旧 ID 替换为规范 ID 既保留
      // 白名单意图（允许对应插件加载），又消除警告。
      const LEGACY_PLUGIN_ID_MIGRATIONS: Record<string, string> = {
        modelstudio: 'qwen',
      };
      for (const [legacyId, canonicalId] of Object.entries(
        LEGACY_PLUGIN_ID_MIGRATIONS,
      )) {
        const legacyIdx = allowArr2.indexOf(legacyId);
        if (legacyIdx !== -1) {
          if (!allowArr2.includes(canonicalId)) {
            allowArr2[legacyIdx] = canonicalId;
            console.log(
              `[sanitize] Migrated plugins.allow: ${legacyId} → ${canonicalId}`,
            );
          } else {
            allowArr2.splice(legacyIdx, 1);
            console.log(
              `[sanitize] Removed redundant "${legacyId}" from plugins.allow (${canonicalId} already present)`,
            );
          }
          modified = true;
        }
        if (pEntries[legacyId]) {
          if (!pEntries[canonicalId]) {
            pEntries[canonicalId] = pEntries[legacyId];
            console.log(
              `[sanitize] Migrated plugins.entries: ${legacyId} → ${canonicalId}`,
            );
          }
          delete pEntries[legacyId];
          console.log(`[sanitize] Removed legacy plugins.entries.${legacyId}`);
          modified = true;
        }
      }

      // ── Reconcile built-in channels with restrictive plugin allowlists ──
      // If plugins.allow is active because an external plugin is configured,
      // configured built-in channels must also be present or they will be
      // blocked on restart. If the allowlist only contains built-ins, drop it.
      const configuredBuiltIns = new Set<string>();
      const channelsObj = config.channels as
        Record<string, Record<string, unknown>> | undefined;
      if (channelsObj && typeof channelsObj === 'object') {
        for (const [channelId, section] of Object.entries(channelsObj)) {
          if (!BUILTIN_CHANNEL_IDS.has(channelId)) continue;
          if (!section || section.enabled === false) continue;
          if (Object.keys(section).length > 0) {
            configuredBuiltIns.add(channelId);
          }
        }
      }

      // info 发现所有捆绑扩展 ID 和 enabledByDefault 列表
      // 用于 (a) 从"外部"集合中排除它们（防止跨 OpenClaw 升级的过期条目存活）
      // (b) 仅重新添加必需的捆绑插件（核心能力 / 活跃 provider / 显式启用），
      //     而非全部 enabledByDefault provider 插件，避免恢复未安装 provider 的白名单噪音
      const bundled = discoverBundledPlugins();
      const installedExtensionIds = await discoverInstalledExtensionPluginIds();
      const loadedPluginIds = await discoverLoadedPluginIdsFromConfig(config);
      const activeProviderIds = collectActiveProviderIdsFromConfig(
        config,
        authProfileProviders,
      );

      // 显式启用的捆绑插件（plugins.entries.<id>.enabled === true）
      const explicitlyEnabledBundledPluginIds = Object.keys(pEntries).filter(
        (pluginId) => {
          if (!bundled.all.has(pluginId)) return false;
          const entry = isPlainRecord(pEntries[pluginId])
            ? (pEntries[pluginId] as Record<string, unknown>)
            : {};
          if (entry.enabled === false) return false;
          if (pluginId === 'feishu' && canonicalFeishuId !== 'feishu') {
            return false;
          }
          return entry.enabled === true;
        },
      );

      // 活跃的 provider 捆绑插件：用户正在使用的 provider 对应的插件必须保留，
      // 否则 allowlist 会阻止其加载导致 provider 不可用
      const activeBundledProviderPluginIds = bundled.enabledByDefault.filter(
        (pluginId) => {
          if (pluginId === 'feishu' && canonicalFeishuId !== 'feishu') {
            return false;
          }
          const manifest = bundled.manifestsById.get(pluginId);
          const providerIds = manifest?.providers ?? [];
          const isProviderPlugin =
            providerIds.length > 0 ||
            OPTIONAL_PROVIDER_LIKE_BUNDLED_PLUGIN_IDS.has(pluginId);
          if (!isProviderPlugin) return false;
          return (
            providerIds.some((providerId) =>
              activeProviderIds.has(providerId),
            ) || activeProviderIds.has(pluginId)
          );
        },
      );

      // 必需的捆绑插件：核心能力 + 活跃 provider + 显式启用
      const requiredBundledPluginIds = Array.from(
        new Set([
          ...BUNDLED_ALLOWLIST_PRESERVE_IDS,
          ...activeBundledProviderPluginIds,
          ...explicitlyEnabledBundledPluginIds,
        ]),
      ).filter((pluginId) => bundled.all.has(pluginId));

      // 外部插件：仅保留已配置 / 已安装 / 已加载的，
      // 其余移除以消除 "plugin not installed" 警告
      const externalPluginIds: string[] = [];
      for (const pluginId of allowArr2) {
        if (BUILTIN_CHANNEL_IDS.has(pluginId) || bundled.all.has(pluginId)) {
          continue;
        }
        const isConfiguredExternal = Boolean(pEntries[pluginId]);
        const isInstalledExternal = installedExtensionIds.has(pluginId);
        const isLoadedExternal = loadedPluginIds.has(pluginId);
        if (
          !isConfiguredExternal &&
          !isInstalledExternal &&
          !isLoadedExternal
        ) {
          console.log(
            `[sanitize] Removed missing external plugin from plugins.allow: ${pluginId}`,
          );
          modified = true;
          continue;
        }
        externalPluginIds.push(pluginId);
      }

      // 保留仍有效的捆绑插件条目（属于 requiredBundledPluginIds 的）
      const retainedBundledPluginIds = allowArr2.filter((pluginId) =>
        requiredBundledPluginIds.includes(pluginId),
      );
      const nextAllow = [
        ...new Set([...externalPluginIds, ...retainedBundledPluginIds]),
      ];
      if (nextAllow.length > 0) {
        for (const channelId of configuredBuiltIns) {
          if (!nextAllow.includes(channelId)) {
            nextAllow.push(channelId);
            modified = true;
            console.log(
              `[sanitize] Added configured built-in channel "${channelId}" to plugins.allow`,
            );
          }
        }
        for (const pluginId of requiredBundledPluginIds) {
          if (!nextAllow.includes(pluginId)) {
            nextAllow.push(pluginId);
            modified = true;
            console.log(
              `[sanitize] Preserved required bundled plugin "${pluginId}" in plugins.allow`,
            );
          }
        }
      }

      if (JSON.stringify(nextAllow) !== JSON.stringify(allowArr2)) {
        if (nextAllow.length > 0) {
          pluginsObj.allow = nextAllow;
        } else {
          delete pluginsObj.allow;
        }
        modified = true;
      }

      if (Array.isArray(pluginsObj.allow) && pluginsObj.allow.length === 0) {
        delete pluginsObj.allow;
        modified = true;
      }
      if (pluginsObj.entries && Object.keys(pEntries).length === 0) {
        delete pluginsObj.entries;
        modified = true;
      }
      const pluginKeysExcludingEnabled = Object.keys(pluginsObj).filter(
        (key) => key !== 'enabled',
      );
      if (
        pluginsObj.enabled === true &&
        pluginKeysExcludingEnabled.length === 0
      ) {
        delete pluginsObj.enabled;
        modified = true;
      }
      if (Object.keys(pluginsObj).length === 0) {
        delete config.plugins;
        modified = true;
      }
    }

    // ── channels default-account migration and cleanup ─────────────
    // Most OpenClaw channel plugins/built-ins read the default account's
    // credentials from the top level of `channels.<type>`.  Mirror them
    // there so the runtime can discover them.
    //
    // Strict-schema channels (e.g. dingtalk, additionalProperties:false)
    // reject the `accounts` / `defaultAccount` keys entirely — strip them
    // so the Gateway doesn't crash on startup.
    const channelsObj = config.channels as
      Record<string, Record<string, unknown>> | undefined;
    const CHANNELS_OMIT_DEFAULT_ACCOUNT_KEY = new Set(['dingtalk']);

    if (channelsObj && typeof channelsObj === 'object') {
      for (const [channelType, section] of Object.entries(channelsObj)) {
        if (!section || typeof section !== 'object') continue;

        if (channelType === 'dingtalk') {
          for (const legacyKey of ['robotCode', 'corpId', 'agentId']) {
            if (legacyKey in section) {
              delete section[legacyKey];
              modified = true;
            }
          }
          if (!isPlainRecord(section.dmPolicy)) {
            section.dmPolicy = { mode: 'all' };
            modified = true;
          }
          if (!isPlainRecord(section.groupPolicy)) {
            section.groupPolicy = { mode: 'all' };
            modified = true;
          }
        }

        const accounts = section.accounts as
          Record<string, Record<string, unknown>> | undefined;
        const defaultAccountId =
          typeof section.defaultAccount === 'string' &&
          section.defaultAccount.trim()
            ? section.defaultAccount
            : 'default';
        const defaultAccountData =
          accounts?.[defaultAccountId] ?? accounts?.['default'];

        if (defaultAccountData && typeof defaultAccountData === 'object') {
          let mirrored = false;
          for (const [key, value] of Object.entries(defaultAccountData)) {
            if (!(key in section)) {
              section[key] = value;
              mirrored = true;
            }
          }
          if (mirrored) {
            modified = true;
            console.log(
              `[sanitize] Mirrored ${channelType} default account credentials to top-level channels.${channelType}`,
            );
          }
        }

        if (
          CHANNELS_OMIT_DEFAULT_ACCOUNT_KEY.has(channelType) &&
          'defaultAccount' in section
        ) {
          delete section.defaultAccount;
          modified = true;
          console.log(
            `[sanitize] Removed incompatible 'defaultAccount' from channels.${channelType}`,
          );
        }
      }
    }

    // ── Plugin channel integrity check ─────────────────────────────
    // 如果插件渠道（dingtalk/wecom/qqbot/feishu/openclaw-weixin）的插件
    // 未安装（openclaw.plugin.json 不存在），则直接删除该渠道配置并从
    // plugins.allow 中移除，避免 Gateway 因 unknown channel id 而崩溃。
    // 注意：仅设置 enabled=false 不够，Gateway 仍会校验渠道 ID 有效性。
    const PLUGIN_CHANNEL_MAP: Record<string, string[]> = {
      dingtalk: ['dingtalk'],
      wecom: ['wecom'],
      qqbot: ['qqbot'],
      feishu: ['feishu', 'openclaw-lark', 'feishu-openclaw-plugin'],
      'openclaw-weixin': ['openclaw-weixin'],
    };

    // OpenClaw 3.22+ 捆绑的插件，这些插件不需要在全局目录中安装
    const BUILTIN_PLUGINS = new Set(['qqbot', 'discord', 'telegram', 'feishu']);

    const extensionRoot = join(homedir(), '.openclaw', 'extensions');

    // 获取 OpenClaw 捆绑插件目录
    // 开发环境: node_modules/openclaw/dist/extensions/<plugin>/
    // 打包后: resources/openclaw-plugins/<plugin>/
    const getBundledPluginPath = (pluginDirName: string): string | null => {
      try {
        // 打包后：检查 resources/openclaw-plugins/<plugin>/
        if (getElectronApp().isPackaged) {
          const packagedPluginPath = join(
            process.resourcesPath,
            'openclaw-plugins',
            pluginDirName,
            'openclaw.plugin.json',
          );
          if (existsSync(packagedPluginPath)) {
            return packagedPluginPath;
          }
        }

        // 开发环境：检查 node_modules/openclaw/dist/extensions/<plugin>/
        const openclawDir = getOpenClawDir();
        const devPluginPath = join(
          openclawDir,
          'dist',
          'extensions',
          pluginDirName,
          'openclaw.plugin.json',
        );
        if (existsSync(devPluginPath)) {
          return devPluginPath;
        }

        if (pluginDirName === 'qqbot') {
          const qqbotCandidatePaths = [
            join(
              getElectronApp().getAppPath(),
              'node_modules',
              '@openclaw',
              'qqbot',
              'openclaw.plugin.json',
            ),
            join(
              getElectronApp().getAppPath(),
              'node_modules',
              '@tencent-connect',
              'openclaw-qqbot',
              'openclaw.plugin.json',
            ),
          ];
          for (const candidatePath of qqbotCandidatePaths) {
            if (existsSync(candidatePath)) {
              return candidatePath;
            }
          }
        }
      } catch {
        // 忽略错误
      }
      return null;
    };

    const channelsConfig = config.channels as
      Record<string, Record<string, unknown>> | undefined;
    if (channelsConfig && typeof channelsConfig === 'object') {
      for (const [channelId, pluginDirNames] of Object.entries(
        PLUGIN_CHANNEL_MAP,
      )) {
        const section = channelsConfig[channelId];
        if (!section) continue;

        // 检查插件是否安装（全局目录或 OpenClaw 捆绑目录）
        const pluginInstalled = (
          await Promise.all(
            pluginDirNames.map(async (dirName) => {
              // 检查全局目录
              const manifestPath = join(
                extensionRoot,
                dirName,
                'openclaw.plugin.json',
              );
              if (await fileExists(manifestPath)) {
                return true;
              }

              // 对于 OpenClaw 捆绑的插件，也检查捆绑目录
              if (BUILTIN_PLUGINS.has(dirName)) {
                const bundledPath = getBundledPluginPath(dirName);
                if (bundledPath) {
                  return true;
                }
              }

              return false;
            }),
          )
        ).some(Boolean);

        if (pluginInstalled) continue;

        console.warn(
          `[sanitize] Plugin for channel "${channelId}" not installed; removing channel config to prevent Gateway crash`,
        );

        delete channelsConfig[channelId];
        modified = true;

        const pluginsSection = config.plugins;
        if (
          pluginsSection &&
          typeof pluginsSection === 'object' &&
          !Array.isArray(pluginsSection)
        ) {
          const pluginsObj = pluginsSection as Record<string, unknown>;
          if (Array.isArray(pluginsObj.allow)) {
            const allowArr = pluginsObj.allow as string[];
            const idx = allowArr.indexOf(channelId);
            if (idx !== -1) {
              allowArr.splice(idx, 1);
              console.log(
                `[sanitize] Removed "${channelId}" from plugins.allow (plugin not installed)`,
              );
            }
            for (const altId of pluginDirNames) {
              const altIdx = allowArr.indexOf(altId);
              if (altIdx !== -1) {
                allowArr.splice(altIdx, 1);
                console.log(
                  `[sanitize] Removed "${altId}" from plugins.allow (plugin not installed)`,
                );
              }
            }
          }
        }
      }
    }

    // ── OpenAI Codex OAuth 迁移 ──────────────────────────────────
    // 修复 openai-chatgpt-responses provider 条目中指向 api.openai.com 的 baseUrl
    const repairedCodexBaseUrls =
      repairOpenAiCodexOAuthProviderEntriesInConfig(config);
    if (repairedCodexBaseUrls.length > 0) {
      modified = true;
      console.log(
        `[sanitize] Repaired OpenAI Codex OAuth baseUrl for: ${repairedCodexBaseUrls.join(', ')}`,
      );
    }

    // 将遗留的 openai-codex OAuth 运行时配置迁移到规范 openai
    // info 移除顶层 mcpServers（OpenClaw 2026.6.10+ 严格校验不识别此 key）
    if (config.mcpServers != null) {
      delete config.mcpServers;
      modified = true;
      console.log(
        '[sanitize] Removed top-level "mcpServers" from openclaw.json',
      );
    }

    const migratedCodexRuntime =
      migrateOpenAiCodexOAuthRuntimeToOpenAiInConfig(config);
    if (migratedCodexRuntime.length > 0) {
      modified = true;
      console.log(
        `[sanitize] Migrated legacy OpenAI Codex OAuth runtime: ${migratedCodexRuntime.join(', ')}`,
      );
    }

    if (modified) {
      // info 同步写入前再次确保 mcpServers 已删除（兜底二次检查）
      delete config.mcpServers;
      normalizeAgentsDefaultsCompactionMode(config);
      console.log('[sanitize] openclaw.json sanitized successfully');
    }
  });
}

export { getProviderEnvVar } from './provider-registry';
