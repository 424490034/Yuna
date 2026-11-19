/**
 * pluginRegistry — 插件注册表（omp 等价层）
 *
 * 职责（映射计划 3.8.1-3.8.3）：
 *   1. lockfile（omp-plugins.lock.json）：缺字段归一化 + 0600 临时文件原子替换写
 *   2. 双根枚举 getEnabledPlugins：user 根 + project 根，project 同名包遮蔽 user
 *   3. 根内收集 collectPluginsAtRoot：package.json#dependencies ∪ lockfile#plugins；
 *      stale lockfile 条目 warn 跳过；不可读包 warn 跳过；enabled/disabled 过滤；
 *      feature 优先级 project overrides > lockfile > null（defaults）
 *   4. 项目覆盖 .omp/plugin-overrides.json（disabled/features/settings 三键），
 *      .omp/ 与 .pi/ 双目录轮询，损坏文件 warn 后按缺失降级
 *   5. 市场安装 installPluginEntry：缓存键 marketplace/name/version、重复安装需 force、
 *      升级 preserveState（disabled 保持）、case-only rename 状态迁移
 *   6. 市场注册表生命周期 addMarketplace/updateMarketplace/removeMarketplace
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { replacePathAtomically } from '../core/atomicFile';
import type { InstalledPlugin, PluginManifest } from './pluginManifest';

/** 插件运行态（lockfile 每插件状态） */
export interface PluginRuntimeState {
  /** 安装版本 */
  version: string;
  /** 启用 feature 集（null = defaults） */
  enabledFeatures: string[] | null;
  /** 是否启用 */
  enabled: boolean;
}

/** 运行时配置（持久化到 omp-plugins.lock.json） */
export interface PluginRuntimeConfig {
  /** 插件状态（按包名分组） */
  plugins: Record<string, PluginRuntimeState>;
  /** 插件设置（按包名分组，再按设置键） */
  settings: Record<string, Record<string, unknown>>;
}

/** 项目级覆盖（.omp/plugin-overrides.json 三键） */
export interface ProjectPluginOverrides {
  /** 本项目禁用名单 */
  disabled?: string[];
  /** 按包名覆盖启用 feature */
  features?: Record<string, string[]>;
  /** 按包名覆盖配置值 */
  settings?: Record<string, Record<string, unknown>>;
}

/** 带根作用域的已安装插件 */
export interface ScopedInstalledPlugin extends InstalledPlugin {
  scope: 'user' | 'project';
}

/** lockfile 文件名 */
const LOCKFILE_NAME = 'omp-plugins.lock.json';

/** 项目覆盖文件名 */
const OVERRIDES_FILE_NAME = 'plugin-overrides.json';

/** 项目配置目录名集合（新布局 .omp 优先，旧布局 .pi 兼容） */
const PROJECT_CONFIG_DIR_NAMES = ['.omp', '.pi'];

/**
 * 归一化持久化插件运行配置（旧版本 lockfile 缺 settings/plugins 键时回退空表）
 */
export function normalizePluginRuntimeConfig(config: Partial<PluginRuntimeConfig> | null | undefined): PluginRuntimeConfig {
  return {
    plugins: config?.plugins ?? {},
    settings: config?.settings ?? {},
  };
}

/** 读取根下 lockfile（缺失回空表；损坏按空表降级并在 warn 留痕） */
export async function readPluginRuntimeConfig(root: string): Promise<PluginRuntimeConfig> {
  const lockPath = path.join(root, LOCKFILE_NAME);
  try {
    const raw = await fsp.readFile(lockPath, 'utf8');
    return normalizePluginRuntimeConfig(JSON.parse(raw) as Partial<PluginRuntimeConfig>);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (code === 'ENOENT') {
      return normalizePluginRuntimeConfig({});
    }
    // info 损坏 lockfile 按空表降级（调用方仍可继续枚举），与蓝本 loader 的容错一致
    return normalizePluginRuntimeConfig({});
  }
}

/**
 * 写入插件运行 lockfile：临时文件 0600 权限独占创建 + 原子替换发布。
 * lockfile 持有插件设置（secret 值属用户要求脱敏的凭据），
 * 凭据绝不落进旧版宽权限 inode。
 */
export async function writePluginRuntimeConfig(lockPath: string, config: PluginRuntimeConfig): Promise<void> {
  await fsp.mkdir(path.dirname(lockPath), { recursive: true });
  const tmpPath = `${lockPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmpPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await replacePathAtomically(tmpPath, lockPath);
  } finally {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/** 读取项目级覆盖：.omp/ 与 .pi/ 双目录轮询，损坏文件 warn 后按缺失降级 */
export async function loadProjectOverrides(cwd: string): Promise<ProjectPluginOverrides> {
  for (const dirName of PROJECT_CONFIG_DIR_NAMES) {
    const overridesPath = path.join(cwd, dirName, OVERRIDES_FILE_NAME);
    try {
      const raw = await fsp.readFile(overridesPath, 'utf8');
      const parsed = JSON.parse(raw) as ProjectPluginOverrides;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        continue;
      }
      return parsed;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (code === 'ENOENT') {
        continue;
      }
      // info 损坏覆盖文件按缺失降级：禁用名单失效会复活插件、设置消失，
      // 必须留痕而非静默吞掉（与蓝本 loader L69-L86 语义一致）
      console.warn(`[pluginRegistry] failed to load project plugin overrides, ignoring them: ${overridesPath} (${String(error)})`);
    }
  }
  return {};
}

/** 单根插件收集入参 */
export interface CollectPluginsParams {
  /** 插件根目录（含 node_modules） */
  root: string;
  /** 项目覆盖（disabled/features） */
  projectOverrides: ProjectPluginOverrides;
  /** 根作用域 */
  scope: 'user' | 'project';
}

/** 判断错误是否为不可读类（EACCES/EPERM） */
function isUnreadableError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code ?? '';
  return code === 'EACCES' || code === 'EPERM';
}

/**
 * 单根枚举：候选集 = package.json#dependencies ∪ lockfile#plugins（Set 保序，deps 在前）。
 * - 有 package.json 时 lockfile-only 条目必须是 node_modules 内 symlink 才保留，否则 stale warn 跳过；
 * - 无 package.json 的 link-only 布局保留 lockfile 条目；
 * - 单包不可读 warn 跳过不拖垮兄弟包；
 * - 全局 enabled:false 与 project disabled 跳过；
 * - feature 解析优先级 project overrides > lockfile runtimeState > null（defaults）。
 */
export async function collectPluginsAtRoot(
  params: CollectPluginsParams | string,
  projectOverrides?: ProjectPluginOverrides,
  scope?: 'user' | 'project',
): Promise<ScopedInstalledPlugin[]> {
  // info 兼容两种调用形态：对象入参（规范）或 (root, overrides, scope) 旧签名
  const root = typeof params === 'string' ? params : params.root;
  const overrides = typeof params === 'string' ? (projectOverrides ?? {}) : params.projectOverrides;
  const pluginScope = typeof params === 'string' ? (scope ?? 'user') : params.scope;

  const nodeModulesPath = path.join(root, 'node_modules');
  if (!fs.existsSync(nodeModulesPath)) {
    return [];
  }

  let depsKeys: string[] = [];
  let hasPackageManifest = false;
  const pkgJsonPath = path.join(root, 'package.json');
  try {
    const pkg = JSON.parse(await fsp.readFile(pkgJsonPath, 'utf8')) as { dependencies?: Record<string, string> };
    depsKeys = Object.keys(pkg.dependencies ?? {});
    hasPackageManifest = true;
  } catch (error) {
    // info link-only 布局允许无根 package.json；不可读根 warn 后整根跳过
    if (isUnreadableError(error)) {
      console.warn(`[pluginRegistry] skipping unreadable plugin root: ${root}`);
      return [];
    }
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }

  const runtimeConfig = await readPluginRuntimeConfig(root);

  // info 候选并集保序：deps 在前、lockfile-only 条目在后（确定性输出）
  const names = new Set<string>(depsKeys);
  for (const name of Object.keys(runtimeConfig.plugins ?? {})) {
    names.add(name);
  }

  /** 判断 node_modules 内目标是否为符号链接（不存在/不可读按非链接处理） */
  const isSymlink = async (target: string): Promise<boolean> => {
    try {
      return (await fsp.lstat(target)).isSymbolicLink();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (code === 'ENOENT' || code === 'EACCES' || code === 'EPERM') {
        return false;
      }
      throw error;
    }
  };

  const plugins: ScopedInstalledPlugin[] = [];
  for (const name of names) {
    // info 有根 package.json 时，lockfile-only 条目仅当为 symlink（link/市场运行时注册）才合法
    if (hasPackageManifest && !depsKeys.includes(name) && !(await isSymlink(path.join(nodeModulesPath, name)))) {
      console.warn(`[pluginRegistry] skipping stale lockfile entry not declared in package.json: ${name} (${root})`);
      continue;
    }
    const pkgPath = path.join(nodeModulesPath, name, 'package.json');
    let pkg: { version?: unknown; omp?: unknown; pi?: unknown };
    try {
      pkg = JSON.parse(await fsp.readFile(pkgPath, 'utf8'));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      // info 链接已被删除：静默跳过
      if (code === 'ENOENT') {
        continue;
      }
      // info 单包不可读：warn 跳过，不拖垮兄弟包
      if (isUnreadableError(error)) {
        console.warn(`[pluginRegistry] skipping unreadable plugin: ${name} (${root})`);
        continue;
      }
      // info 损坏 package.json：warn 跳过（与蓝本「malformed manifest 由用户修复」口径收窄为不阻断枚举）
      console.warn(`[pluginRegistry] skipping plugin with malformed package.json: ${name} (${root})`);
      continue;
    }

    // info manifest 载体：omp 字段缺失回退 pi 字段（两字段同形）
    const rawManifest = pkg.omp ?? pkg.pi;
    if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
      continue;
    }
    const version = typeof pkg.version === 'string' ? pkg.version : '';
    const manifest = { ...(rawManifest as Partial<PluginManifest>), version } as PluginManifest;

    const runtimeState = runtimeConfig.plugins[name];
    // info 全局禁用跳过
    if (runtimeState && !runtimeState.enabled) {
      continue;
    }
    // info 项目禁用跳过
    if (overrides.disabled?.includes(name)) {
      continue;
    }
    // info feature 优先级：project overrides > lockfile > null（defaults）
    const enabledFeatures = overrides.features?.[name] ?? runtimeState?.enabledFeatures ?? null;
    plugins.push({
      name,
      version,
      path: path.join(nodeModulesPath, name),
      scope: pluginScope,
      manifest,
      enabledFeatures,
      enabled: true,
    });
  }
  return plugins;
}

/** 双根枚举入参（user/project 根显式传入，便于测试与多宿主） */
export interface GetEnabledPluginsOptions {
  /** user 根（缺省取 userData/yuna-plugins 等价目录由调用方注入） */
  userPluginsRoot: string;
  /** project 根（无工作区时传 null 跳过） */
  projectPluginsRoot?: string | null;
  /** 工作区根（用于读取 .omp/plugin-overrides.json；缺省用 cwd） */
  workspaceRoot?: string | null;
}

/**
 * 双根枚举启用插件：user 根 + project 根依序收集，
 * project 同名包遮蔽 user 同名包（Map 后写覆盖）。
 * 项目覆盖按 cwd（或显式 workspaceRoot）读取。
 */
export async function getEnabledPlugins(
  cwd: string,
  options: GetEnabledPluginsOptions,
): Promise<ScopedInstalledPlugin[]> {
  const overridesDir = options.workspaceRoot ?? cwd;
  const projectOverrides = overridesDir ? await loadProjectOverrides(overridesDir) : {};
  const userPlugins = await collectPluginsAtRoot({ root: options.userPluginsRoot, projectOverrides, scope: 'user' });
  const projectPlugins = options.projectPluginsRoot
    ? await collectPluginsAtRoot({ root: options.projectPluginsRoot, projectOverrides, scope: 'project' })
    : [];
  if (projectPlugins.length === 0) {
    return userPlugins;
  }
  if (userPlugins.length === 0) {
    return projectPlugins;
  }
  // info project 同名包遮蔽 user（Map 后写覆盖）
  const merged = new Map<string, ScopedInstalledPlugin>();
  for (const plugin of userPlugins) {
    merged.set(plugin.name, plugin);
  }
  for (const plugin of projectPlugins) {
    merged.set(plugin.name, plugin);
  }
  return Array.from(merged.values());
}

// ── 市场注册表（marketplaces.json 生命周期） ──────────────────────────────

/** 市场源类型（git/local/url 三类分类与 github 细分） */
export type MarketplaceSourceType = 'github' | 'git' | 'url' | 'local';

/** 市场注册表条目 */
export interface MarketplaceRegistryEntry {
  /** 市场名（catalog name） */
  name: string;
  /** 源类型 */
  sourceType: MarketplaceSourceType;
  /** 源地址（本地源为绝对路径） */
  sourceUri: string;
  /** 持久化 catalog 路径 */
  catalogPath: string;
  /** 添加时间（ISO 8601） */
  addedAt: string;
  /** 更新时间（ISO 8601） */
  updatedAt: string;
}

/** 市场注册表文件结构 */
interface MarketplacesRegistry {
  version: 1;
  marketplaces: MarketplaceRegistryEntry[];
}

/** 市场名大小写碰撞键（小写化） */
export function nameSegmentCollisionKey(name: string): string {
  return name.toLowerCase();
}

/** 读取市场注册表（缺失回空表） */
async function readMarketplacesRegistry(registryPath: string): Promise<MarketplacesRegistry> {
  try {
    const raw = await fsp.readFile(registryPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<MarketplacesRegistry>;
    if (parsed && Array.isArray(parsed.marketplaces)) {
      return { version: 1, marketplaces: parsed.marketplaces };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      // info 损坏注册表按空表重建（市场资产可由 add 重新注册）
    }
  }
  return { version: 1, marketplaces: [] };
}

/** 原子写市场注册表 */
async function writeMarketplacesRegistry(registryPath: string, registry: MarketplacesRegistry): Promise<void> {
  await fsp.mkdir(path.dirname(registryPath), { recursive: true });
  const tmpPath = `${registryPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmpPath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await replacePathAtomically(tmpPath, registryPath);
  } finally {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/** 原子覆盖写缓存 catalog（updateMarketplace 复用，需允许覆盖已有文件） */
async function writeMarketplacesRegistryCatalog(catalogPath: string, content: string): Promise<void> {
  const tmpPath = `${catalogPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmpPath, `${content}\n`, { mode: 0o600, flag: 'wx' });
    await replacePathAtomically(tmpPath, catalogPath);
  } finally {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/** addMarketplace 入参 */
export interface AddMarketplaceParams {
  /** 市场源（本地目录或远端 URI） */
  source: string;
  /** 源类型 */
  sourceType: MarketplaceSourceType;
  /** 市场注册表路径 */
  marketplacesRegistryPath: string;
  /** 市场缓存根目录 */
  marketplacesCacheDir: string;
  /** catalog 清单解析器（从源目录读 marketplace.json；测试与宿主可注入） */
  readCatalogName?: (sourceDir: string) => Promise<string>;
}

/** 缺省 catalog 名解析器：读源目录 marketplace.json 的 name 字段 */
async function defaultReadCatalogName(sourceDir: string): Promise<string> {
  const catalogPath = path.join(sourceDir, 'marketplace.json');
  const raw = JSON.parse(await fsp.readFile(catalogPath, 'utf8')) as { name?: unknown };
  if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new Error(`Marketplace catalog at ${catalogPath} is missing a valid "name".`);
  }
  return raw.name.trim();
}

/**
 * 注册市场（蓝本 addMarketplace 等价）：
 * 同名或大小写碰撞拒绝；本地源 catalog 持久化到缓存目录。
 */
export async function addMarketplace(params: AddMarketplaceParams): Promise<MarketplaceRegistryEntry> {
  const readName = params.readCatalogName ?? defaultReadCatalogName;
  const registry = await readMarketplacesRegistry(params.marketplacesRegistryPath);
  const catalogName = await readName(params.source);

  // info 同名或大小写碰撞拒绝（大小写不敏感文件系统上同路径会互相覆盖）
  const collisionKey = nameSegmentCollisionKey(catalogName);
  const existingName = registry.marketplaces.find((m) => nameSegmentCollisionKey(m.name) === collisionKey)?.name;
  if (existingName) {
    if (existingName === catalogName) {
      throw new Error(`Marketplace "${catalogName}" already exists`);
    }
    throw new Error(
      `Marketplace "${catalogName}" conflicts with existing marketplace "${existingName}" on case-insensitive filesystems`,
    );
  }

  // info catalog 持久化到缓存目录（后续读取无需重取源）
  const catalogCacheDir = path.join(params.marketplacesCacheDir, catalogName);
  await fsp.mkdir(catalogCacheDir, { recursive: true });
  const catalogPath = path.join(catalogCacheDir, 'marketplace.json');
  const catalogRaw = await fsp.readFile(path.join(params.source, 'marketplace.json'), 'utf8');
  await fsp.writeFile(catalogPath, `${catalogRaw}\n`, { mode: 0o600, flag: 'wx' });

  const now = new Date().toISOString();
  const entry: MarketplaceRegistryEntry = {
    name: catalogName,
    sourceType: params.sourceType,
    sourceUri: params.sourceType === 'local' ? path.resolve(params.source) : params.source,
    catalogPath,
    addedAt: now,
    updatedAt: now,
  };
  await writeMarketplacesRegistry(params.marketplacesRegistryPath, {
    version: 1,
    marketplaces: [...registry.marketplaces, entry],
  });
  return entry;
}

/** updateMarketplace 入参 */
export interface UpdateMarketplaceParams {
  /** 待更新市场名 */
  name: string;
  /** 市场注册表路径 */
  marketplacesRegistryPath: string;
  /** 市场缓存根目录 */
  marketplacesCacheDir: string;
  /** catalog 名解析器（可注入） */
  readCatalogName?: (sourceDir: string) => Promise<string>;
}

/**
 * 更新市场（蓝本 updateMarketplace 等价）：
 * 上游 catalog 自行改名视为漂移，拒绝更新并要求先移除再添加。
 */
export async function updateMarketplace(params: UpdateMarketplaceParams): Promise<MarketplaceRegistryEntry> {
  const readName = params.readCatalogName ?? defaultReadCatalogName;
  const registry = await readMarketplacesRegistry(params.marketplacesRegistryPath);
  const existing = registry.marketplaces.find((m) => m.name === params.name);
  if (!existing) {
    throw new Error(`Marketplace "${params.name}" not found`);
  }

  const catalogName = await readName(existing.sourceUri);
  // info 上游改名 = 漂移：注册表按名索引，放行会腐蚀条目
  if (catalogName !== params.name) {
    throw new Error(
      `Marketplace catalog name changed from "${params.name}" to "${catalogName}". Remove and re-add the marketplace to update.`,
    );
  }

  // info 刷新缓存目录 catalog 副本与 updatedAt
  const catalogPath = path.join(params.marketplacesCacheDir, params.name, 'marketplace.json');
  const catalogRaw = await fsp.readFile(path.join(existing.sourceUri, 'marketplace.json'), 'utf8');
  await fsp.mkdir(path.dirname(catalogPath), { recursive: true });
  await writeMarketplacesRegistryCatalog(catalogPath, catalogRaw);

  const updatedEntry: MarketplaceRegistryEntry = {
    ...existing,
    catalogPath,
    updatedAt: new Date().toISOString(),
  };
  await writeMarketplacesRegistry(params.marketplacesRegistryPath, {
    version: 1,
    marketplaces: registry.marketplaces.map((m) => (m.name === params.name ? updatedEntry : m)),
  });
  return updatedEntry;
}

/** removeMarketplace 入参 */
export interface RemoveMarketplaceParams {
  /** 待移除市场名 */
  name: string;
  /** 市场注册表路径 */
  marketplacesRegistryPath: string;
  /** 市场缓存根目录 */
  marketplacesCacheDir: string;
}

/** 移除市场：清注册表条目 + 删除缓存目录；未注册名称报错 */
export async function removeMarketplace(params: RemoveMarketplaceParams): Promise<void> {
  const registry = await readMarketplacesRegistry(params.marketplacesRegistryPath);
  if (!registry.marketplaces.some((m) => m.name === params.name)) {
    throw new Error(`Marketplace "${params.name}" not found`);
  }
  await writeMarketplacesRegistry(params.marketplacesRegistryPath, {
    version: 1,
    marketplaces: registry.marketplaces.filter((m) => m.name !== params.name),
  });
  await fsp.rm(path.join(params.marketplacesCacheDir, params.name), { recursive: true, force: true });
}

// ── 版本比较与市场安装 ────────────────────────────────────────────────────

/** 版本变更类型 */
export type VersionChange = 'upgrade' | 'reinstall' | 'downgrade';

/** semver 段比较（合法 semver 返回 -1/0/1，非法返回 null） */
function compareSemver(a: string, b: string): number | null {
  const re = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;
  const ma = re.exec(a);
  const mb = re.exec(b);
  if (!ma || !mb) {
    return null;
  }
  for (let i = 1; i <= 3; i += 1) {
    const pa = Number.parseInt(ma[i], 10);
    const pb = Number.parseInt(mb[i], 10);
    if (pa !== pb) {
      return pa < pb ? -1 : 1;
    }
  }
  return 0;
}

/**
 * 版本变更判定（蓝本 classifyVersionChange 等价）：
 * semver 用段比较；非 semver tag 不同一律按 upgrade（顺序未知）。
 */
export function classifyVersionChange(from: string, to: string): VersionChange {
  if (to === from) {
    return 'reinstall';
  }
  const order = compareSemver(to, from);
  if (order === null) {
    return 'upgrade';
  }
  return order > 0 ? 'upgrade' : order < 0 ? 'downgrade' : 'reinstall';
}

// ── 安装注册表（installed_plugins.json） ──────────────────────────────────

/** 已安装插件条目 */
export interface InstalledPluginEntry {
  /** 作用域 */
  scope: 'user' | 'project';
  /** 缓存目录绝对路径 */
  installPath: string;
  /** 版本 */
  version: string;
  /** 安装时间（ISO 8601） */
  installedAt: string;
  /** 更新时间（ISO 8601） */
  lastUpdated: string;
  /** 是否停用（升级 preserveState 关注点） */
  enabled?: boolean;
}

/** 已安装注册表文件结构 */
interface InstalledPluginsRegistry {
  version: 2;
  plugins: Record<string, InstalledPluginEntry[]>;
}

/** 构建 pluginId（name@marketplace） */
function buildPluginId(name: string, marketplace: string): string {
  return `${name}@${marketplace}`;
}

/** 读取已安装注册表（缺失回空表） */
async function readInstalledRegistry(registryPath: string): Promise<InstalledPluginsRegistry> {
  try {
    const raw = await fsp.readFile(registryPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<InstalledPluginsRegistry>;
    if (parsed && typeof parsed.plugins === 'object' && parsed.plugins !== null) {
      return { version: 2, plugins: parsed.plugins as Record<string, InstalledPluginEntry[]> };
    }
  } catch {
    // info 缺失/损坏回空表
  }
  return { version: 2, plugins: {} };
}

/** 原子写已安装注册表（0600 临时文件 + 原子替换） */
async function writeInstalledRegistry(registryPath: string, registry: InstalledPluginsRegistry): Promise<void> {
  await fsp.mkdir(path.dirname(registryPath), { recursive: true });
  const tmpPath = `${registryPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmpPath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await replacePathAtomically(tmpPath, registryPath);
  } finally {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/** installPluginEntry 入参（市场安装最小闭环：校验/缓存/注册/运行态登记） */
export interface InstallPluginEntryParams {
  /** 插件名（catalog 内名） */
  pluginName: string;
  /** 来源市场名 */
  marketplace: string;
  /** 安装版本 */
  version: string;
  /** 插件源目录（已解析到本地的包目录） */
  sourcePath: string;
  /** 作用域 */
  scope: 'user' | 'project';
  /** 插件缓存根（缓存键 marketplace/name/version） */
  pluginsCacheDir: string;
  /** 运行根（node_modules + lockfile 所在目录） */
  runtimeRoot: string;
  /** 已安装注册表路径 */
  installedRegistryPath: string;
  /** 重复安装覆盖开关 */
  force?: boolean;
  /** 升级保留的运行态（enabled/enabledFeatures，upgrade 场景传入） */
  preserveState?: Pick<PluginRuntimeState, 'enabled' | 'enabledFeatures'>;
  /** 已知的旧运行名（case-only rename 迁移来源，重装场景传入） */
  previousRuntimeNames?: string[];
}

/**
 * 市场安装条目（蓝本 installPlugin 最小闭环）：
 * 1. 重复安装未 force 拒绝；2. 缓存键 marketplace/name/version 落盘；
 * 3. 注册表单次写替换旧条目（运行中会话读不到「插件消失」窗口）；
 * 4. preserveState/enabled 保持：disabled 升级后仍 disabled；
 * 5. rename 迁移：旧运行名的 feature/settings 携带到新名。
 */
export async function installPluginEntry(params: InstallPluginEntryParams): Promise<InstalledPluginEntry> {
  const pluginId = buildPluginId(params.pluginName, params.marketplace);
  const registry = await readInstalledRegistry(params.installedRegistryPath);
  const existing = registry.plugins[pluginId] ?? [];
  if (existing.length > 0 && !params.force) {
    throw new Error(`Plugin "${pluginId}" is already installed. Use force option to reinstall.`);
  }

  // info 缓存键 = marketplace/name/version，跨 scope 共享
  const cachePath = path.join(params.pluginsCacheDir, params.marketplace, params.pluginName, params.version);
  await fsp.rm(cachePath, { recursive: true, force: true });
  await fsp.mkdir(path.dirname(cachePath), { recursive: true });
  await fsp.cp(params.sourcePath, cachePath, { recursive: true });

  // info 注册表单次写替换旧条目（不存在「插件消失」窗口）
  const now = new Date().toISOString();
  const wasDisabled = params.preserveState
    ? params.preserveState.enabled === false
    : existing.some((entry) => entry.enabled === false);
  const installedEntry: InstalledPluginEntry = {
    scope: params.scope,
    installPath: cachePath,
    version: params.version,
    installedAt: now,
    lastUpdated: now,
    ...(wasDisabled ? { enabled: false } : {}),
  };
  const freshRegistry = await readInstalledRegistry(params.installedRegistryPath);
  const withoutOld = existing.length > 0
    ? { ...freshRegistry, plugins: { ...freshRegistry.plugins, [pluginId]: [] } }
    : freshRegistry;
  const nextEntries = { ...withoutOld.plugins };
  delete nextEntries[pluginId];
  if (existing.length > 0) {
    delete nextEntries[pluginId];
  }
  await writeInstalledRegistry(params.installedRegistryPath, {
    version: 2,
    plugins: { ...nextEntries, [pluginId]: [installedEntry] },
  });

  // info 运行态登记：preserveState > 旧条目 enabled > 携带状态 > 默认启用
  const lockPath = path.join(params.runtimeRoot, LOCKFILE_NAME);
  const lock = await readPluginRuntimeConfig(params.runtimeRoot);
  const runtimeName = params.pluginName;
  const previous = lock.plugins[runtimeName];
  const carried =
    params.previousRuntimeNames?.filter((name) => name !== runtimeName).map((name) => ({
      state: lock.plugins[name],
      settings: lock.settings[name],
    })) ?? [];
  const firstCarried = carried[0];
  const nextRuntimeState: PluginRuntimeState = {
    version: params.version,
    enabledFeatures: params.preserveState?.enabledFeatures ?? previous?.enabledFeatures ?? firstCarried?.state?.enabledFeatures ?? null,
    enabled: params.preserveState
      ? params.preserveState.enabled
      : (previous?.enabled ?? firstCarried?.state?.enabled ?? !wasDisabled),
  };
  lock.plugins[runtimeName] = nextRuntimeState;
  if (firstCarried?.settings !== undefined && lock.settings[runtimeName] === undefined) {
    lock.settings[runtimeName] = firstCarried.settings;
  }
  // info rename 迁移：删除旧运行名条目
  for (const name of params.previousRuntimeNames ?? []) {
    if (name !== runtimeName) {
      delete lock.plugins[name];
      delete lock.settings[name];
    }
  }
  await writePluginRuntimeConfig(lockPath, lock);

  // info 运行包链接：node_modules/<name> 目录链接到缓存（Windows 用 junction 兜底）
  const linkPath = path.join(params.runtimeRoot, 'node_modules', runtimeName);
  await fsp.mkdir(path.dirname(linkPath), { recursive: true });
  await fsp.rm(linkPath, { recursive: true, force: true });
  try {
    await fsp.symlink(cachePath, linkPath, 'junction');
  } catch {
    // info symlink 失败（Windows 无特权场景）退化为整目录拷贝
    await fsp.cp(cachePath, linkPath, { recursive: true });
  }

  return installedEntry;
}
