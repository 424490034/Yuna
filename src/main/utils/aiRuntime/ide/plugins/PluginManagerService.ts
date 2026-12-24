/**
 * PluginManagerService — IDE 插件容器管理（扫描/安装/启停/运行态聚合/市场）
 *
 * 插件 = 能力容器（skills + commands + agents + MCP server 贡献）。
 * 清单识别：async.plugin.json（一期兼容）+ plugin.json / .claude-plugin / .codex-plugin（双生态三位置）。
 * 市场：directory/file/url/github/git 五种源；远程源缓存于 userData/yuna-plugin-marketplaces。
 * 运行态/LSP 聚合委托 pluginRuntimeService 与 getAllLspServers（本服务注册 roots/overrides Provider）。
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from 'electron';
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import { bumpPluginDiscoveryVersion, getPluginDiscoveryVersion } from './pluginDiscoveryVersion';
import { getSharedPluginState } from './sharedPluginState';
import {
  isRecognizedPluginDirectorySync,
  readYunaPluginInstallMetaSync,
} from './pluginFs';
import { invalidatePluginDirSnapshot, readPluginDirSnapshotForDiscovery, type PluginDirSnapshot } from './pluginDirSnapshot';
import {
  configurePluginRuntimeProviders,
  getPluginRuntimeState,
  invalidatePluginRuntimeCache,
  type PluginMcpOverridesMap,
  type PluginMcpOverride,
  type PluginRuntimeState,
} from './pluginRuntimeService';
import {
  activatePlugin,
  awaitPluginRuntimeSettledAsync,
  clearPluginRuntimeActivations,
  deactivatePlugin,
  enqueueCordisSync,
  listPluginActivationFailures,
  pausePluginForReplacement,
  reloadPlugin,
  resumePluginAfterReplacement,
  syncPluginActivations,
} from './pluginRuntimeController';
import {
  configurePluginFsWatcherProviders,
  ensurePluginFsWatcherStarted,
  isPluginDevHmrEnabled,
  refreshPluginFsWatcherRoots,
} from './pluginFsWatcher';
import { clearPluginConfig } from './cordis/pluginConfigStore';
import { evictPluginDependencies } from './pluginDependencyEvict';
import { removeDshVersionExemptionsByPackage } from './pluginDshExemptionStore';
import {
  configurePluginInstallProviders,
  installMarketplacePlugin,
  loadMarketplaceManifestFile,
  isInstalledPackageSourceDirectory,
  materializePluginSourceInput,
  parsePluginSourceInput,
  pluginViewFromEntry,
  sanitizeSlug,
  validateMarketplacePluginInstall,
  type MarketplacePluginInstallResult,
  type PluginInstallStage,
} from './pluginInstall';
import { aiLogger } from '../../../logger';
import { materializeLocalPluginInstallAsync } from './pluginInstallReplaceCore';
import type { RetainedDirectoryReplacement } from './marketplaceReplaceCore';
import { resolveInstallCompatibilityError } from './pluginCompatibilityRuntime';
import { runPluginBuildGate, type PluginBuildApprovalAsker } from './pluginBuildApprovalRuntime';
import { buildPluginOriginMetadata } from './pluginBuildApprovalCore';
import { resolveUninstallDeletion, type PluginRegistrySnapshot } from './pluginRegistryReferenceCore';
import { resolvePluginScopeForInstallDir } from './pluginProjectScopeCore';
import { computePluginDigestSync, type PluginTrustedKey } from './pluginIntegrityCore';
import {
  readPluginIdentityForIntegrity,
  verifyPluginPackageIntegrity,
  type PluginIntegrityResult,
} from './pluginSignatureCore';
import { loadTrustedPluginKeys } from '../../../downloadPlugins/external/signature';
import { resolveCatalogVersionForEntry } from './pluginCatalogVersion';
import {
  buildUpgradePreviewRows,
  decidePluginAutoUpdate,
  resolveUpgradeScopes,
  type InstalledPluginRef,
  type UpgradePreviewRow,
} from './pluginUpgradeCore';
import {
  runMarketplaceAutoUpdate,
  selectStaleMarketplaceNames,
  type MarketplaceAutoUpdateMode,
  type MarketplaceAutoUpdateResult,
  type MarketplaceUpdateRow,
} from './marketplaceAutoUpdate';
import { configurePluginInstallJobProviders } from './pluginInstallJobs';
import { evaluateMarketplaceSourceTrust } from './marketplaceTrustCore';
import { configurePluginHookEntriesProvider } from '../hooks/hooksService';
import { toHookConfigEntries } from './pluginHooksProvider';
import { configurePluginMcpToolDelegate } from './pluginToolRuntime';
import {
  loadMarketplaceCatalogSnapshot,
  invalidateMarketplaceCatalogCache,
} from './marketplaceCatalogCache';
import { McpClientRuntime } from '../../mcp/McpClientRuntime';
import {
  addLocalDirectoryMarketplace,
  loadKnownMarketplaces,
  migrateLegacyMarketplaces,
  refreshAllMarketplaces,
  refreshMarketplaceByName,
  removeMarketplaceByName,
  type KnownMarketplaceEntry,
  type LegacyMarketplaceRecord,
} from './marketplaceStore';
import {
  cleanupMarketplaceReplacementResidues,
  readRepositoryHeadCommit,
  sourceLabelOfMarketplace,
} from './marketplaceSources';
import {
  findPluginDirCaseMatch,
  formatPluginDirCaseConflict,
  isCaseInsensitivePlatform,
  resolveDirCaseCollisions,
  PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
  type PluginDirCaseConflict,
} from './pluginDirCaseConflictCore';

/** 已安装插件记录（持久化；installDir 为真实绝对路径） */
export interface InstalledPluginRecord {
  /** 插件 id（清单 id 或目录名） */
  id: string;
  /** 目录名 */
  dirName: string;
  /** 插件名 */
  pluginName: string;
  /** 展示名（与插件名一致） */
  displayName: string;
  /** 市场名（本地安装为 null） */
  marketplaceName: string | null;
  /** 安装域 */
  scope: 'user' | 'project';
  /** 真实安装目录（绝对路径） */
  installDir: string;
  /** 启用状态 */
  enabled: boolean;
  /** 版本 */
  version: string | null;
  /** 描述 */
  description: string | null;
  /** 来源（市场安装或本地目录直装） */
  sourceKind: 'marketplace' | 'local';
  /** 组合激活失败原因（面板展示用；仅运行时注入，不写入安装元数据） */
  activationError?: string;
}

/** 市场清单插件视图（面板消费；installs 关联真实安装记录） */
export interface MarketplacePluginViewWithInstalls {
  /** 插件名 */
  name: string;
  /** 描述 */
  description: string | null;
  /** 版本 */
  version: string | null;
  /** 分类 */
  category: string | null;
  /** 标签 */
  tags: string[];
  /** 来源类型（relative/github/git/git-subdir/url/npm/pip/unknown） */
  sourceKind: string;
  /** 已安装记录回显 */
  installs: Array<{ scope: 'user' | 'project'; installDir: string; enabled: boolean; version: string | null }>;
}

/** 市场视图（面板消费） */
export interface MarketplaceViewWithPlugins {
  /** 市场名 */
  name: string;
  /** 描述 */
  description: string | null;
  /** 源类型 */
  sourceKind: 'github' | 'git' | 'url' | 'directory' | 'file';
  /** 源展示标签 */
  sourceLabel: string;
  /** 内容位置 */
  installLocation: string;
  /** 清单路径 */
  manifestPath: string;
  /** 插件数 */
  pluginCount: number;
  /** 是否本地源 */
  isLocal: boolean;
  /** 是否可刷新 */
  canRefresh: boolean;
  /** 插件视图列表 */
  plugins: MarketplacePluginViewWithInstalls[];
  /** 错误信息（正常为 null） */
  error: string | null;
}

/** 插件目录大小写冲突视图（面板消费；含冲突所在插件根与域） */
export interface PluginDirCaseConflictView extends PluginDirCaseConflict {
  /** 冲突所在插件根 */
  root: string;
  /** 安装域 */
  scope: 'user' | 'project';
}

/** 插件存储快照 */
interface PluginStoreSnapshot {
  /** 已安装记录（启停偏好持久化） */
  installed: InstalledPluginRecord[];
  /** 一期旧市场记录（惰性迁移到 marketplaceStore 后清空） */
  marketplaces: LegacyMarketplaceRecord[];
  /** 用户插件根目录（空串 = 使用默认） */
  userPluginsRoot: string;
  /** 项目插件根索引（卸载前汇总各项目 registry 的引用保护数据源） */
  projectRoots: string[];
}

/** 默认用户插件根（userData/yuna-plugins） */
const getDefaultUserPluginsRoot = (): string => path.join(app.getPath('userData'), 'yuna-plugins');

/** 插件存储（electron-store 单键） */
const pluginStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-plugins',
});

/** 读取快照（缺省兜底） */
function readSnapshot(): PluginStoreSnapshot {
  const raw = pluginStore.get(StoreStorageKey.IdeYunaPluginStore) as Partial<PluginStoreSnapshot> | undefined;
  return {
    installed: Array.isArray(raw?.installed) ? raw.installed : [],
    marketplaces: Array.isArray(raw?.marketplaces) ? raw.marketplaces : [],
    userPluginsRoot: typeof raw?.userPluginsRoot === 'string' ? raw.userPluginsRoot : '',
    projectRoots: Array.isArray(raw?.projectRoots)
      ? raw.projectRoots.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [],
  };
}

/** 写入快照 */
function writeSnapshot(snapshot: PluginStoreSnapshot): void {
  pluginStore.set(StoreStorageKey.IdeYunaPluginStore, snapshot as unknown as Record<string, unknown>);
}

/** 读取插件 MCP overrides */
export function readPluginMcpOverrides(): PluginMcpOverridesMap {
  const raw = pluginStore.get(StoreStorageKey.IdeYunaPluginMcpOverrides) as PluginMcpOverridesMap | undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw;
}

/** 写入单条插件 MCP override（字段值传 null 表示清除该字段） */
export function setPluginMcpOverride(serverId: string, override: PluginMcpOverride | null): void {
  const map = readPluginMcpOverrides();
  if (!override || (typeof override.enabled !== 'boolean' && typeof override.autoStart !== 'boolean')) {
    delete map[serverId];
  } else {
    map[serverId] = {
      ...(typeof override.enabled === 'boolean' ? { enabled: override.enabled } : {}),
      ...(typeof override.autoStart === 'boolean' ? { autoStart: override.autoStart } : {}),
    };
  }
  pluginStore.set(StoreStorageKey.IdeYunaPluginMcpOverrides, map as unknown as Record<string, unknown>);
}

/** 读取市场自动更新模式（缺省 notify：启动检查并提示） */
export function getMarketplaceAutoUpdateMode(): MarketplaceAutoUpdateMode {
  const raw = pluginStore.get(StoreStorageKey.IdeYunaPluginAutoUpdate);
  return raw === 'off' || raw === 'auto' ? raw : 'notify';
}

/** 写入市场自动更新模式 */
export function setMarketplaceAutoUpdateMode(mode: MarketplaceAutoUpdateMode): void {
  pluginStore.set(StoreStorageKey.IdeYunaPluginAutoUpdate, mode);
}

/** 最近一次自动更新执行状态（无记录返回 null） */
let lastMarketplaceAutoUpdateStatus: {
  /** 执行模式 */
  mode: MarketplaceAutoUpdateMode;
  /** 完成时间 */
  checkedAt: number;
  /** 探测到的更新 */
  updates: MarketplaceUpdateRow[];
  /** 已升级条目 */
  upgraded: MarketplaceUpdateRow[];
  /** 失败条数 */
  failedCount: number;
} | null = null;

/** 读取最近一次自动更新状态 */
export function getMarketplaceAutoUpdateStatus(): typeof lastMarketplaceAutoUpdateStatus {
  return lastMarketplaceAutoUpdateStatus;
}

/** 用户插件根（自定义优先，回落默认） */
export function getUserPluginsRoot(): string {
  const snapshot = readSnapshot();
  return snapshot.userPluginsRoot || getDefaultUserPluginsRoot();
}

/** 用户插件根是否被自定义 */
export function isUserPluginsRootCustomized(): boolean {
  return readSnapshot().userPluginsRoot !== '';
}

/** 读取项目插件根索引（绝对路径；空白条目已过滤） */
export function readIndexedProjectPluginRoots(): string[] {
  return readSnapshot().projectRoots.map((root) => path.resolve(root));
}

/**
 * 登记项目插件根（幂等）。
 * 卸载前汇总各项目 registry 时以该索引为数据源。
 * @param root 项目插件根（工作区 .yuna/plugins）
 */
export function registerProjectPluginRoot(root: string): void {
  const resolved = path.resolve(root);
  const snapshot = readSnapshot();
  if (snapshot.projectRoots.some((item) => path.resolve(item) === resolved)) {
    return;
  }
  snapshot.projectRoots = [...snapshot.projectRoots, resolved];
  writeSnapshot(snapshot);
  refreshPluginFsWatcherRoots();
}

/** registry 扫描结果（missing 表示根目录已不存在，可安全剔除索引） */
interface RegistryScanResult {
  /** 引用快照 */
  snapshot: PluginRegistrySnapshot;
  /** 根目录是否已不存在 */
  missing: boolean;
}

/**
 * 扫描单个 registry 根（排除待删目录；不可读标记保留）。
 * @param root registry 根
 * @param excludeDir 本次待删目录
 * @returns 扫描结果
 */
async function scanRegistryRoot(root: string, excludeDir: string): Promise<RegistryScanResult> {
  const resolvedRoot = path.resolve(root);
  const resolvedExclude = path.resolve(excludeDir);
  try {
    const entries = await fs.readdir(resolvedRoot, { withFileTypes: true });
    const dirs = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(resolvedRoot, entry.name))
      .filter((dir) => path.resolve(dir) !== resolvedExclude);
    return { snapshot: { root: resolvedRoot, dirs, unreadable: false }, missing: false };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return { snapshot: { root: resolvedRoot, dirs: [], unreadable: false }, missing: true };
    }
    return { snapshot: { root: resolvedRoot, dirs: [], unreadable: true }, missing: false };
  }
}

/**
 * 读取项目插件根（工作区 .yuna/plugins；无工作区返回 null）
 * @param yunaWinId 调用窗口 id：提供时按该窗口的工作区解析（多窗口各自项目插件互不影响）；
 *                  缺省回落全局「上次工作区」（Provider/后台任务等无窗口上下文的调用）
 */
export async function getProjectPluginsRoot(yunaWinId?: string): Promise<string | null> {
  // info 动态 import 规避循环依赖（workspaceRpc → ideChatService ↔ plugin 域无环，此处动态取工作区）
  try {
    const { readIdeWorkspaceRoot, readIdeRootForWindow } = (await import(
      '../../../nodeServer/server/ideAsync/workspaceRpc'
    )) as {
      readIdeWorkspaceRoot: () => string | null;
      readIdeRootForWindow: (winId?: string) => string | null;
    };
    const root = yunaWinId ? readIdeRootForWindow(yunaWinId) : readIdeWorkspaceRoot();
    return root ? path.join(root, '.yuna', 'plugins') : null;
  } catch {
    return null;
  }
}

/** 启动插件目录文件监听（IDE 窗口创建时调用；幂等） */
export function startPluginFsWatcher(): void {
  // info 默认关闭安装态目录监听：插件代码变更不再自动整插件重启，仅显式启停/重载生效
  if (!isPluginDevHmrEnabled()) {
    return;
  }
  ensurePluginFsWatcherStarted();
}

// info 注入插件目录监听根提供者与扫描缓存失效回调（避免监听模块反向依赖本服务）
configurePluginFsWatcherProviders({
  getUserRoot: () => getUserPluginsRoot(),
  getProjectRoots: () => readIndexedProjectPluginRoots(),
  invalidateScanCache: () => invalidatePluginScanCache(),
});

// info 注册运行态/安装 Provider（本服务是 roots 与 overrides 的权威来源）
configurePluginRuntimeProviders({
  getUserRoot: () => getUserPluginsRoot(),
  getOverrides: () => readPluginMcpOverrides(),
});
configurePluginInstallProviders({
  getUserRoot: () => getUserPluginsRoot(),
  getProjectRoot: () => getProjectPluginsRoot(),
});
// info 插件钩子接入工作区钩子服务（事件与审批走同一套 hooksService 链路）
configurePluginHookEntriesProvider((workspaceRoot) => toHookConfigEntries(workspaceRoot));
// info 插件 MCP 工具委派到真实 MCP 客户端（server 未连接时由 runtime 明确报错）
configurePluginMcpToolDelegate(async ({ server, tool, args }) => {
  const result = await McpClientRuntime.callTool(server, tool, args);
  return result.content;
});
// info 安装任务接入真实安装管线（市场安装带阶段/取消；本地目录直装复用同一任务表）
configurePluginInstallJobProviders({
  runner: async (params, ctx) => {
    // info 构建放行由任务层挂起：确认卡经 RPC 回应后任务继续
    const askBuildApproval: PluginBuildApprovalAsker = (ask) => ctx.requestBuildApproval(ask);
    if (params.marketplaceName) {
      const result = await installFromMarketplace({
        marketplaceName: params.marketplaceName,
        pluginName: params.pluginName,
        scope: params.scope,
        workspaceRoot: params.workspaceRoot ?? null,
        ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
        ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
        signal: ctx.signal,
        onStage: ctx.onPhase,
        askBuildApproval,
      });
      if (!result.ok) {
        throw new Error(result.error ?? 'plugin-install-failed');
      }
      return;
    }
    const result = await installPluginFromSourceInput({
      sourceInput: params.pluginName,
      scope: params.scope,
      ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
      ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
      askBuildApproval,
      signal: ctx.signal,
      onStage: ctx.onPhase,
    });
    if (!result.ok) {
      throw new Error(result.error ?? 'plugin-install-failed');
    }
  },
  hasPreviousInstall: async (params) => {
    if (params.marketplaceName) {
      const installed = await scanInstalledPlugins(params.yunaWinId);
      return installed.some(
        (item) =>
          item.marketplaceName === params.marketplaceName &&
          item.pluginName === params.pluginName &&
          item.scope === params.scope,
      );
    }
    const root =
      params.scope === 'project' ? await getProjectPluginsRoot(params.yunaWinId) : getUserPluginsRoot();
    if (!root) {
      return false;
    }
    try {
      const stat = await fs.stat(path.join(root, path.basename(params.pluginName)));
      return stat.isDirectory();
    } catch {
      return false;
    }
  },
  onSettled: (job) => {
    bumpPluginDiscoveryVersion();
    refreshPluginFsWatcherRoots();
    if (job.status === 'succeeded') {
      // info 安装成功广播面板刷新（多窗口同步），失败/取消由调用窗口自行更新
      void import('../../../routerWin/ide/yunaAppWindow')
        .then((mod) => mod.broadcastToYunaWindows('yuna-shell:pluginsChanged'))
        .catch(() => undefined);
    }
  },
});

/** 插件目录摘要（从共享快照派生，避免重复定位/读取/解析清单） */
interface PluginDirSummary {
  pluginId: string;
  name: string;
  version: string | null;
  description: string | null;
  manifestPath: string;
}

/** 由目录快照构建插件摘要（多形态清单；不可识别返回 null） */
function summaryFromSnapshot(snapshot: PluginDirSnapshot): PluginDirSummary | null {
  // info cordis 插件包（无清单文件）：以 package.json 为声明源
  if (!snapshot.manifestPath) {
    const cordis = snapshot.cordisPackage;
    if (!cordis) {
      return null;
    }
    return {
      pluginId: cordis.name,
      name: cordis.name,
      version: cordis.version,
      description: cordis.description,
      manifestPath: path.join(snapshot.dir, 'package.json'),
    };
  }
  if (!snapshot.rawManifest) {
    return null;
  }
  // info 自有格式走 pluginCore 严格解析（贡献字段语义不同）；双生态走宽松摘要
  if (snapshot.isLegacyManifest) {
    const legacy = snapshot.legacyParsed;
    if (!legacy || !legacy.ok) {
      return null;
    }
    return {
      pluginId: legacy.pluginId,
      name: legacy.name,
      version: legacy.version,
      description: legacy.description,
      manifestPath: snapshot.manifestPath,
    };
  }
  const parsed = snapshot.rawManifest;
  const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : '';
  if (!name) {
    return null;
  }
  return {
    pluginId: name,
    name,
    version: typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version.trim() : null,
    description: typeof parsed.description === 'string' && parsed.description.trim() ? parsed.description.trim() : null,
    manifestPath: snapshot.manifestPath,
  };
}

/** 目录内读取插件摘要（多形态清单；不可识别返回 null） */
function readPluginSummaryFromDir(dirAbs: string): PluginDirSummary | null {
  return summaryFromSnapshot(readPluginDirSnapshotForDiscovery(dirAbs));
}

/** 按目录扫描单个插件（含安装元数据关联；清单不可识别返回 null） */
async function scanPluginAt(dirAbs: string, scope: 'user' | 'project'): Promise<InstalledPluginRecord | null> {
  const snapshot = readPluginDirSnapshotForDiscovery(dirAbs);
  const summary = summaryFromSnapshot(snapshot);
  if (!summary) {
    return null;
  }
  const meta = snapshot.installMeta;
  const pluginName = meta?.pluginName?.trim() || summary.name;
  const marketplaceName = meta?.marketplaceName?.trim() || null;
  return {
    id: summary.pluginId,
    dirName: path.basename(dirAbs),
    pluginName,
    displayName: pluginName,
    marketplaceName,
    scope,
    installDir: dirAbs,
    enabled: meta?.disabled !== true,
    version: meta?.version?.trim() || summary.version,
    description: summary.description,
    sourceKind: marketplaceName ? 'marketplace' : 'local',
  };
}

/** 单根目录扫描结果（记录 + 大小写冲突） */
interface PluginRootScanResult {
  /** 目录内可识别插件 */
  records: InstalledPluginRecord[];
  /** 目录内大小写冲突 */
  conflicts: PluginDirCaseConflict[];
}

/** 扫描某根目录下全部插件目录（大小写等价目录只保留首个并记录冲突） */
async function scanPluginsRoot(rootAbs: string, scope: 'user' | 'project'): Promise<PluginRootScanResult> {
  let entries: Array<{ name: string; isDirectory: boolean }>;
  try {
    entries = (await fs.readdir(rootAbs, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => ({ name: e.name, isDirectory: true }));
  } catch {
    return { records: [], conflicts: [] };
  }
  // info 平台感知解析大小写冲突：不敏感平台保留首个并跳过其余，敏感平台保留全部
  const scan = resolveDirCaseCollisions(entries.map((entry) => entry.name), {
    caseSensitive: !isCaseInsensitivePlatform(),
  });
  const conflicts: PluginDirCaseConflict[] = scan.conflicts.map((group) => ({
    key: group.key,
    names: [group.kept, ...group.skipped],
    suggestionKey: group.suggestionKey,
  }));
  const keptNames = new Set(scan.kept);
  const found: InstalledPluginRecord[] = [];
  for (const entry of entries) {
    // info 仅扫描保留项，避免同名不同大小写并存出现在目录视图
    if (!keptNames.has(entry.name)) {
      continue;
    }
    const record = await scanPluginAt(path.join(rootAbs, entry.name), scope);
    if (record) {
      found.push(record);
    }
  }
  return { records: found, conflicts };
}

/** 单根扫描原始结果（未合并存储启停偏好） */
interface PluginRawScanResult {
  /** 可识别插件记录 */
  records: InstalledPluginRecord[];
  /** 大小写冲突视图 */
  caseConflicts: PluginDirCaseConflictView[];
}

/** 扫描缓存条目 */
interface PluginScanCacheEntry {
  /** 原始扫描结果 */
  result: PluginRawScanResult;
  /** 最后访问序号（LRU 淘汰依据） */
  lastAccess: number;
}

/** 扫描缓存最多保留的窗口/工作区槽位数 */
const MAX_PLUGIN_SCAN_CACHE_ENTRIES = 8;

/** 扫描缓存与在途去重（跨 chunk 共享单例） */
const pluginScanCacheState = getSharedPluginState('PluginManagerService.scanCache', () => ({
  /** 扫描结果缓存（键：发现版本 + 用户根 + 项目根） */
  entries: new Map<string, PluginScanCacheEntry>(),
  /** 同键并发扫描去重表 */
  inflight: new Map<string, Promise<PluginRawScanResult>>(),
  /** 缓存访问序号 */
  accessCounter: 0,
  /** 缓存代次（失效时递增，在途扫描完成后放弃回写） */
  generation: 0,
}));

/** 强制失效插件扫描缓存（下次扫描重新读盘） */
export function invalidatePluginScanCache(): void {
  pluginScanCacheState.generation += 1;
  pluginScanCacheState.entries.clear();
  pluginScanCacheState.inflight.clear();
}

/** 扫描全部插件根并汇总大小写冲突 */
async function scanPluginsRootsWithConflicts(
  yunaWinId?: string,
): Promise<{ installed: InstalledPluginRecord[]; caseConflicts: PluginDirCaseConflictView[] }> {
  const userRoot = getUserPluginsRoot();
  // info 项目插件根按调用窗口解析（多窗口各自工作区的项目插件互不串）
  const projectRoot = await getProjectPluginsRoot(yunaWinId);
  if (projectRoot) {
    // info 扫描即登记项目根：跨项目引用保护依赖这份索引
    registerProjectPluginRoot(projectRoot);
  }
  // info 缓存键：发现版本（安装/卸载/启停 bump）+ 双根路径；不同工作区各自一槽，回切直接命中
  const cacheKey = [
    getPluginDiscoveryVersion(),
    path.resolve(userRoot),
    projectRoot ? path.resolve(projectRoot) : '',
  ].join('|');
  const cached = pluginScanCacheState.entries.get(cacheKey);
  let rawScan: PluginRawScanResult | null = cached ? cached.result : null;
  if (cached) {
    pluginScanCacheState.accessCounter += 1;
    cached.lastAccess = pluginScanCacheState.accessCounter;
  } else {
    const inflight = pluginScanCacheState.inflight.get(cacheKey);
    if (inflight) {
      rawScan = await inflight;
    } else {
      const generation = pluginScanCacheState.generation;
      const build = (async (): Promise<PluginRawScanResult> => {
        const roots: Array<{ root: string; scope: 'user' | 'project' }> = [
          { root: userRoot, scope: 'user' },
        ];
        if (projectRoot) {
          roots.push({ root: projectRoot, scope: 'project' });
        }
        // info 启动扫描时顺带回收上次中断遗留的替换残留（仅真实扫盘时执行）
        for (const item of roots) {
          try {
            cleanupMarketplaceReplacementResidues(item.root);
          } catch {
            // info 残留清扫失败不阻断插件扫描
          }
        }
        const found: InstalledPluginRecord[] = [];
        const caseConflicts: PluginDirCaseConflictView[] = [];
        for (const item of roots) {
          const scan = await scanPluginsRoot(item.root, item.scope);
          found.push(...scan.records);
          for (const conflict of scan.conflicts) {
            caseConflicts.push({ ...conflict, root: item.root, scope: item.scope });
          }
        }
        const result: PluginRawScanResult = { records: found, caseConflicts };
        if (pluginScanCacheState.generation === generation) {
          pluginScanCacheState.accessCounter += 1;
          pluginScanCacheState.entries.set(cacheKey, {
            result,
            lastAccess: pluginScanCacheState.accessCounter,
          });
          // info 有界缓存：超过上限淘汰最久未使用条目
          while (pluginScanCacheState.entries.size > MAX_PLUGIN_SCAN_CACHE_ENTRIES) {
            let oldestKey: string | null = null;
            let oldestAccess = Number.POSITIVE_INFINITY;
            for (const [candidateKey, entry] of pluginScanCacheState.entries) {
              if (entry.lastAccess < oldestAccess) {
                oldestAccess = entry.lastAccess;
                oldestKey = candidateKey;
              }
            }
            if (!oldestKey) {
              break;
            }
            pluginScanCacheState.entries.delete(oldestKey);
          }
        }
        return result;
      })();
      pluginScanCacheState.inflight.set(cacheKey, build);
      try {
        rawScan = await build;
      } finally {
        if (pluginScanCacheState.inflight.get(cacheKey) === build) {
          pluginScanCacheState.inflight.delete(cacheKey);
        }
      }
    }
  }
  if (!rawScan) {
    return { installed: [], caseConflicts: [] };
  }
  // info 合并启停偏好（以 installDir 为键；扫描完成后读取存储，保证在途扫描期间变更偏好即时生效）
  const snapshot = readSnapshot();
  const prefByDir = new Map(snapshot.installed.map((r) => [r.installDir, r]));
  return {
    installed: rawScan.records.map((record) => {
      const prev = prefByDir.get(record.installDir);
      return prev ? { ...record, enabled: prev.enabled } : record;
    }),
    caseConflicts: rawScan.caseConflicts,
  };
}

/**
 * 扫描全部已安装插件（磁盘事实 + 存储启停偏好合并）
 * 磁盘新发现的插件默认启用；存储中已卸载（目录已删）记录自然消失
 */
export async function scanInstalledPlugins(yunaWinId?: string): Promise<InstalledPluginRecord[]> {
  return (await scanPluginsRootsWithConflicts(yunaWinId)).installed;
}

/**
 * 扫描已安装插件并返回目录大小写冲突（面板一次扫描复用）。
 * @param yunaWinId 调用窗口 id
 * @returns 已安装记录与冲突列表
 */
export async function scanInstalledPluginsWithConflicts(
  yunaWinId?: string,
): Promise<{ installed: InstalledPluginRecord[]; caseConflicts: PluginDirCaseConflictView[] }> {
  return scanPluginsRootsWithConflicts(yunaWinId);
}

/**
 * 刷新插件发现（强制重扫磁盘清单，不触发热重载）
 *
 * 失效扫描缓存 + 提升发现版本 + 重扫插件根登记；仅刷新清单数据，
 * 已激活插件不重载（面板头部「刷新」与 AI plugin_manager refresh action 共用入口）。
 *
 * @param yunaWinId 调用窗口 id
 * @returns 重扫后的已安装插件数
 */
export async function refreshPluginDiscovery(yunaWinId?: string): Promise<{ installed: number }> {
  // info 强制重扫：失效缓存后提升发现版本，确保后续扫描/聚合读到新清单
  invalidatePluginScanCache();
  bumpPluginDiscoveryVersion();
  refreshPluginFsWatcherRoots();
  const installed = await scanInstalledPlugins(yunaWinId);
  // info 清单变更广播面板刷新（多窗口同步）：与安装完成同通道，不触发插件重载
  void import('../../../routerWin/ide/yunaAppWindow')
    .then((mod) => mod.broadcastToYunaWindows('yuna-shell:pluginsChanged'))
    .catch(() => undefined);
  return { installed: installed.length };
}

/** 市场记录 → 面板市场视图（含 installs 关联；清单读失败记为错误视图） */
async function marketplaceEntryToView(entry: KnownMarketplaceEntry, installed: InstalledPluginRecord[]): Promise<MarketplaceViewWithPlugins> {
  const isLocal = entry.source.kind === 'directory' || entry.source.kind === 'file';
  const sourceLabel = sourceLabelOfMarketplace(entry.source);
  const base = {
    name: entry.name,
    sourceKind: entry.source.kind,
    sourceLabel,
    installLocation: entry.installLocation,
    manifestPath: entry.manifestPath,
    isLocal,
    canRefresh: true,
  } as const;
  try {
    const snapshot = await loadMarketplaceCatalogSnapshot(entry.manifestPath);
    if (snapshot.error) {
      throw new Error(snapshot.error);
    }
    const pluginViews = snapshot.entries
      .map((item) =>
        pluginViewFromEntry(item as Parameters<typeof pluginViewFromEntry>[0], installed, entry.name),
      )
      .filter((view): view is NonNullable<typeof view> => view != null)
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      ...base,
      description: snapshot.description,
      pluginCount: pluginViews.length,
      plugins: pluginViews,
      error: null,
    };
  } catch {
    return {
      ...base,
      description: null,
      pluginCount: 0,
      plugins: [],
      error: 'marketplace-manifest-unreadable',
    };
  }
}

/**
 * 构建市场视图列表（installs 关联真实安装记录；旧快照惰性迁移）。
 * @param yunaWinId 调用窗口 id
 * @param installedRecords 已扫描的安装记录（面板一次扫描后复用，避免重复扫盘）
 */
export async function listMarketplaces(
  yunaWinId?: string,
  installedRecords?: InstalledPluginRecord[],
): Promise<MarketplaceViewWithPlugins[]> {
  // info 一期旧快照（本地目录市场）首次访问时迁移到 known-marketplaces 存储
  const snapshot = readSnapshot();
  if (snapshot.marketplaces.length > 0) {
    const migrated = migrateLegacyMarketplaces(snapshot.marketplaces);
    if (migrated > 0) {
      snapshot.marketplaces = [];
      writeSnapshot(snapshot);
    }
  }
  const installed = installedRecords ?? (await scanInstalledPlugins(yunaWinId));
  const entries = Object.values(loadKnownMarketplaces()).sort((a, b) => a.name.localeCompare(b.name));
  const views: MarketplaceViewWithPlugins[] = [];
  for (const entry of entries) {
    views.push(await marketplaceEntryToView(entry, installed));
  }
  return views;
}

/**
 * 构建运行态（委托 pluginRuntimeService：双生态清单 + skills/commands/agents/MCP 贡献 + 三键缓存）
 * @param workspaceRoot 工作区根（缺省时动态读取 IDE 当前工作区）
 */
export async function buildPluginRuntimeState(workspaceRoot?: string | null): Promise<PluginRuntimeState> {
  let ws = workspaceRoot;
  if (ws === undefined) {
    const projectRoot = await getProjectPluginsRoot();
    ws = projectRoot ? path.dirname(path.dirname(projectRoot)) : null;
  }
  const state = await getPluginRuntimeState(ws);
  // info 运行态读取即同步激活集合：启用插件注册贡献（只补不删——读取是只读查询，
  //      不能因某窗口局部投影或瞬时扫描缺失卸载用户插件；停用/卸载由显式生命周期操作负责）
  const sync = syncPluginActivations(
    state.plugins.map((plugin) => ({ installDir: plugin.installDir, scope: plugin.scope })),
    { workspaceRoot: ws ?? null, deactivateMissing: false },
  );
  if (sync.failures.length > 0) {
    aiLogger.warn(
      `[ide-plugin] 插件激活失败已隔离: ${sync.failures.map((item) => `${item.installDir}(${item.error})`).join('；')}`,
    );
  }
  return state;
}

/** 本地目录安装入参（信任选项可选） */
export interface InstallPluginFromDirectoryParams {
  /** 源目录 */
  sourceDir: string;
  /** 安装域 */
  scope?: 'user' | 'project';
  /** 调用窗口 id */
  yunaWinId?: string;
  /** 用户已确认未信任签名来源 */
  allowUntrusted?: boolean;
  /** 可信公钥（缺省读取资源内置列表） */
  trustedKeys?: readonly PluginTrustedKey[];
  /** 是否强制要求签名 */
  requireSignature?: boolean;
  /** 来源是否为已发布预构建包（npm tarball 或 DSH node_modules 安装产物，跳过 prepare） */
  prebuiltPackage?: boolean;
  /** 构建放行询问通道（缺失时含构建脚本的插件按拒绝处理） */
  askBuildApproval?: PluginBuildApprovalAsker;
}

/**
 * 本地目录安装（复制目录到指定域插件根 + 完整性校验 + 写安装元数据）
 * scope=user（默认）落用户根；scope=project 落工作区 .yuna/plugins，无工作区报 project-scope-requires-workspace
 */
export function installPluginFromDirectoryWithTrust(
  params: InstallPluginFromDirectoryParams,
): Promise<{ ok: boolean; error?: string }> {
  return enqueueCordisSync('install-local-plugin', () => installPluginFromDirectoryWithTrustUnsafe(params));
}

/** 本地目录安装在生命周期队列内的串行实现 */
async function installPluginFromDirectoryWithTrustUnsafe(
  params: InstallPluginFromDirectoryParams,
): Promise<{ ok: boolean; error?: string }> {
  const sourceDir = params.sourceDir;
  const scope = params.scope ?? 'user';
  const summary = readPluginSummaryFromDir(sourceDir);
  if (!summary) {
    return { ok: false, error: 'manifest-not-found' };
  }
  // info 解析目标根：project 域取调用窗口的工作区插件根（可能为 null），user 域取用户插件根
  const targetRoot =
    scope === 'project' ? await getProjectPluginsRoot(params.yunaWinId) : getUserPluginsRoot();
  if (!targetRoot) {
    return { ok: false, error: 'project-scope-requires-workspace' };
  }
  // info 安装目录名取清单插件名（dsh 原生语义：目录名=包名，不同插件不互相覆盖）；
  // info 清单名缺失时回退源目录名（本地目录直装的合理缺省）
  const installDirName = sanitizeSlug(summary.name) || sanitizeSlug(path.basename(sourceDir));
  const desiredDirName = installDirName;
  // info Windows 下拒绝大小写等价目录：避免 Foo/foo 落到同一安装目录
  if (process.platform === 'win32') {
    let existingNames: string[] = [];
    try {
      existingNames = (await fs.readdir(targetRoot, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      existingNames = [];
    }
    const matched = findPluginDirCaseMatch(existingNames, desiredDirName);
    if (matched && matched !== desiredDirName) {
      return {
        ok: false,
        error: formatPluginDirCaseConflict({
          key: desiredDirName.toLowerCase(),
          names: [matched, desiredDirName],
          suggestionKey: PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
        }),
      };
    }
  }
  const targetDir = path.join(targetRoot, desiredDirName);
  // info 重装沿用原停用状态（与市场升级一致）
  const wasDisabled = readYunaPluginInstallMetaSync(targetDir)?.disabled === true;
  let pausedActive = false;
  // info 完整性校验在提交前执行：失败只丢弃新副本，旧安装保持原样
  const trustedKeys = params.trustedKeys ?? loadTrustedPluginKeys();
  const verifiedResults: PluginIntegrityResult[] = [];
  const validateStaged = async (dir: string): Promise<void> => {
    const result = verifyPluginPackageIntegrity({
      pluginDir: dir,
      identity: readPluginIdentityForIntegrity(dir),
      trustedKeys,
      ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
      ...(params.requireSignature === true ? { requireSignature: true } : {}),
    });
    if (!result.ok) {
      throw new Error(result.errorCode ?? 'plugin-integrity-failed');
    }
    // info 添加期兼容性校验放在完整性校验之后：读取插件入口会执行其模块代码，
    // info 必须先确认包内容可信再求值，否则等于让未校验代码在宿主进程内运行
    const incompatible = resolveInstallCompatibilityError(dir);
    if (incompatible) {
      throw new Error(incompatible);
    }
    // info 构建门控同样在完整性校验之后：脚本来自包内容，必须先可信再执行
    await runPluginBuildGate({
      pluginDir: dir,
      pluginName: summary.name,
      marketplaceName: null,
      ...(params.prebuiltPackage === true ? { prebuiltPackage: true } : {}),
      ...(params.askBuildApproval ? { askBuildApproval: params.askBuildApproval } : {}),
    });
    verifiedResults.push(result);
  };
  let replacement: RetainedDirectoryReplacement | undefined;
  try {
    // info 升级重装按原子替换落位：新版本丢弃的技能目录/文件不残留在旧安装目录
    // info 覆盖前先停用旧运行时并等待卸载收敛，避免活跃插件在文件替换中被自动监听命中
    pausedActive = await pausePluginForReplacement(targetDir);
    replacement = await materializeLocalPluginInstallAsync(sourceDir, targetDir, validateStaged);
  } catch (err) {
    if (pausedActive) {
      await resumePluginAfterReplacement(targetDir, scope);
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  try {
    // info 锁定源提交（源目录为 git 仓库时记录，便于复现安装内容）
    // info 读取失败只影响溯源信息，不能影响摘要锁定写入
    const sourceCommit = await readRepositoryHeadCommit(sourceDir).catch(() => null);
    // info 本地直装也写安装元数据（sourceKind=local；市场归属为空）
    try {
      const { writeJsonAtomic, YUNA_PLUGIN_META_FILE } = await import('./pluginFs');
      const verified = verifiedResults[0];
      // info 校验阶段已对落位目录做过完整摘要，直接复用避免同目录重复全量哈希
      const digest = verified?.digest ?? computePluginDigestSync(targetDir);
      const origin = buildPluginOriginMetadata({
        sourceKind: 'local',
        sourceRef: path.resolve(sourceDir),
        sourceCommit,
      });
      writeJsonAtomic(path.join(targetDir, YUNA_PLUGIN_META_FILE), {
        pluginId: summary.pluginId,
        pluginName: summary.name,
        sourceKind: origin.sourceKind,
        sourceRef: origin.sourceRef,
        installedAt: origin.installedAt,
        sourceCommit: origin.sourceCommit ?? undefined,
        disabled: wasDisabled,
        digest,
        ...(verified ? { signatureStatus: verified.signatureStatus } : {}),
        ...(verified?.keyId ? { signatureKeyId: verified.keyId } : {}),
      });
      invalidatePluginDirSnapshot(targetDir);
    } catch {
      // info 元数据写入失败不阻断安装（记录仅影响来源展示）
    }
    // info 项目域安装登记项目根索引（跨项目引用保护数据源）
    if (scope === 'project') {
      registerProjectPluginRoot(targetRoot);
    }
    bumpPluginDiscoveryVersion();
    // info 安装完成即激活贡献（停用插件保持停用；激活失败恢复旧目录与旧插件）
    if (!wasDisabled) {
      const activation = activatePlugin({ installDir: targetDir, scope });
      if (!activation.ok) {
        replacement?.rollback();
        replacement = undefined;
        if (pausedActive) {
          await resumePluginAfterReplacement(targetDir, scope);
        }
        const reason = activation.error ?? 'plugin-activation-failed';
        aiLogger.warn(`[ide-plugin] 本地插件安装后激活失败: ${targetDir}（${reason}）`);
        return { ok: false, error: reason };
      }
      await awaitPluginRuntimeSettledAsync();
    }
    replacement?.commit();
    return { ok: true };
  } catch (err) {
    replacement?.rollback();
    replacement = undefined;
    if (pausedActive) {
      await resumePluginAfterReplacement(targetDir, scope);
    }
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.warn(`[ide-plugin] 本地插件安装提交失败，已恢复旧版本 ${targetDir}: ${message}`);
    return { ok: false, error: message };
  }
}

/** 本地目录安装（默认信任策略的便捷入口） */
export async function installPluginFromDirectory(
  sourceDir: string,
  scope: 'user' | 'project' = 'user',
  yunaWinId?: string,
): Promise<{ ok: boolean; error?: string }> {
  return installPluginFromDirectoryWithTrust({
    sourceDir,
    scope,
    ...(yunaWinId ? { yunaWinId } : {}),
  });
}

/** 直装入参（sourceInput 为 npm 包名 / GitHub 地址 / git 地址 / 本地目录） */
export interface InstallPluginFromSourceInputParams {
  /** 直装源输入 */
  sourceInput: string;
  /** 安装域 */
  scope?: 'user' | 'project';
  /** 调用窗口 id */
  yunaWinId?: string;
  /** 用户已确认未信任签名来源 */
  allowUntrusted?: boolean;
  /** 构建放行询问通道（缺失时含构建脚本的插件按拒绝处理） */
  askBuildApproval?: PluginBuildApprovalAsker;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 阶段回调（复用安装任务 phase 词表；直装产出 resolving/materializing） */
  onStage?: (stage: 'resolving' | 'materializing') => void;
}

/**
 * 直装插件（dsh 原生「粘贴包名 / GitHub 地址」安装语义的统一入口）。
 *
 * 输入归一（parsePluginSourceInput）→ 物化（materializePluginSourceInput）→
 * 复用既有本地目录安装管线：完整性校验、构建门控、dsh 版本闸门、原子替换与
 * 安装元数据全部同一路径，npm/GitHub/git 仅在物化阶段与本地目录分流。
 */
export async function installPluginFromSourceInput(
  params: InstallPluginFromSourceInputParams,
): Promise<{ ok: boolean; error?: string }> {
  params.onStage?.('resolving');
  const source = parsePluginSourceInput(params.sourceInput);
  let staged: { stageDir: string; cleanup: () => void } | null = null;
  try {
    staged = await materializePluginSourceInput(source, { ...(params.signal ? { signal: params.signal } : {}) });
    params.onStage?.('materializing');
    // info npm 发布包与 DSH profile 的 node_modules 安装包都已是预构建发布物；
    //      本地源码 checkout / git 仓库仍走 prepare 审批与源码构建语义。
    const prebuiltPackage =
      source.kind === 'npm' ||
      (source.kind === 'directory' && isInstalledPackageSourceDirectory(source.dir));
    return await installPluginFromDirectoryWithTrust({
      sourceDir: staged.stageDir,
      scope: params.scope,
      ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
      ...(params.allowUntrusted ? { allowUntrusted: params.allowUntrusted } : {}),
      ...(prebuiltPackage ? { prebuiltPackage: true } : {}),
      ...(params.askBuildApproval ? { askBuildApproval: params.askBuildApproval } : {}),
    });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    staged?.cleanup();
  }
}

/** 设置启用状态（存储偏好 + 安装元数据双写 + 运行时激活/注销；失败回滚为停用） */
export async function setPluginEnabled(
  installDir: string,
  enabled: boolean,
  yunaWinId?: string,
): Promise<{ ok: boolean; error?: string }> {
  const resolved = path.resolve(installDir);
  const snapshot = readSnapshot();
  const existing = snapshot.installed.find((r) => path.resolve(r.installDir) === resolved);
  // info 记录回滚基线：已有偏好恢复到原值，新记录直接移除
  const previousEnabled = existing?.enabled;
  // info 作用域按用户/项目根严格判定，根外目录直接拒绝（避免写入任意路径偏好）
  const projectRoot = await getProjectPluginsRoot(yunaWinId);
  const scope = resolvePluginScopeForInstallDir(resolved, {
    userRoot: getUserPluginsRoot(),
    projectRoot,
  });
  if (!scope) {
    return { ok: false, error: 'install-dir-outside-plugins-root' };
  }
  if (existing) {
    existing.enabled = enabled;
  } else {
    // info 磁盘扫描型记录尚无偏好条目：从磁盘扫描结果补一条
    const record = await scanPluginAt(resolved, scope);
    if (record) {
      record.enabled = enabled;
      snapshot.installed.push(record);
    }
  }
  writeSnapshot(snapshot);
  /** 回滚存储偏好到操作前状态 */
  const restorePreference = (): void => {
    const current = readSnapshot();
    if (typeof previousEnabled === 'boolean') {
      const record = current.installed.find((r) => path.resolve(r.installDir) === resolved);
      if (record) {
        record.enabled = previousEnabled;
      }
    } else {
      current.installed = current.installed.filter((r) => path.resolve(r.installDir) !== resolved);
    }
    writeSnapshot(current);
  };
  // info 同步写安装元数据（运行态扫描直接读 meta 判断停用）
  const { setInstalledPluginEnabled } = await import('./pluginInstall');
  try {
    await setInstalledPluginEnabled(resolved, enabled, projectRoot);
  } catch (error) {
    restorePreference();
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (enabled) {
    const activation = activatePlugin({ installDir: resolved, scope });
    if (!activation.ok) {
      // info 激活失败回滚为停用，避免界面显示已启用但贡献不可用
      try {
        await setInstalledPluginEnabled(resolved, false, projectRoot);
      } catch {
        // info 元数据回滚失败不覆盖原始激活错误
      }
      restorePreference();
      return { ok: false, error: activation.error };
    }
  } else {
    deactivatePlugin(resolved);
  }
  await awaitPluginRuntimeSettledAsync();
  invalidatePluginRuntimeCache();
  return { ok: true };
}

/**
 * 热重载插件运行时（重新读取清单贡献，不重启进程）。
 * @param installDir 安装目录
 * @param yunaWinId 调用窗口 id（项目域解析用）
 * @returns 激活结果
 */
export async function reloadPluginRuntime(
  installDir: string,
  yunaWinId?: string,
): Promise<{ ok: boolean; error?: string }> {
  const resolved = path.resolve(installDir);
  const projectRoot = await getProjectPluginsRoot(yunaWinId);
  const scope = resolvePluginScopeForInstallDir(resolved, {
    userRoot: getUserPluginsRoot(),
    projectRoot,
  });
  if (!scope) {
    return { ok: false, error: 'install-dir-outside-plugins-root' };
  }
  const result = reloadPlugin({ installDir: resolved, scope });
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  await awaitPluginRuntimeSettledAsync();
  invalidatePluginRuntimeCache();
  return { ok: true };
}

/** 升级目录版本解析结果 */
type CatalogVersionResolution = { ok: true; version: string | null } | { ok: false; error: string };

/**
 * 解析市场目录中插件当前发布的版本。
 * 本地源按清单版本优先级解析（无版本回落 0.0.0）；远程源未声明版本时未知（null）。
 * @param params 市场名与插件名
 * @returns 版本解析结果
 */
function readMarketplaceCatalogVersion(params: {
  marketplaceName: string;
  pluginName: string;
}): CatalogVersionResolution {
  const entry = loadKnownMarketplaces()[params.marketplaceName];
  if (!entry) {
    return { ok: false, error: 'marketplace-not-found' };
  }
  const loaded = loadMarketplaceManifestFile(entry.manifestPath);
  if (!loaded) {
    return { ok: false, error: 'marketplace-manifest-unreadable' };
  }
  const item = loaded.plugins.find(
    (plugin) => typeof plugin?.name === 'string' && String(plugin.name).trim() === params.pluginName,
  );
  if (!item) {
    return { ok: false, error: 'plugin-not-in-marketplace' };
  }
  // info 预览与真实安装共用目录版本解析，避免清单版本被条目版本掩盖
  const resolved = resolveCatalogVersionForEntry({
    manifestPath: entry.manifestPath,
    manifest: loaded.manifest,
    entry: item,
  });
  return { ok: true, version: resolved.version };
}

/** 已安装引用筛选（按市场名 + 插件名） */
function installedRefsForPlugin(
  installed: InstalledPluginRecord[],
  params: { marketplaceName: string; pluginName: string },
): InstalledPluginRef[] {
  return installed
    .filter((item) => item.marketplaceName === params.marketplaceName && item.pluginName === params.pluginName)
    .map((item) => ({ scope: item.scope, version: item.version }));
}

/**
 * 升级预览（不落盘）：与真实升级共用作用域解析与版本变更分类。
 * @param params 市场名 / 插件名 / 指定域 / 是否跨域
 * @returns 预览行或错误码
 */
export async function previewPluginUpgrade(params: {
  marketplaceName: string;
  pluginName: string;
  scope?: 'user' | 'project';
  across?: boolean;
  workspaceRoot?: string | null;
  yunaWinId?: string;
}): Promise<{ ok: true; rows: UpgradePreviewRow[] } | { ok: false; error: string }> {
  const catalog = readMarketplaceCatalogVersion(params);
  if (!catalog.ok) {
    return catalog;
  }
  const installed = await scanInstalledPlugins(params.yunaWinId);
  // info 预览与自动更新共用市场来源信任判定，未受信任来源在行上给出稳定原因
  const marketplaceEntry = loadKnownMarketplaces()[params.marketplaceName];
  const trustedSource = marketplaceEntry
    ? evaluateMarketplaceSourceTrust({ registered: true, source: marketplaceEntry.source }).trusted
    : false;
  const preview = buildUpgradePreviewRows({
    installs: installedRefsForPlugin(installed, params),
    catalogVersion: catalog.version,
    ...(params.scope ? { scope: params.scope } : {}),
    across: params.across === true,
    trustedSource,
  });
  if (!preview.ok) {
    return preview;
  }
  // info dry-run 与真实升级共用源解析判定：逐个目标域校验清单条目，不复制、不克隆、不写盘
  const workspaceRoot = params.workspaceRoot ?? null;
  try {
    for (const row of preview.rows) {
      await validateMarketplacePluginInstall({
        marketplaceName: params.marketplaceName,
        pluginName: params.pluginName,
        scope: row.scope,
        workspaceRoot,
      });
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  return preview;
}

/**
 * 真实升级（按市场目录最新版本重装覆盖；跨域时逐域升级）。
 * @param params 市场名 / 插件名 / 指定域 / 是否跨域 / 工作区根
 * @returns 升级结果（最后落位目录）
 */
export async function upgradeMarketplacePlugin(params: {
  marketplaceName: string;
  pluginName: string;
  scope?: 'user' | 'project';
  across?: boolean;
  workspaceRoot: string | null;
  yunaWinId?: string;
  allowUntrusted?: boolean;
  trustedKeys?: readonly PluginTrustedKey[];
}): Promise<{ ok: boolean; error?: string; installDir?: string }> {
  const installed = await scanInstalledPlugins(params.yunaWinId);
  const resolved = resolveUpgradeScopes({
    installs: installedRefsForPlugin(installed, params),
    ...(params.scope ? { scope: params.scope } : {}),
    across: params.across === true,
  });
  if (!resolved.ok) {
    return { ok: false, error: resolved.error };
  }
  let installDir: string | undefined;
  for (const scope of resolved.scopes) {
    const result = await installFromMarketplace({
      marketplaceName: params.marketplaceName,
      pluginName: params.pluginName,
      scope,
      workspaceRoot: params.workspaceRoot,
      ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
      ...(params.trustedKeys ? { trustedKeys: params.trustedKeys } : {}),
    });
    if (!result.ok) {
      return result;
    }
    installDir = result.installDir;
  }
  return { ok: true, ...(installDir ? { installDir } : {}) };
}

/**
 * 卸载插件（删除目录 + 清除记录 + 缓存失效）。
 * 删除前汇总用户/各项目 registry：仍被引用或 registry 不可读时保留目录，仅清本域记录。
 * dryRun 只做同样的校验与引用判定，不写存储、不删目录。
 * @param installDir 待卸载安装目录
 * @param options dryRun 预览开关
 * @returns 卸载结果（kept 表示因引用保护未物理删除）
 */
export function uninstallPlugin(
  installDir: string,
  options: { dryRun?: boolean } = {},
): Promise<{
  ok: boolean;
  error?: string;
  kept?: boolean;
  reason?: 'referenced-by-other-registry' | 'registry-unreadable';
  dryRun?: boolean;
  wouldDelete?: boolean;
}> {
  return enqueueCordisSync('uninstall-plugin', () => uninstallPluginUnsafe(installDir, options));
}

/** 插件卸载在生命周期队列内的串行实现 */
async function uninstallPluginUnsafe(
  installDir: string,
  options: { dryRun?: boolean } = {},
): Promise<{
  ok: boolean;
  error?: string;
  kept?: boolean;
  reason?: 'referenced-by-other-registry' | 'registry-unreadable';
  dryRun?: boolean;
  wouldDelete?: boolean;
}> {
  const resolved = path.resolve(installDir);
  const snapshot = readSnapshot();
  // info 汇总 registry：用户根 + 索引项目根 + 当前窗口项目根（去重）
  const projectRoots = new Set(snapshot.projectRoots.map((root) => path.resolve(root)));
  const currentProjectRoot = await getProjectPluginsRoot();
  if (currentProjectRoot) {
    projectRoots.add(path.resolve(currentProjectRoot));
  }
  const indexedRoots = [...projectRoots];
  const scans: RegistryScanResult[] = [await scanRegistryRoot(getUserPluginsRoot(), resolved)];
  for (const root of indexedRoots) {
    scans.push(await scanRegistryRoot(root, resolved));
  }
  const decision = resolveUninstallDeletion({
    installDir: resolved,
    snapshots: scans.map((scan) => scan.snapshot),
  });
  // info dry-run 只报告判定结果，不改目录/存储/索引
  if (options.dryRun === true) {
    return decision.delete
      ? { ok: true, dryRun: true, wouldDelete: true }
      : { ok: true, dryRun: true, wouldDelete: false, kept: true, ...(decision.reason ? { reason: decision.reason } : {}) };
  }
  // info 已消失的项目根剔除索引；保留仍可读的根
  const liveRoots = indexedRoots.filter((_root, index) => !scans[index + 1].missing);
  const indexChanged =
    liveRoots.length !== snapshot.projectRoots.length ||
    snapshot.projectRoots.some((root, index) => path.resolve(root) !== liveRoots[index]);
  if (indexChanged) {
    snapshot.projectRoots = liveRoots;
  }
  // info 先取目标记录（pluginName 供豁免撤销），再从快照摘除本域记录
  // info 快照 installed 仅存启停偏好记录：新装插件（未启停过）无记录，回退目录扫描取身份
  let targetRecord = snapshot.installed.find((record) => path.resolve(record.installDir) === resolved);
  if (!targetRecord) {
    try {
      targetRecord = ((await scanPluginAt(resolved, 'user')) ?? (await scanPluginAt(resolved, 'project'))) ?? undefined;
    } catch {
      // info 目录扫描失败不阻断卸载；豁免撤销留待手动清理
    }
  }
  snapshot.installed = snapshot.installed.filter((record) => path.resolve(record.installDir) !== resolved);
  if (!decision.delete) {
    writeSnapshot(snapshot);
    bumpPluginDiscoveryVersion();
    return { ok: true, kept: true, ...(decision.reason ? { reason: decision.reason } : {}) };
  }
  // info 记录先解除；物理删除失败只告警，不把已完成的卸载回退成失败
  writeSnapshot(snapshot);
  // info 删除前先注销运行时贡献，避免残留设置/命令指向已删除目录
  deactivatePlugin(resolved);
  await awaitPluginRuntimeSettledAsync();
  // info 真正卸载时清理该插件持久化配置与 schema 登记（停用/启用不影响配置）
  clearPluginConfig(resolved);
  // info 依赖残留回收（官方语义：逐步停止、失败不阻断）：先摘依赖键并 reconcile 根，再删目录
  const siblingDirs = snapshot.installed
    .map((record) => record.installDir)
    .filter((dir) => path.resolve(dir) !== resolved && path.dirname(path.resolve(dir)) === path.dirname(resolved));
  try {
    await evictPluginDependencies(resolved, siblingDirs);
  } catch (err) {
    aiLogger.warn(
      `[ide-plugin] 依赖残留回收失败（不阻断卸载）: ${err instanceof Error ? err.message : String(err)}`,
      { path: resolved },
    );
  }
  try {
    await fs.rm(resolved, { recursive: true, force: true });
  } catch (err) {
    aiLogger.warn(
      `[ide-plugin] 插件目录删除失败，已解除安装记录: ${err instanceof Error ? err.message : String(err)}`,
      { path: resolved },
    );
  }
  // info 版本豁免随卸载显式撤销（官方 compatibility.json 语义；重装同版本需重新确认）
  if (targetRecord?.pluginName) {
    removeDshVersionExemptionsByPackage(targetRecord.pluginName);
  }
  bumpPluginDiscoveryVersion();
  return { ok: true };
}

/** 添加本地目录市场（委托 marketplaceStore 的 directory 源） */
export async function addLocalMarketplace(inputPath: string): Promise<{ ok: boolean; error?: string; name?: string }> {
  try {
    const r = await addLocalDirectoryMarketplace(inputPath);
    return { ok: true, name: r.name };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/not found/i.test(message)) {
      return { ok: false, error: 'marketplace-manifest-not-found' };
    }
    if (/not a JSON object|missing a valid/i.test(message)) {
      return { ok: false, error: 'marketplace-manifest-invalid' };
    }
    return { ok: false, error: message };
  }
}

/** 市场安装（委托 pluginInstall：清单 source 驱动 + 元数据合成） */
export function installFromMarketplace(params: {
  marketplaceName: string;
  pluginName: string;
  scope: 'user' | 'project';
  workspaceRoot: string | null;
  allowUntrusted?: boolean;
  trustedKeys?: readonly PluginTrustedKey[];
  requireSignature?: boolean;
  onStage?: (stage: PluginInstallStage) => void;
  signal?: AbortSignal;
  askBuildApproval?: PluginBuildApprovalAsker;
}): Promise<{ ok: boolean; error?: string; installDir?: string }> {
  return enqueueCordisSync('install-marketplace-plugin', () => installFromMarketplaceUnsafe(params));
}

/** 市场安装在生命周期队列内的串行实现 */
async function installFromMarketplaceUnsafe(params: {
  marketplaceName: string;
  pluginName: string;
  scope: 'user' | 'project';
  workspaceRoot: string | null;
  allowUntrusted?: boolean;
  trustedKeys?: readonly PluginTrustedKey[];
  requireSignature?: boolean;
  onStage?: (stage: PluginInstallStage) => void;
  signal?: AbortSignal;
  askBuildApproval?: PluginBuildApprovalAsker;
}): Promise<{ ok: boolean; error?: string; installDir?: string }> {
  let installed: MarketplacePluginInstallResult | undefined;
  try {
    const r = await installMarketplacePlugin({
      marketplaceName: params.marketplaceName,
      pluginName: params.pluginName,
      scope: params.scope,
      workspaceRoot: params.workspaceRoot,
      ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
      ...(params.trustedKeys ? { trustedKeys: params.trustedKeys } : {}),
      ...(params.requireSignature === true ? { requireSignature: true } : {}),
      ...(params.onStage ? { onStage: params.onStage } : {}),
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.askBuildApproval ? { askBuildApproval: params.askBuildApproval } : {}),
      retainReplacement: true,
    });
    installed = r;
    // info 项目域安装登记项目根索引（跨项目引用保护数据源）
    if (params.scope === 'project') {
      registerProjectPluginRoot(path.dirname(r.installDir));
    }
    // info 市场安装完成后立即激活贡献（停用插件保持停用；失败隔离到单个插件）
    if (!r.disabled) {
      const activation = activatePlugin({ installDir: r.installDir, scope: params.scope });
      if (!activation.ok) {
        r.replacement?.rollback();
        if (r.previousActive) {
          await resumePluginAfterReplacement(r.installDir, params.scope);
        }
        const reason = activation.error ?? 'plugin-activation-failed';
        aiLogger.warn(`[ide-plugin] 市场插件安装后激活失败: ${r.installDir}（${reason}）`);
        return { ok: false, error: reason };
      } else {
        await awaitPluginRuntimeSettledAsync();
      }
    }
    r.replacement?.commit();
    installed = undefined;
    return { ok: true, installDir: r.installDir };
  } catch (err) {
    if (installed) {
      try {
        installed.replacement?.rollback();
      } catch (rollbackError) {
        aiLogger.warn(
          `[ide-plugin] 市场插件安装回滚旧目录失败 ${installed.installDir}: ${
            rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
          }`,
        );
      }
      if (installed.previousActive) {
        await resumePluginAfterReplacement(installed.installDir, params.scope);
      }
      installed = undefined;
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 移除市场（远程源同步清理托管缓存路径） */
export async function removeMarketplace(name: string): Promise<boolean> {
  return removeMarketplaceByName(name);
}

/** 设置用户插件根目录（reset=true 回落默认；变更后缓存失效） */
export function setUserPluginsRoot(dir: string | null): void {
  const snapshot = readSnapshot();
  snapshot.userPluginsRoot = dir ?? '';
  writeSnapshot(snapshot);
  bumpPluginDiscoveryVersion();
  refreshPluginFsWatcherRoots();
}

/** 清空插件存储（IDE 数据目录重置用：已安装/市场/自定义根一并复位） */
export function clearIdePluginStore(): void {
  pluginStore.delete(StoreStorageKey.IdeYunaPluginStore);
  pluginStore.delete(StoreStorageKey.IdeYunaPluginMcpOverrides);
  // info 重置存储时同步清空运行时激活与扫描缓存，避免残留贡献
  clearPluginRuntimeActivations();
  invalidatePluginRuntimeCache();
  invalidatePluginScanCache();
  invalidateMarketplaceCatalogCache();
  bumpPluginDiscoveryVersion();
  refreshPluginFsWatcherRoots();
}

/**
 * 刷新全部市场（本地源重定位清单；远程源重新物化）
 * 名称变更时迁移记录并重建已安装插件的 meta 关联；返回市场数
 */
export async function refreshMarketplaces(): Promise<number> {
  const { names, renamed } = await refreshAllMarketplaces();
  // info 名称变更时把已安装插件 meta 的 marketplaceName 指向新名（installs 关联重建）
  for (const item of renamed) {
    await renameMarketplaceInstallMeta(item.from, item.to);
  }
  return names.length;
}

/** 已安装插件 meta 的市场名迁移（user/project 双域扫描） */
async function renameMarketplaceInstallMeta(fromName: string, toName: string): Promise<void> {
  const { writeJsonAtomic, YUNA_PLUGIN_META_FILE, readYunaPluginInstallMetaSync } = await import('./pluginFs');
  const roots = [getUserPluginsRoot(), await getProjectPluginsRoot()].filter((r): r is string => Boolean(r));
  for (const root of roots) {
    let dirs: string[] = [];
    try {
      dirs = (await fs.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch {
      continue;
    }
    for (const dir of dirs) {
      const pluginDir = path.join(root, dir);
      const meta = readYunaPluginInstallMetaSync(pluginDir);
      if (meta?.marketplaceName === fromName) {
        meta.marketplaceName = toName;
        writeJsonAtomic(path.join(pluginDir, YUNA_PLUGIN_META_FILE), meta);
        invalidatePluginDirSnapshot(pluginDir);
      }
    }
  }
  bumpPluginDiscoveryVersion();
}

/**
 * 刷新超过时效的市场（默认 24 小时；单个市场失败不阻断）。
 * @param options 时效窗口与当前时间（测试注入）
 * @returns 实际刷新数量
 */
export async function refreshStaleMarketplaces(options: { staleMs?: number; now?: number } = {}): Promise<number> {
  const entries = Object.values(loadKnownMarketplaces()).map((entry) => ({
    name: entry.name,
    lastSyncedAt: entry.lastSyncedAt,
  }));
  const names = selectStaleMarketplaceNames(entries, options);
  let refreshed = 0;
  for (const name of names) {
    try {
      await refreshMarketplaceByName(name);
      refreshed += 1;
    } catch {
      // info 单个市场刷新失败保持旧缓存，下次再试
    }
  }
  if (refreshed > 0) {
    bumpPluginDiscoveryVersion();
  }
  return refreshed;
}

/**
 * 列出当前可升级的市场插件（目录显式声明的语义化版本高于已安装版本）。
 * 自动更新守卫在此生效：未声明版本、非法版本、降级与同版本均不会进入列表。
 * @param yunaWinId 调用窗口 id（项目插件根按窗口解析）
 * @returns 升级行（市场 + 插件 + 域 + 版本）
 */
export async function listMarketplaceUpdates(yunaWinId?: string): Promise<MarketplaceUpdateRow[]> {
  const installed = await scanInstalledPlugins(yunaWinId);
  const marketplaces = loadKnownMarketplaces();
  const rows: MarketplaceUpdateRow[] = [];
  const seen = new Set<string>();
  for (const record of installed) {
    if (!record.marketplaceName || !record.version) {
      continue;
    }
    const entry = marketplaces[record.marketplaceName];
    if (!entry) {
      continue;
    }
    const loaded = loadMarketplaceManifestFile(entry.manifestPath);
    if (!loaded) {
      continue;
    }
    const item = loaded.plugins.find(
      (plugin) => typeof plugin?.name === 'string' && String(plugin.name).trim() === record.pluginName,
    );
    if (!item) {
      continue;
    }
    const resolved = resolveCatalogVersionForEntry({
      manifestPath: entry.manifestPath,
      manifest: loaded.manifest,
      entry: item,
    });
    // info 与自动更新共用严格守卫：只接受目录声明过的语义化升级
    const decision = decidePluginAutoUpdate({
      from: record.version,
      to: resolved.version,
      targetDeclared: resolved.declared,
    });
    if (decision.action !== 'upgrade') {
      continue;
    }
    const key = `${record.marketplaceName}:${record.pluginName}:${record.scope}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    rows.push({
      marketplaceName: record.marketplaceName,
      pluginName: record.pluginName,
      scope: record.scope,
      from: decision.from,
      to: decision.to,
    });
  }
  return rows;
}

/**
 * 执行一次市场自动更新（默认读取用户配置模式）。
 * @param options 模式/窗口/工作区覆盖
 * @returns 自动更新结果
 */
export async function runMarketplaceUpdates(options: {
  mode?: MarketplaceAutoUpdateMode;
  yunaWinId?: string;
  workspaceRoot?: string | null;
  /** 显式开启未信任来源自动升级（缺省仅升级可信/已登记来源） */
  allowUntrustedSources?: boolean;
} = {}): Promise<MarketplaceAutoUpdateResult> {
  const mode = options.mode ?? getMarketplaceAutoUpdateMode();
  const result = await runMarketplaceAutoUpdate({
    mode,
    ...(options.allowUntrustedSources === true ? { allowUntrustedSources: true } : {}),
    deps: {
      refreshStale: async () => {
        await refreshStaleMarketplaces();
        return 0;
      },
      listUpdates: () => listMarketplaceUpdates(options.yunaWinId),
      // info 更新行所属市场必须已登记且来源类型合法才允许自动升级
      isTrustedSource: (row) => {
        const entry = loadKnownMarketplaces()[row.marketplaceName];
        if (!entry) {
          return false;
        }
        return evaluateMarketplaceSourceTrust({ registered: true, source: entry.source }).trusted;
      },
      upgrade: async (row) => {
        const upgraded = await upgradeMarketplacePlugin({
          marketplaceName: row.marketplaceName,
          pluginName: row.pluginName,
          scope: row.scope,
          workspaceRoot: options.workspaceRoot ?? null,
          ...(options.yunaWinId ? { yunaWinId: options.yunaWinId } : {}),
        });
        if (!upgraded.ok) {
          throw new Error(upgraded.error ?? 'plugin-upgrade-failed');
        }
      },
    },
  });
  lastMarketplaceAutoUpdateStatus = {
    mode,
    checkedAt: Date.now(),
    updates: result.updates,
    upgraded: result.upgraded,
    failedCount: result.failed.length,
  };
  return result;
}

/** 启动后自动更新调度（仅执行一次；off 模式直接跳过） */
let marketplaceAutoUpdateScheduled = false;

/** 启动后台市场自动更新（不阻塞启动，失败静默） */
export function scheduleMarketplaceAutoUpdate(): void {
  if (marketplaceAutoUpdateScheduled || getMarketplaceAutoUpdateMode() === 'off') {
    return;
  }
  marketplaceAutoUpdateScheduled = true;
  void runMarketplaceUpdates().catch(() => undefined);
}

/** 面板状态组装（getState 数据源） */
export async function getPluginPanelState(yunaWinId?: string): Promise<{
  userPluginsRoot: string;
  defaultUserPluginsRoot: string;
  userPluginsRootCustomized: boolean;
  projectPluginsRoot: string | null;
  installed: InstalledPluginRecord[];
  marketplaces: MarketplaceViewWithPlugins[];
  caseConflicts: PluginDirCaseConflictView[];
}> {
  // info 面板一次扫描提供安装记录与目录冲突：市场视图复用同一份快照，避免同请求重复扫盘
  const scan = await scanInstalledPluginsWithConflicts(yunaWinId);
  const marketplaces = await listMarketplaces(yunaWinId, scan.installed);
  const failureByInstallDir = new Map(
    listPluginActivationFailures().map((failure) => [path.resolve(failure.installDir), failure.error]),
  );
  const installed = scan.installed.map((record) => {
    if (!record.enabled) {
      return record;
    }
    const activationError = failureByInstallDir.get(path.resolve(record.installDir));
    return activationError ? { ...record, activationError } : record;
  });
  return {
    userPluginsRoot: getUserPluginsRoot(),
    defaultUserPluginsRoot: getDefaultUserPluginsRoot(),
    userPluginsRootCustomized: isUserPluginsRootCustomized(),
    projectPluginsRoot: await getProjectPluginsRoot(yunaWinId),
    installed,
    marketplaces,
    caseConflicts: scan.caseConflicts,
  };
}

/** 是否为可识别插件目录（供 RPC 层校验复用） */
export { isRecognizedPluginDirectorySync };
