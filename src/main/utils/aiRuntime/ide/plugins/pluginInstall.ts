/**
 * pluginInstall — 插件安装管线（市场清单驱动 + 元数据自动合成 + 卸载/启停）
 *
 * 职责：
 *   1. 市场清单条目安装：relative/github/git/git-subdir/url/npm 源物化 → 复制到目标域 → 写安装元数据
 *   2. ensurePluginMetadataForInstall：清单缺元数据时按市场条目自动合成 claude/codex 清单
 *   3. 卸载（域内路径校验）与启停（写 .yuna-plugin.json）
 *   4. installs 关联（已安装记录按 marketplaceName + pluginName 归属）
 *
 * 目录解析经 Provider 注入（由 PluginManagerService 注册），避免反向依赖。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  makeTempDir,
  cloneRepo,
  readRepositoryHeadCommit,
} from './marketplaceSources';
import {
  copyPathReplacingWithAsyncValidationRetained,
} from './marketplaceReplace';
import type { RetainedDirectoryReplacement } from './marketplaceReplaceCore';
import { loadTrustedPluginKeys } from '../../../downloadPlugins/external/signature';
import {
  computePluginDigestSync,
  parsePluginIntegritySpec,
  type PluginTrustedKey,
} from './pluginIntegrityCore';
import {
  readPluginIdentityForIntegrity,
  verifyPluginPackageIntegrity,
  type PluginIntegrityResult,
} from './pluginSignatureCore';
import { bumpPluginDiscoveryVersion } from './pluginDiscoveryVersion';
import {
  isLegacyYunaManifestPath,
  isNonPluginPackageDirectorySync,
  isPathInsideRoot,
  isRecognizedPluginDirectorySync,
  pluginContentRootFromManifestPath,
  readJsonFile,
  readYunaPluginInstallMetaSync,
  resolvePluginManifestPathSync,
  safeRemove,
  writeJsonAtomic,
  YUNA_PLUGIN_META_FILE,
  type YunaPluginInstallMeta,
} from './pluginFs';
import { normalizeGitPrefixedSource } from './pluginSourceCore';
import { resolvePluginStringSource, type ResolvedPluginSource } from './pluginSourceResolver';
import {
  findPluginDirCaseMatch,
  formatPluginDirCaseConflict,
  PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
} from './pluginDirCaseConflictCore';
import { parseMarketplaceCatalogPlugins, validatePluginManifest } from './pluginCatalog';
import { resolveCatalogVersionForEntry } from './pluginCatalogVersion';
import { invalidatePluginDirSnapshot } from './pluginDirSnapshot';
import { resolveInstallCompatibilityError } from './pluginCompatibilityRuntime';
import { runPluginBuildGate, type PluginBuildApprovalAsker } from './pluginBuildApprovalRuntime';
import { aiLogger } from '../../../logger';
import { buildPluginOriginMetadata } from './pluginBuildApprovalCore';
import { materializeNpmPackageToTemp, parseNpmSpec, registrySpecError } from './pluginNpmSource';
import { resolveDshInstallGateError } from './pluginDshGate';
import { currentDshVersionExemptionKeys } from './pluginDshExemptionStore';
import { installDeclaredDependencies } from './pluginDependencyInstall';
import { assertSafePluginName } from './pluginInstallGuardCore';

/**
 * 覆盖安装前暂停活跃插件（动态加载运行时控制器，避免安装模块循环依赖）
 *
 * @param installDir 插件安装目录
 * @returns 是否存在并暂停了旧激活
 */
async function pauseActivePluginForReplacement(installDir: string): Promise<boolean> {
  const { pausePluginForReplacement } = await import('./pluginRuntimeController');
  return pausePluginForReplacement(installDir);
}

/**
 * 覆盖安装失败时恢复旧插件
 *
 * @param installDir 插件安装目录
 * @param scope 插件作用域
 */
async function resumeActivePluginAfterReplacement(
  installDir: string,
  scope: 'user' | 'project',
): Promise<void> {
  const { resumePluginAfterReplacement } = await import('./pluginRuntimeController');
  await resumePluginAfterReplacement(installDir, scope);
}

/** 已安装插件记录（与 PluginManagerService 的持久化记录同形，type-only 引用避免运行时循环） */
export interface InstalledRecordLike {
  /** 插件名 */
  pluginName: string;
  /** 来源市场名（本地安装为 null） */
  marketplaceName: string | null;
  /** 安装域 */
  scope: 'user' | 'project';
  /** 安装目录 */
  installDir: string;
  /** 启用状态 */
  enabled: boolean;
  /** 版本 */
  version: string | null;
}

/** 单条安装回显（面板 installs 徽章） */
export interface MarketplacePluginInstallView {
  /** 安装域 */
  scope: 'user' | 'project';
  /** 安装目录 */
  installDir: string;
  /** 启用状态 */
  enabled: boolean;
  /** 版本 */
  version: string | null;
}

/** 市场清单插件条目（宽松解析） */
export interface MarketplacePluginEntry {
  name?: unknown;
  description?: unknown;
  version?: unknown;
  category?: unknown;
  tags?: unknown;
  source?: unknown;
  skills?: unknown;
  commands?: unknown;
  agents?: unknown;
  mcpServers?: unknown;
  disabled?: unknown;
  /** 包摘要声明（sha256: 前缀或裸十六进制） */
  integrity?: unknown;
  interface?: {
    displayName?: unknown;
  };
}

/** 市场清单（宽松解析） */
export interface MarketplaceManifestData {
  name?: unknown;
  plugins?: unknown;
  metadata?: {
    description?: unknown;
    version?: unknown;
    pluginRoot?: unknown;
  };
}

/** 插件远程源声明（清单 source 字段对象形式） */
interface PluginRemoteSource {
  source?: unknown;
  repo?: unknown;
  url?: unknown;
  path?: unknown;
  ref?: unknown;
  /** npm 源的包 spec（name@version / tgz 直链） */
  spec?: unknown;
}

/** 合成清单文件（claude/codex 双生态共用形态） */
interface SynthesizedPluginManifest {
  name: string;
  version?: string;
  description?: string;
  disabled?: boolean;
  skills?: string[];
  commands?: string[];
  agents?: string[];
  mcpServers?: string;
  interface?: {
    displayName?: string;
  };
}

/** 安装根 Provider（用户根 + 项目根） */
export interface PluginRootsProvider {
  /** 用户插件根 */
  getUserRoot: () => string;
  /** 项目插件根（无工作区返回 null） */
  getProjectRoot: () => Promise<string | null>;
}

/** 模块级 Provider（未注册时安装请求直接失败） */
let rootsProvider: PluginRootsProvider | null = null;

/** 注册安装根 Provider（由 PluginManagerService 初始化调用） */
export function configurePluginInstallProviders(provider: PluginRootsProvider): void {
  rootsProvider = provider;
}

/** 宽松字符串（去空格，非字符串返回 null） */
function asTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed || null;
}

/** 宽松字符串数组 */
function asTrimmedStringArray(value: unknown): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

/** 名称转安全 slug（安装目录名用；导出供 PluginManagerService 安装目录名推导共用） */
export function sanitizeSlug(value: string): string {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'plugin';
}

/**
 * 解析大小写安全的安装目标目录。
 * Windows 下若已存在大小写等价但写法不同的目录，直接拒绝，避免 `Foo`/`foo` 落到同一目录。
 * @param root 插件根目录
 * @param slug 目标目录名
 * @returns 实际安装目录
 */
async function resolveCaseSafeInstallTarget(root: string, slug: string): Promise<string> {
  if (process.platform !== 'win32') {
    return path.join(root, slug);
  }
  let names: string[];
  try {
    names = (await fs.promises.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    // info 根目录尚不存在时按目标 slug 直接创建
    return path.join(root, slug);
  }
  const matched = findPluginDirCaseMatch(names, slug);
  if (matched && matched !== slug) {
    throw new Error(
      formatPluginDirCaseConflict({
        key: slug.toLowerCase(),
        names: [matched, slug],
        suggestionKey: PLUGIN_DIR_CASE_CONFLICT_SUGGESTION_KEY,
      }),
    );
  }
  return path.join(root, matched ?? slug);
}

/** 构建可合成的双生态清单（claude 需 skills/commands/agents 之一；codex 需 skills/mcpServers/displayName 之一） */
function buildSynthesizedPluginManifests(
  pluginName: string,
  entry: MarketplacePluginEntry,
): { claudeManifest: SynthesizedPluginManifest | null; codexManifest: SynthesizedPluginManifest | null } {
  const description = asTrimmedString(entry.description) ?? undefined;
  const version = asTrimmedString(entry.version) ?? undefined;
  const skills = asTrimmedStringArray(entry.skills);
  const commands = asTrimmedStringArray(entry.commands);
  const agents = asTrimmedStringArray(entry.agents);
  const mcpServers = asTrimmedString(entry.mcpServers) ?? undefined;
  const displayName = asTrimmedString(entry.interface?.displayName) ?? undefined;
  const disabled = entry.disabled === true ? true : undefined;
  const baseManifest = {
    name: pluginName,
    ...(version ? { version } : {}),
    ...(description ? { description } : {}),
    ...(disabled ? { disabled } : {}),
  };
  const claudeManifest =
    skills.length > 0 || commands.length > 0 || agents.length > 0
      ? {
          ...baseManifest,
          ...(skills.length > 0 ? { skills } : {}),
          ...(commands.length > 0 ? { commands } : {}),
          ...(agents.length > 0 ? { agents } : {}),
        }
      : null;
  const codexManifest =
    skills.length > 0 || Boolean(mcpServers) || Boolean(displayName)
      ? {
          ...baseManifest,
          ...(skills.length > 0 ? { skills } : {}),
          ...(mcpServers ? { mcpServers } : {}),
          ...(displayName ? { interface: { displayName } } : {}),
        }
      : null;
  return { claudeManifest, codexManifest };
}

/** 是否可合成插件元数据（安装前置校验） */
export function canSynthesizePluginMetadata(entry: MarketplacePluginEntry): boolean {
  const manifests = buildSynthesizedPluginManifests(String(entry.name ?? '').trim() || 'plugin', entry);
  return Boolean(manifests.claudeManifest || manifests.codexManifest);
}

/** 安装后自动合成清单（目录已可识别时跳过；合成产物缺失字段不落盘） */
export function ensurePluginMetadataForInstall(targetDir: string, pluginName: string, entry: MarketplacePluginEntry): void {
  if (isRecognizedPluginDirectorySync(targetDir)) {
    return;
  }
  const manifests = buildSynthesizedPluginManifests(pluginName, entry);
  if (!manifests.claudeManifest) {
    // info 无 skills/commands/agents 且无 codex 侧声明时不写 claude 清单
  }
  if (manifests.claudeManifest) {
    writeJsonAtomic(path.join(targetDir, '.claude-plugin', 'plugin.json'), manifests.claudeManifest);
  }
  if (manifests.codexManifest) {
    writeJsonAtomic(path.join(targetDir, '.codex-plugin', 'plugin.json'), manifests.codexManifest);
  }
}

/**
 * 解析 metadata.pluginRoot（裸名源的基准目录）。
 * 未声明时返回 null：裸名必须显式声明 pluginRoot，`./` 源仍以市场内容根为基准。
 */
function marketplaceRootFromManifestPath(manifestPath: string, pluginRootSetting: unknown): string | null {
  if (typeof pluginRootSetting !== 'string' || !pluginRootSetting.trim()) {
    return null;
  }
  const baseRoot = pluginContentRootFromManifestPath(manifestPath);
  const resolved = path.resolve(baseRoot, pluginRootSetting.trim());
  return isPathInsideRoot(resolved, baseRoot) ? resolved : null;
}

/** 读取市场清单结构化数据（损坏返回 null） */
export function loadMarketplaceManifestFile(manifestPath: string): {
  manifest: MarketplaceManifestData;
  plugins: MarketplacePluginEntry[];
  errors: string[];
} | null {
  const raw = readJsonFile<unknown>(manifestPath);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const manifest = raw as MarketplaceManifestData;
  if (!Array.isArray(manifest.plugins)) {
    return null;
  }
  // info 条目统一去重：非法/不可解释源在读取阶段即被拒绝
  const parsed = parseMarketplaceCatalogPlugins(manifest.plugins);
  return { manifest, plugins: parsed.plugins, errors: parsed.errors };
}

/** 安装阶段（提交前可取消，供进度展示） */
export type PluginInstallStage = 'resolving' | 'materializing' | 'verifying' | 'writing';

/** 市场安装参数（对象入参） */
export interface InstallMarketplacePluginParams {
  /** 市场名 */
  marketplaceName: string;
  /** 插件名 */
  pluginName: string;
  /** 安装域 */
  scope: 'user' | 'project';
  /** 工作区根（project 域需要） */
  workspaceRoot: string | null;
  /** 用户已确认未信任签名来源 */
  allowUntrusted?: boolean;
  /** 可信公钥（缺省读取资源内置列表） */
  trustedKeys?: readonly PluginTrustedKey[];
  /** 是否强制要求签名 */
  requireSignature?: boolean;
  /** 阶段回调（安装进度） */
  onStage?: (stage: PluginInstallStage) => void;
  /** 取消信号（阶段边界生效；提交前取消不触碰旧安装） */
  signal?: AbortSignal;
  /** 构建放行询问通道（缺失时含构建脚本的插件按拒绝处理） */
  askBuildApproval?: PluginBuildApprovalAsker;
  /** 是否把目录替换事务交给调用方（用于激活成功后再释放旧备份） */
  retainReplacement?: boolean;
}

/** 市场安装结果（retainReplacement 时附带延迟提交/回滚句柄） */
export interface MarketplacePluginInstallResult {
  /** 安装目录 */
  installDir: string;
  /** 是否停用状态 */
  disabled: boolean;
  /** 延迟提交/回滚的目录替换事务 */
  replacement?: RetainedDirectoryReplacement;
  /** 覆盖前是否存在活跃旧插件 */
  previousActive?: boolean;
}

/** 市场插件源物化入参 */
interface MaterializePluginSourceParams {
  /** 市场名（错误消息用） */
  marketplaceName: string;
  /** 市场清单数据 */
  manifest: MarketplaceManifestData;
  /** 插件条目 */
  entry: MarketplacePluginEntry;
  /** 市场清单文件路径 */
  marketplaceManifestPath: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 校验自有格式清单字段（双生态清单保持宽松兼容） */
function assertLegacyManifestValid(dir: string): void {
  const manifestPath = resolvePluginManifestPathSync(dir);
  if (!manifestPath || !isLegacyYunaManifestPath(manifestPath)) {
    return;
  }
  const result = validatePluginManifest(readJsonFile<unknown>(manifestPath));
  if (!result.ok) {
    throw new Error(`Plugin manifest is invalid at ${manifestPath}: ${result.errors.join('; ')}`);
  }
}

/** 校验目录内是否具备可安装的插件元数据 */
function assertInstallablePluginDir(dir: string, params: MaterializePluginSourceParams, label: string): void {
  if (!isRecognizedPluginDirectorySync(dir) && !canSynthesizePluginMetadata(params.entry)) {
    // info 官方 not-bundle 语义（plugin-manager operations.ts:516 / tools.ts:20）：
    //      包已真实落盘（有 package.json）但未声明 dsh.bundle/任一插件形态清单，
    //      与「来源不存在」区分开——报官方同义错误码 not-a-plugin-package，
    //      渲染层映射为「该包不是插件」的可读指引而非裸失败。
    if (isNonPluginPackageDirectorySync(dir)) {
      throw new Error('not-a-plugin-package');
    }
    throw new Error(`${label} is missing plugin metadata: ${dir}`);
  }
  assertLegacyManifestValid(dir);
}

/** 物化远程插件源（克隆到临时目录） */
async function materializeRemotePluginSource(
  remote: Extract<ResolvedPluginSource, { kind: 'github' } | { kind: 'git' }>,
  params: MaterializePluginSourceParams,
): Promise<{ stageDir: string; cleanup: () => void }> {
  const tempRoot = makeTempDir('yuna-plugin');
  const cleanup = (): void => safeRemove(tempRoot);
  try {
    throwIfAborted(params.signal);
    const repoDir = path.join(tempRoot, 'repo');
    if (remote.kind === 'github') {
      await cloneRepo({ kind: 'github', repo: remote.repo, ref: remote.ref }, repoDir);
    } else {
      await cloneRepo({ kind: 'git', url: remote.url, ref: remote.ref }, repoDir);
    }
    throwIfAborted(params.signal);
    assertInstallablePluginDir(repoDir, params, `Plugin "${String(params.entry.name ?? '')}"`);
    return { stageDir: repoDir, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

/** 把市场插件源物化为待安装目录（本地源原位；远程源克隆到临时目录） */
async function materializePluginSourceToTemp(params: MaterializePluginSourceParams): Promise<{ stageDir: string; cleanup: () => void }> {
  const source = params.entry.source;
  // info 字符串源 = 市场相对目录或 git: 前缀远程源
  if (typeof source === 'string') {
    // info 市场内容根与 pluginRoot 分开解析：`./` 相对内容根，裸名相对 pluginRoot
    const contentRoot = pluginContentRootFromManifestPath(params.marketplaceManifestPath);
    const pluginRoot = marketplaceRootFromManifestPath(params.marketplaceManifestPath, params.manifest.metadata?.pluginRoot);
    const resolved = resolvePluginStringSource(source, { contentRoot, pluginRoot });
    if (resolved.kind === 'directory') {
      assertInstallablePluginDir(resolved.dir, params, 'Plugin source');
      // info 本地源也复制到临时暂存：依赖安装与摘要计算不污染市场源目录
      const tempRoot = makeTempDir('yuna-plugin');
      const cleanup = (): void => safeRemove(tempRoot);
      try {
        throwIfAborted(params.signal);
        const stageDir = path.join(tempRoot, 'plugin');
        fs.cpSync(resolved.dir, stageDir, { recursive: true });
        throwIfAborted(params.signal);
        return { stageDir, cleanup };
      } catch (error) {
        cleanup();
        throw error;
      }
    }
    if (resolved.kind === 'npm') {
      // info npm 源：pack/下载并解包到临时目录；可安装性判定与 dsh 闸门在落盘校验管线统一执行
      const stagedNpm = await materializeNpmPackageToTemp(resolved.spec, { ...(params.signal ? { signal: params.signal } : {}) });
      assertInstallablePluginDir(stagedNpm.stageDir, params, `Plugin npm package "${resolved.spec}"`);
      return { stageDir: stagedNpm.stageDir, cleanup: stagedNpm.cleanup };
    }
    return materializeRemotePluginSource(resolved, params);
  }

  const sourceObj = source && typeof source === 'object' && !Array.isArray(source) ? (source as PluginRemoteSource) : null;
  if (!sourceObj) {
    throw new Error(`Plugin "${String(params.entry.name ?? '')}" has an unsupported source.`);
  }

  const ref = typeof sourceObj.ref === 'string' && sourceObj.ref.trim() ? sourceObj.ref.trim() : undefined;
  switch (sourceObj.source) {
    case 'github': {
      const repo = typeof sourceObj.repo === 'string' ? sourceObj.repo.trim() : '';
      if (!repo) {
        throw new Error(`Plugin "${String(params.entry.name ?? '')}" is missing a valid GitHub repo.`);
      }
      return materializeRemotePluginSource({ kind: 'github', repo, ref }, params);
    }
    case 'url':
    case 'git': {
      const url = typeof sourceObj.url === 'string' ? sourceObj.url.trim() : '';
      if (!url) {
        throw new Error(`Plugin "${String(params.entry.name ?? '')}" is missing a valid Git URL.`);
      }
      return materializeRemotePluginSource({ kind: 'git', url, ref }, params);
    }
    case 'git-subdir': {
      const url = typeof sourceObj.url === 'string' ? sourceObj.url.trim() : '';
      const subdir = typeof sourceObj.path === 'string' ? sourceObj.path.trim() : '';
      if (!url || !subdir) {
        throw new Error(`Plugin "${String(params.entry.name ?? '')}" is missing a valid git-subdir source.`);
      }
      const tempRoot = makeTempDir('yuna-plugin');
      const cleanup = (): void => safeRemove(tempRoot);
      try {
        throwIfAborted(params.signal);
        const repoDir = path.join(tempRoot, 'repo');
        await cloneRepo({ kind: 'git', url, ref }, repoDir);
        throwIfAborted(params.signal);
        const stageDir = path.resolve(repoDir, subdir);
        if (!isPathInsideRoot(stageDir, repoDir)) {
          throw new Error(`Plugin "${String(params.entry.name ?? '')}" subdirectory resolves outside the repository.`);
        }
        if (!fs.existsSync(stageDir) || !fs.statSync(stageDir).isDirectory()) {
          throw new Error(`Plugin subdirectory not found: ${stageDir}`);
        }
        assertInstallablePluginDir(stageDir, params, 'Plugin subdirectory');
        return { stageDir, cleanup };
      } catch (error) {
        cleanup();
        throw error;
      }
    }
    case 'npm': {
      const spec = typeof sourceObj.spec === 'string' ? sourceObj.spec.trim() : '';
      if (!spec) {
        throw new Error(`Plugin "${String(params.entry.name ?? '')}" is missing a valid npm spec.`);
      }
      const stagedNpm = await materializeNpmPackageToTemp(spec, { ...(params.signal ? { signal: params.signal } : {}) });
      assertInstallablePluginDir(stagedNpm.stageDir, params, `Plugin npm package "${spec}"`);
      return { stageDir: stagedNpm.stageDir, cleanup: stagedNpm.cleanup };
    }
    case 'pip':
      throw new Error(`Plugin source "${String(sourceObj.source)}" is not supported yet.`);
    default:
      throw new Error(`Plugin source "${String(sourceObj.source || 'unknown')}" is not supported.`);
  }
}

/** 解析目标安装根（project 域无工作区时报错） */
async function resolvePluginInstallRoot(scope: 'user' | 'project', workspaceRoot: string | null): Promise<string> {
  if (!rootsProvider) {
    throw new Error('Plugin roots provider is not configured.');
  }
  if (scope === 'user') {
    return rootsProvider.getUserRoot();
  }
  if (workspaceRoot && workspaceRoot.trim()) {
    return path.join(path.resolve(workspaceRoot), '.yuna', 'plugins');
  }
  const projectRoot = await rootsProvider.getProjectRoot();
  if (!projectRoot) {
    throw new Error('project-scope-requires-workspace');
  }
  return projectRoot;
}

/** 写安装元数据 */
function writeInstallMeta(targetDir: string, meta: YunaPluginInstallMeta): void {
  writeJsonAtomic(path.join(targetDir, YUNA_PLUGIN_META_FILE), meta);
  // info 元数据写入即失效目录快照（同大小同毫秒重写时文件戳可能不足以区分）
  invalidatePluginDirSnapshot(targetDir);
}

/** 已取消安装时的错误码（任务层识别为 cancelled） */
export const PLUGIN_INSTALL_CANCELLED = 'install-cancelled';

/** 取消检查：已中止直接抛出统一错误码 */
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error(PLUGIN_INSTALL_CANCELLED);
  }
}

/** 上报阶段并检查取消（阶段回调先执行，便于 UI 及时反映） */
function reportStage(params: InstallMarketplacePluginParams, stage: PluginInstallStage): void {
  params.onStage?.(stage);
  throwIfAborted(params.signal);
}

/** 市场插件安装上下文（清单、条目、目标根与目标目录） */
interface MarketplaceInstallContext {
  /** 市场清单数据 */
  manifest: MarketplaceManifestData;
  /** 插件条目 */
  entry: MarketplacePluginEntry;
  /** 市场清单文件路径 */
  manifestPath: string;
  /** 安装目标根 */
  targetRoot: string;
  /** 安装目标目录 */
  targetDir: string;
}

/** 载入市场插件安装上下文（真实安装与 dry-run 共用） */
async function loadMarketplaceInstallContext(
  params: InstallMarketplacePluginParams,
): Promise<MarketplaceInstallContext> {
  // info 插件名先做穿越/绝对路径校验，非法值在读取清单与解析目录前即拒绝
  const safePluginName = assertSafePluginName(params.pluginName);
  const { loadKnownMarketplaces } = await import('./marketplaceStore');
  const marketplaceEntry = loadKnownMarketplaces()[params.marketplaceName];
  if (!marketplaceEntry) {
    throw new Error(`Marketplace not found: ${params.marketplaceName}`);
  }
  const loaded = loadMarketplaceManifestFile(marketplaceEntry.manifestPath);
  if (!loaded) {
    throw new Error(`Marketplace manifest unreadable: ${marketplaceEntry.manifestPath}`);
  }
  const entry = loaded.plugins.find(
    (item) => typeof item?.name === 'string' && String(item.name).trim() === safePluginName,
  );
  if (!entry) {
    throw new Error(`Plugin "${params.pluginName}" was not found in marketplace "${params.marketplaceName}".`);
  }
  const targetRoot = await resolvePluginInstallRoot(params.scope, params.workspaceRoot);
  return {
    manifest: loaded.manifest,
    entry,
    manifestPath: marketplaceEntry.manifestPath,
    targetRoot,
    targetDir: await resolveCaseSafeInstallTarget(targetRoot, sanitizeSlug(safePluginName)),
  };
}

/** 判断 git-subdir 子目录是否为仓库内相对路径（越界直接拒绝） */
function isSafeSubdir(subdir: string): boolean {
  if (path.isAbsolute(subdir) || /^[a-zA-Z]:[/\\]/.test(subdir)) {
    return false;
  }
  return !subdir.split(/[/\\]/).some((segment) => segment === '..');
}

/** 校验对象型远程源声明（不克隆、不落盘） */
function assertRemotePluginSourceDeclaration(sourceObj: PluginRemoteSource, pluginName: string): void {
  const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;
  switch (sourceObj.source) {
    case 'github':
      if (!hasText(sourceObj.repo)) {
        throw new Error(`Plugin "${pluginName}" is missing a valid GitHub repo.`);
      }
      return;
    case 'url':
    case 'git':
      if (!hasText(sourceObj.url)) {
        throw new Error(`Plugin "${pluginName}" is missing a valid Git URL.`);
      }
      return;
    case 'git-subdir':
      if (!hasText(sourceObj.url) || !hasText(sourceObj.path)) {
        throw new Error(`Plugin "${pluginName}" is missing a valid git-subdir source.`);
      }
      if (!isSafeSubdir(String(sourceObj.path).trim())) {
        throw new Error(`Plugin "${pluginName}" subdirectory resolves outside the repository.`);
      }
      return;
    case 'npm':
      if (!hasText(sourceObj.spec)) {
        throw new Error(`Plugin "${pluginName}" is missing a valid npm spec.`);
      }
      return;
    case 'pip':
      throw new Error(`Plugin source "${String(sourceObj.source)}" is not supported yet.`);
    default:
      throw new Error(`Plugin source "${String(sourceObj.source || 'unknown')}" is not supported.`);
  }
}

/**
 * 校验市场插件安装（dry-run）：与真实安装共用清单读取、目标目录与源解析判定，不复制、不克隆、不写盘。
 * @param params 市场名 / 插件名 / 安装域 / 工作区根
 */
export async function validateMarketplacePluginInstall(params: InstallMarketplacePluginParams): Promise<void> {
  const context = await loadMarketplaceInstallContext(params);
  // info 声明摘要格式非法时安装与预览一致拒绝
  resolveEntryIntegrity(context.entry);
  if (!isPathInsideRoot(context.targetDir, context.targetRoot)) {
    throw new Error(`Refusing to install outside the plugins directory: ${context.targetDir}`);
  }
  const source = context.entry.source;
  if (typeof source === 'string') {
    const contentRoot = pluginContentRootFromManifestPath(context.manifestPath);
    const pluginRoot = marketplaceRootFromManifestPath(context.manifestPath, context.manifest.metadata?.pluginRoot);
    const resolved = resolvePluginStringSource(source, { contentRoot, pluginRoot });
    if (resolved.kind === 'directory') {
      assertInstallablePluginDir(
        resolved.dir,
        {
          marketplaceName: params.marketplaceName,
          manifest: context.manifest,
          entry: context.entry,
          marketplaceManifestPath: context.manifestPath,
        },
        'Plugin source',
      );
      // info dry-run 同步 dsh 闸门预览：与真实安装共用判定（含版本豁免），拒绝原因提前可见
      const dshGateError = resolveDshInstallGateError(resolved.dir, { exemptedVersions: currentDshVersionExemptionKeys() });
      if (dshGateError) {
        throw new Error(dshGateError);
      }
    }
    return;
  }
  const sourceObj = source && typeof source === 'object' && !Array.isArray(source) ? (source as PluginRemoteSource) : null;
  if (!sourceObj) {
    throw new Error(`Plugin "${String(context.entry.name ?? '')}" has an unsupported source.`);
  }
  assertRemotePluginSourceDeclaration(sourceObj, String(context.entry.name ?? params.pluginName));
}

/** 解析市场条目完整性声明（非法直接拒绝） */
function resolveEntryIntegrity(entry: MarketplacePluginEntry): string | undefined {
  if (entry.integrity === undefined) {
    return undefined;
  }
  const parsed = parsePluginIntegritySpec(entry.integrity);
  if (!parsed) {
    throw new Error('plugin-integrity-spec-invalid');
  }
  return parsed;
}

/** 校验待安装插件目录（签名身份缺省回退市场条目） */
function verifyPluginDirectoryForInstall(params: {
  pluginDir: string;
  entry: MarketplacePluginEntry;
  trustedKeys: readonly PluginTrustedKey[];
  expectedDigest?: string;
  allowUntrusted?: boolean;
  requireSignature?: boolean;
}): PluginIntegrityResult {
  const identity = readPluginIdentityForIntegrity(params.pluginDir);
  const fallbackName =
    typeof params.entry.name === 'string' && params.entry.name.trim()
      ? params.entry.name.trim()
      : path.basename(path.resolve(params.pluginDir));
  const fallbackVersion =
    typeof params.entry.version === 'string' && params.entry.version.trim()
      ? params.entry.version.trim()
      : '0.0.0';
  return verifyPluginPackageIntegrity({
    pluginDir: params.pluginDir,
    identity: {
      id: identity.id === path.basename(path.resolve(params.pluginDir)) ? fallbackName : identity.id,
      version: identity.version === '0.0.0' ? fallbackVersion : identity.version,
    },
    trustedKeys: params.trustedKeys,
    ...(params.expectedDigest ? { expectedDigest: params.expectedDigest } : {}),
    ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
    ...(params.requireSignature === true ? { requireSignature: true } : {}),
  });
}

/** 安装市场插件（完整性校验 → 原子替换 → 合成元数据 → 写 meta → 递增发现版本） */
export async function installMarketplacePlugin(params: InstallMarketplacePluginParams): Promise<MarketplacePluginInstallResult> {
  reportStage(params, 'resolving');
  const context = await loadMarketplaceInstallContext(params);
  const targetDir = context.targetDir;
  const targetRoot = context.targetRoot;
  const pluginEntry = context.entry;
  // info 重装/升级沿用原停用状态，避免升级把已停用插件重新启用
  const previousMeta = readYunaPluginInstallMetaSync(targetDir);
  const disabled = previousMeta?.disabled === true;
  reportStage(params, 'materializing');
  const staged = await materializePluginSourceToTemp({
    marketplaceName: params.marketplaceName,
    manifest: context.manifest,
    entry: pluginEntry,
    marketplaceManifestPath: context.manifestPath,
    ...(params.signal ? { signal: params.signal } : {}),
  });
  let pausedActive = false;
  let replacement: RetainedDirectoryReplacement | undefined;
  try {
    // info 暂存目录内安装声明依赖：固定生产依赖且禁用生命周期脚本；
    // info 失败时只丢弃暂存副本，旧安装保持原样（回滚由 finally 清理保障）
    await installDeclaredDependencies({
      dir: staged.stageDir,
      pluginName: params.pluginName,
      ...(params.signal ? { signal: params.signal } : {}),
    });
    // info 暂存目录缺清单时才需要安装期合成元数据（合成会新增文件，摘要不能复用）
    const metadataSynthesized = !isRecognizedPluginDirectorySync(staged.stageDir);
    if (metadataSynthesized && !canSynthesizePluginMetadata(pluginEntry)) {
      throw new Error(`Plugin "${params.pluginName}" is missing a supported plugin manifest.`);
    }
    if (!isPathInsideRoot(targetDir, targetRoot)) {
      throw new Error(`Refusing to install outside the plugins directory: ${targetDir}`);
    }
    // info 安装版本与升级预览共用目录版本解析（清单版本优先于条目版本）
    const installedVersion = resolveCatalogVersionForEntry({
      manifestPath: context.manifestPath,
      manifest: context.manifest,
      entry: pluginEntry,
      stagedDir: staged.stageDir,
    }).version;
    // info 锁定源提交（远程 git 源才有；本地目录/直链源返回 null），便于复现安装内容
    const sourceCommit = await readRepositoryHeadCommit(staged.stageDir);
    // info 完整性校验在提交前执行：失败只丢弃新副本，旧安装保持原样
    reportStage(params, 'verifying');
    const expectedDigest = resolveEntryIntegrity(pluginEntry);
    const trustedKeys = params.trustedKeys ?? loadTrustedPluginKeys();
    const verifiedResults: PluginIntegrityResult[] = [];
    const validateStaged = async (dir: string): Promise<void> => {
      const result = verifyPluginDirectoryForInstall({
        pluginDir: dir,
        entry: pluginEntry,
        trustedKeys,
        ...(expectedDigest ? { expectedDigest } : {}),
        ...(params.allowUntrusted === true ? { allowUntrusted: true } : {}),
        ...(params.requireSignature === true ? { requireSignature: true } : {}),
      });
      if (!result.ok) {
        throw new Error(result.errorCode ?? 'plugin-integrity-failed');
      }
      // info dsh 安装闸门排在完整性校验之后：只读 package.json（数据不执行代码），
      // info engines.dsh 与 peerDependencies 不满足则拒绝落位且旧安装保持原样；
      // info 版本豁免（官方 acceptRisk）命中 pkg@version 时放行 engines 判定
      const dshGateError = resolveDshInstallGateError(dir, { exemptedVersions: currentDshVersionExemptionKeys() });
      if (dshGateError) {
        throw new Error(dshGateError);
      }
      // info 添加期兼容性校验排在完整性校验之后：读取插件入口会执行其模块代码，
      // info 必须先确认包内容可信再求值；不兼容则拒绝落位且旧安装保持原样
      const incompatible = resolveInstallCompatibilityError(dir);
      if (incompatible) {
        throw new Error(incompatible);
      }
      // info 构建门控同样排在完整性校验之后：脚本来自包内容，必须先可信再执行
      await runPluginBuildGate({
        pluginDir: dir,
        pluginName: params.pluginName,
        marketplaceName: params.marketplaceName,
        ...(params.askBuildApproval ? { askBuildApproval: params.askBuildApproval } : {}),
      });
      verifiedResults.push(result);
    };
    const validateBeforeCommit = async (dir: string): Promise<void> => {
      await validateStaged(dir);
      if (path.resolve(dir) === path.resolve(targetDir)) {
        return;
      }
      // info 校验通过后、目录提交前暂停旧运行时，避免活跃插件在替换窗口被自动监听命中
      pausedActive = await pauseActivePluginForReplacement(targetDir);
    };
    if (path.resolve(staged.stageDir) !== path.resolve(targetDir)) {
      // info 落位提交前最后检查：已取消则丢弃新副本，旧安装保持不变
      reportStage(params, 'writing');
      replacement = await copyPathReplacingWithAsyncValidationRetained(
        staged.stageDir,
        targetDir,
        validateBeforeCommit,
      );
    } else {
      await validateStaged(targetDir);
    }
    ensurePluginMetadataForInstall(targetDir, params.pluginName, pluginEntry);
    if (!isRecognizedPluginDirectorySync(targetDir)) {
      throw new Error(`Plugin "${params.pluginName}" is missing a supported plugin manifest.`);
    }
    // info 元数据写入后确定摘要基线；未合成元数据时复用校验阶段摘要，避免同目录重复全量哈希
    const verified = verifiedResults[0];
    const finalDigest =
      !metadataSynthesized && verified ? verified.digest : computePluginDigestSync(targetDir);
    // info origin 统一构造后落盘：version/sourceCommit 为空时写 undefined，避免 null 污染元数据类型
    const origin = buildPluginOriginMetadata({
      sourceKind: normalizePluginSourceKind(pluginEntry.source),
      sourceRef: params.marketplaceName,
      version: installedVersion ?? undefined,
      sourceCommit,
    });
    writeInstallMeta(targetDir, {
      pluginId: `${params.pluginName}@${params.marketplaceName}`,
      pluginName: params.pluginName,
      marketplaceName: params.marketplaceName,
      sourceKind: origin.sourceKind,
      sourceRef: origin.sourceRef,
      installedAt: origin.installedAt,
      version: origin.version ?? undefined,
      sourceCommit: origin.sourceCommit ?? undefined,
      disabled,
      digest: finalDigest,
      ...(verified ? { signatureStatus: verified.signatureStatus } : {}),
      ...(verified?.keyId ? { signatureKeyId: verified.keyId } : {}),
    });
    bumpPluginDiscoveryVersion();
    if (params.retainReplacement === true) {
      return {
        installDir: targetDir,
        disabled,
        ...(replacement ? { replacement } : {}),
        previousActive: pausedActive,
      };
    }
    replacement?.commit();
    replacement = undefined;
    return { installDir: targetDir, disabled };
  } catch (error) {
    if (replacement) {
      try {
        replacement.rollback();
      } catch (rollbackError) {
        aiLogger.warn(
          `[ide-plugin] 市场安装回滚旧目录失败 ${targetDir}: ${
            rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
          }`,
        );
      }
      replacement = undefined;
    }
    if (pausedActive) {
      await resumeActivePluginAfterReplacement(targetDir, params.scope);
    }
    throw error;
  } finally {
    staged.cleanup();
  }
}

/** 清单 source 字段 → 来源类型枚举（字符串按 npm / file / 相对 / git: / URL 区分） */
export function normalizePluginSourceKind(source: unknown): string {
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (/^npm:/i.test(trimmed)) {
      return 'npm';
    }
    if (/^https?:\/\//i.test(trimmed)) {
      // info tgz 直链归为 npm 源（与字符串源解析语义一致）
      return /\.tgz(?:$|[?#])/i.test(trimmed) ? 'npm' : 'url';
    }
    if (/^git:(?!\/\/)/i.test(trimmed)) {
      return 'git';
    }
    // info vite 侧语义：.json 结尾的相对路径是清单文件源
    if (/\.json$/i.test(trimmed)) {
      return 'file';
    }
    // info name@version 形态归为 npm 源（与字符串源解析语义一致；裸名不匹配仍为 relative）
    if (parseNpmSpec(trimmed)) {
      return 'npm';
    }
    return 'relative';
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return 'unknown';
  }
  const kind = String((source as PluginRemoteSource).source ?? '').trim();
  switch (kind) {
    case 'github':
    case 'git':
    case 'git-subdir':
    case 'url':
    case 'npm':
    case 'pip':
    case 'file':
    case 'directory':
      return kind;
    default:
      return 'unknown';
  }
}

/** 管理域校验（仅允许操作用户/项目插件根内目录；返回规范化路径） */
export async function validateManagedPluginPath(installDir: string, workspaceRoot: string | null): Promise<string> {
  if (!rootsProvider) {
    throw new Error('Plugin roots provider is not configured.');
  }
  const userRoot = rootsProvider.getUserRoot();
  const projectRoot = workspaceRoot && workspaceRoot.trim() ? path.join(path.resolve(workspaceRoot), '.yuna', 'plugins') : await rootsProvider.getProjectRoot();
  const resolved = path.resolve(installDir);
  if (isPathInsideRoot(resolved, userRoot)) {
    return resolved;
  }
  if (projectRoot && isPathInsideRoot(resolved, projectRoot)) {
    return resolved;
  }
  throw new Error('install-dir-outside-plugins-root');
}

/**
 * 直装源输入解析结果（dsh 原生「粘贴包名 / GitHub 地址」语义的归一形态）。
 *
 * 平台直装输入与市场条目 source 同口径：本地目录原位安装；npm 包名（含 name@version、
 * `npm:` 前缀、tgz 直链）与 GitHub 仓库 / git 地址物化到临时目录后走同一安装管线。
 */
export type PluginSourceInput =
  | { kind: 'directory'; dir: string }
  | { kind: 'npm'; spec: string }
  | { kind: 'github'; repo: string; ref?: string }
  | { kind: 'git'; url: string; ref?: string };

/**
 * 判断本地目录是否来自 node_modules 安装产物。
 *
 * 用户经常直接把 DSH profile 中已安装的插件目录加入 IDE。此类目录携带发布时
 * 生成的 entry/client 产物，不应在复制安装时再次执行 `prepare`；源码 checkout
 * 不在 node_modules 下，仍保留构建门控。检查解析后的真实路径以覆盖 junction /
 * symlink 入口。
 *
 * @param dir 用户输入的本地插件目录
 * @returns 路径任一规范形态包含 node_modules 段时为 true
 */
export function isInstalledPackageSourceDirectory(dir: string): boolean {
  const candidates = [path.resolve(dir)];
  try {
    candidates.push(fs.realpathSync.native(dir));
  } catch {
    // info 源不存在时由后续安装管线给出明确错误；此处只做来源分类
  }
  return candidates.some((candidate) =>
    candidate.split(/[\\/]+/).some((segment) => segment.toLowerCase() === 'node_modules'),
  );
}

/** 从 GitHub URL 中提取 owner/repo（非 GitHub 返回 null） */
function githubRepoFromSourceInputUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
      return null;
    }
    const match = parsed.pathname.match(/^\/([^/]+\/[^/]+?)(?:\.git)?\/?$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * 解析直装源输入（保持一致 dsh 原生安装语义：包名 / GitHub 地址 / git 地址 / 本地目录）。
 *
 * 判定顺序与既有源解析器一致（pluginSourceResolver / parseMarketplaceInput）：
 *   1. npm 形态（`npm:` 前缀、tgz 直链、name@version）——在 http(s) Git 判定之前；
 *   2. 本地目录（绝对路径 / ~ 展开，且实际存在）；
 *   3. http(s)（github.com 归 github 源；其余按 git 地址）；
 *   4. SSH / `git:` 前缀 git 地址；
 *   5. owner/repo 简写（@scope 除外）；
 *   6. 裸 scope 包名（@scope/name，无版本）归 npm latest——官方 dsh 原生语义。
 * 其余输入保持本地目录语义（由安装管线给出明确的 not-a-plugin-package）。
 */
export function parsePluginSourceInput(input: string): PluginSourceInput {
  const trimmed = String(input ?? '').trim();
  // info npm 形态最先判定：包名/tgz 直链不落入 Git 源或目录语义
  const npmSpec = parseNpmSpec(trimmed);
  if (npmSpec) {
    return { kind: 'npm', spec: npmSpec };
  }

  // info 本地目录（Windows 盘符 / POSIX 绝对路径 / ~ 家目录展开）
  const isWindowsPath =
    process.platform === 'win32' && (trimmed.startsWith('.\\') || trimmed.startsWith('..\\') || /^[a-zA-Z]:[/\\]/.test(trimmed));
  if (trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('/') || trimmed.startsWith('~') || isWindowsPath) {
    return { kind: 'directory', dir: path.resolve(trimmed.startsWith('~') ? path.join(os.homedir(), trimmed.slice(1)) : trimmed) };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const hashIndex = trimmed.indexOf('#');
    const url = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
    const ref = hashIndex >= 0 ? trimmed.slice(hashIndex + 1).trim() : '';
    const repo = githubRepoFromSourceInputUrl(url);
    if (repo) {
      return { kind: 'github', repo, ...(ref ? { ref } : {}) };
    }
    return { kind: 'git', url, ...(ref ? { ref } : {}) };
  }

  // info `git:` 前缀（GitHub 简写归 github 源，与字符串源解析语义一致）
  const gitPrefixed = normalizeGitPrefixedSource(trimmed);
  if (gitPrefixed) {
    const repo = githubRepoFromSourceInputUrl(gitPrefixed.url);
    if (repo) {
      return { kind: 'github', repo, ...(gitPrefixed.ref ? { ref: gitPrefixed.ref } : {}) };
    }
    return { kind: 'git', url: gitPrefixed.url, ...(gitPrefixed.ref ? { ref: gitPrefixed.ref } : {}) };
  }

  // info SSH 形式 git 地址（git@host:path[#ref]）
  const sshMatch = trimmed.match(/^([\w.-]+@[^:]+:.+?(?:\.git)?)(?:#(.+))?$/);
  if (sshMatch?.[1]) {
    return { kind: 'git', url: sshMatch[1], ...(sshMatch[2] ? { ref: sshMatch[2].trim() } : {}) };
  }

  // info owner/repo 简写 → github 源（@scope 包名与含冒号输入除外）
  if (/^[\w.-]+\/[\w.-]+$/.test(trimmed)) {
    const fragmentMatch = trimmed.match(/^([^#@]+)(?:[#@](.+))?$/);
    const repo = fragmentMatch?.[1] ? String(fragmentMatch[1]).trim() : '';
    if (repo) {
      return { kind: 'github', repo, ...(fragmentMatch?.[2] ? { ref: fragmentMatch[2].trim() } : {}) };
    }
  }

  // info 裸包名（无 @version、无路径分隔）按 npm registry 包归源——dsh 原生粘贴安装语义
  // info （`dsh plugin add <pkg>` 即装 npm latest）。registrySpecError 白名单校验非法字符，
  // info 不合法仍保持目录语义（由安装管线给出明确的 not-a-plugin-package）。
  if (!/[/\\@:]/.test(trimmed) && /^[\w.-]+$/.test(trimmed) && registrySpecError(trimmed) === null) {
    return { kind: 'npm', spec: trimmed };
  }

  // info 裸 scope 包名（`@scope/name`，无版本、无其他路径分隔）同样归 npm latest——
  // info 官方 `dsh plugin add @tencent-connect/dsh-qqbot` 原生语义；此前裸 scope 名落
  // info 目录语义导致清单不可识别（官方生态热门插件普遍是 scope 包）。
  if (/^@[\w.-]+\/[\w.-]+$/.test(trimmed) && registrySpecError(trimmed) === null) {
    return { kind: 'npm', spec: trimmed };
  }

  // info 未识别输入保持目录语义：安装管线给出明确的 not-a-plugin-package
  return { kind: 'directory', dir: path.resolve(trimmed) };
}

/** 直装源物化结果（临时产物由 cleanup 释放；本地目录原位使用） */
export interface MaterializedSourceInput {
  stageDir: string;
  cleanup: () => void;
}

/** 直装远程源可安装性校验（存在任一形态清单/LSP/cordis 声明 + 自有格式清单字段合法） */
function assertDirectInstallablePluginDir(dir: string): void {
  if (!isRecognizedPluginDirectorySync(dir)) {
    // info 官方 not-bundle 语义：包已落盘但未声明 dsh.bundle/任一插件形态（同市场管线终判）
    if (isNonPluginPackageDirectorySync(dir)) {
      throw new Error('not-a-plugin-package');
    }
    throw new Error(`Plugin source is missing plugin metadata: ${dir}`);
  }
  const manifestPath = resolvePluginManifestPathSync(dir);
  if (manifestPath && isLegacyYunaManifestPath(manifestPath)) {
    const result = validatePluginManifest(readJsonFile<unknown>(manifestPath));
    if (!result.ok) {
      throw new Error(`Plugin manifest is invalid at ${manifestPath}: ${result.errors.join('; ')}`);
    }
  }
}

/** 把直装源物化为待安装目录（本地目录原位；npm/GitHub/git 克隆或解包到临时目录） */
export async function materializePluginSourceInput(
  source: PluginSourceInput,
  params: { signal?: AbortSignal } = {},
): Promise<MaterializedSourceInput> {
  if (source.kind === 'directory') {
    return { stageDir: source.dir, cleanup: () => undefined };
  }
  if (source.kind === 'npm') {
    const staged = await materializeNpmPackageToTemp(source.spec, { ...(params.signal ? { signal: params.signal } : {}) });
    return { stageDir: staged.stageDir, cleanup: staged.cleanup };
  }
  // info 远程 git 源：复用市场管线的浅克隆物化（--depth 1 + 可选 branch）
  const tempRoot = makeTempDir('yuna-plugin');
  const cleanup = (): void => safeRemove(tempRoot);
  try {
    throwIfAborted(params.signal);
    const repoDir = path.join(tempRoot, 'repo');
    if (source.kind === 'github') {
      await cloneRepo({ kind: 'github', repo: source.repo, ...(source.ref ? { ref: source.ref } : {}) }, repoDir);
    } else {
      await cloneRepo({ kind: 'git', url: source.url, ...(source.ref ? { ref: source.ref } : {}) }, repoDir);
    }
    throwIfAborted(params.signal);
    assertDirectInstallablePluginDir(repoDir);
    return { stageDir: repoDir, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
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

/** 卸载插件（删除目录 + 递增发现版本） */
export async function uninstallInstalledPlugin(installDir: string, workspaceRoot: string | null): Promise<void> {
  const validated = await validateManagedPluginPath(installDir, workspaceRoot);
  safeRemove(validated);
  bumpPluginDiscoveryVersion();
}

/** 启停插件（写入安装元数据 disabled 字段并递增发现版本） */
export async function setInstalledPluginEnabled(installDir: string, enabled: boolean, workspaceRoot: string | null): Promise<void> {
  const validated = await validateManagedPluginPath(installDir, workspaceRoot);
  if (!fs.existsSync(validated) || !fs.statSync(validated).isDirectory()) {
    throw new Error(`Plugin directory not found: ${validated}`);
  }
  const current = readYunaPluginInstallMetaSync(validated) ?? {};
  const manifestPath = resolvePluginManifestPathSync(validated);
  let manifestName = path.basename(validated);
  if (manifestPath) {
    const parsed = readJsonFile<{ name?: unknown }>(manifestPath);
    if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) {
      manifestName = parsed.name.trim();
    }
  }
  writeInstallMeta(validated, {
    ...current,
    pluginName: current.pluginName?.trim() || manifestName,
    disabled: !enabled,
  });
  bumpPluginDiscoveryVersion();
}

/** 市场插件安装回显关联（按 pluginName + marketplaceName 过滤已安装记录） */
export function marketplacePluginInstalls(installed: InstalledRecordLike[], marketplaceName: string, pluginName: string): MarketplacePluginInstallView[] {
  return installed
    .filter((item) => item.pluginName === pluginName && item.marketplaceName === marketplaceName)
    .map((item) => ({
      scope: item.scope,
      installDir: item.installDir,
      enabled: item.enabled,
      version: item.version,
    }))
    .sort((a, b) => a.scope.localeCompare(b.scope));
}

/** 市场清单条目 → 面板插件视图（installs 已关联真实安装记录） */
export function pluginViewFromEntry(
  entry: MarketplacePluginEntry,
  installed: InstalledRecordLike[],
  marketplaceName: string,
): {
  name: string;
  description: string | null;
  version: string | null;
  category: string | null;
  tags: string[];
  sourceKind: string;
  installs: MarketplacePluginInstallView[];
} | null {
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!name) {
    return null;
  }
  return {
    name,
    description: asTrimmedString(entry.description),
    version: asTrimmedString(entry.version),
    category: asTrimmedString(entry.category),
    tags: asTrimmedStringArray(entry.tags),
    sourceKind: normalizePluginSourceKind(entry.source),
    installs: marketplacePluginInstalls(installed, marketplaceName, name),
  };
}
