/**
 * PluginManagerService — IDE 插件容器管理（扫描/安装/启停/运行态聚合）
 *
 * 插件 = 能力容器（skills + commands 两类贡献；MCP server 贡献由清单声明、
 * 面板经既有 settings pluginMcpOverrides 门控），磁盘约定见 pluginCore.ts。
 * 一期市场：仅本地目录市场（marketplace.json 清单）；github/git/npm 源列二期。
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from 'electron';
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import { parsePluginManifest, type ParsedPluginManifest } from './pluginCore';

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
}

/** 市场记录（一期仅本地目录市场） */
export interface MarketplaceRecord {
  /** 市场名（目录名或用户指定名） */
  name: string;
  /** 市场根目录（绝对路径） */
  rootDir: string;
  /** 清单文件绝对路径 */
  manifestPath: string;
  /** 添加时间 */
  addedAt: number;
}

/** 市场清单（marketplace.json，宽松解析） */
interface MarketplaceManifest {
  name?: string;
  description?: string;
  plugins?: Array<{
    name?: string;
    description?: string;
    version?: string;
    category?: string;
    tags?: string[];
    source?: string;
  }>;
}

/** 插件存储快照 */
interface PluginStoreSnapshot {
  installed: InstalledPluginRecord[];
  marketplaces: MarketplaceRecord[];
  /** 用户插件根目录（空串 = 使用默认） */
  userPluginsRoot: string;
}

/** 默认用户插件根（userData/async-plugins） */
const getDefaultUserPluginsRoot = (): string =>
  path.join(app.getPath('userData'), 'yuna-plugins');

/** 市场清单文件名约定 */
const MARKETPLACE_MANIFEST_NAME = 'marketplace.json';

/** 插件存储（electron-store 单键） */
const pluginStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-plugins',
});

/** 读取快照（缺省兜底） */
function readSnapshot(): PluginStoreSnapshot {
  const raw = pluginStore.get(StoreStorageKey.IdeYunaPluginStore) as
    | Partial<PluginStoreSnapshot>
    | undefined;
  return {
    installed: Array.isArray(raw?.installed) ? raw.installed : [],
    marketplaces: Array.isArray(raw?.marketplaces) ? raw.marketplaces : [],
    userPluginsRoot: typeof raw?.userPluginsRoot === 'string' ? raw.userPluginsRoot : '',
  };
}

/** 写入快照 */
function writeSnapshot(snapshot: PluginStoreSnapshot): void {
  pluginStore.set(StoreStorageKey.IdeYunaPluginStore, snapshot as unknown as Record<string, unknown>);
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

/** 读取项目插件根（工作区 .yuna/plugins；无工作区返回 null） */
export async function getProjectPluginsRoot(): Promise<string | null> {
  // info 动态 import 规避循环依赖（workspaceRpc → ideChatService ↔ plugin 域无环，此处动态取工作区）
  try {
    const { readIdeWorkspaceRoot } = (await import(
      '../../../nodeServer/server/ideAsync/workspaceRpc'
    )) as {
      readIdeWorkspaceRoot: () => string | null;
    };
    const root = readIdeWorkspaceRoot();
    return root ? path.join(root, '.yuna', 'plugins') : null;
  } catch {
    return null;
  }
}

/** 按目录扫描单个插件（清单解析失败返回 null） */
async function scanPluginAt(dirAbs: string, scope: 'user' | 'project'): Promise<InstalledPluginRecord | null> {
  const manifestPath = path.join(dirAbs, 'async.plugin.json');
  let raw: string;
  try {
    raw = await fs.readFile(manifestPath, 'utf-8');
  } catch {
    return null;
  }
  const parsed = parsePluginManifest(path.basename(dirAbs), raw);
  if (!parsed.ok) {
    return null;
  }
  return {
    id: parsed.pluginId,
    dirName: path.basename(dirAbs),
    pluginName: parsed.name,
    displayName: parsed.name,
    marketplaceName: null,
    scope,
    installDir: dirAbs,
    enabled: true,
    version: parsed.version,
    description: parsed.description,
    sourceKind: 'local',
  };
}

/** 扫描某根目录下全部插件目录 */
async function scanPluginsRoot(rootAbs: string, scope: 'user' | 'project'): Promise<InstalledPluginRecord[]> {
  let entries: Array<{ name: string; isDirectory: boolean }>;
  try {
    entries = (await fs.readdir(rootAbs, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => ({ name: e.name, isDirectory: true }));
  } catch {
    return [];
  }
  const found: InstalledPluginRecord[] = [];
  for (const entry of entries) {
    const record = await scanPluginAt(path.join(rootAbs, entry.name), scope);
    if (record) {
      found.push(record);
    }
  }
  return found;
}

/**
 * 扫描全部已安装插件（磁盘事实 + 存储启停偏好合并）
 * 磁盘新发现的插件默认启用；存储中已卸载（目录已删）记录自然消失
 */
export async function scanInstalledPlugins(): Promise<InstalledPluginRecord[]> {
  const snapshot = readSnapshot();
  const roots: Array<{ root: string; scope: 'user' | 'project' }> = [
    { root: getUserPluginsRoot(), scope: 'user' },
  ];
  const projectRoot = await getProjectPluginsRoot();
  if (projectRoot) {
    roots.push({ root: projectRoot, scope: 'project' });
  }
  const found: InstalledPluginRecord[] = [];
  for (const item of roots) {
    found.push(...(await scanPluginsRoot(item.root, item.scope)));
  }
  // info 合并启停偏好（以 installDir 为键）
  const prefByDir = new Map(snapshot.installed.map((r) => [r.installDir, r]));
  return found.map((record) => {
    const prev = prefByDir.get(record.installDir);
    return prev ? { ...record, enabled: prev.enabled } : record;
  });
}

/** 目录内扫描技能（<dir>/<skillsDir>/<slug>/SKILL.md；复用磁盘技能解析语义） */
async function scanSkillsInDir(
  pluginDir: string,
  skillsDirName: string,
  plugin: { id: string; pluginName: string; installDir: string },
): Promise<Array<Record<string, unknown>>> {
  const skillsDir = path.join(pluginDir, skillsDirName);
  const skills: Array<Record<string, unknown>> = [];
  let slugs: string[] = [];
  try {
    slugs = (await fs.readdir(skillsDir, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return skills;
  }
  for (const slug of slugs) {
    const skillAbs = path.join(skillsDir, slug, 'SKILL.md');
    try {
      const content = await fs.readFile(skillAbs, 'utf-8');
      skills.push({
        id: `plugin-${plugin.id}-${slug}`,
        slug,
        name: slug,
        description: '',
        content,
        enabled: true,
        origin: 'plugin',
        pluginSourceName: plugin.pluginName,
        pluginSourceRelPath: `${skillsDirName}/${slug}/SKILL.md`,
        pluginRootAbs: plugin.installDir,
        pluginSourceKind: 'skill',
      });
    } catch {
      continue;
    }
  }
  return skills;
}

/**
 * 构建运行态（扫描全部启用插件并聚合三类贡献）
 * MCP server 贡献：清单 marketplace 声明暂缺，一期由宿主 McpService 提供（面板 override 门控）
 */
export async function buildPluginRuntimeState(): Promise<{
  plugins: Array<Record<string, unknown>>;
  skills: Array<Record<string, unknown>>;
  commands: Array<Record<string, unknown>>;
  mcpServers: Array<Record<string, unknown>>;
}> {
  const installed = await scanInstalledPlugins();
  const plugins: Array<Record<string, unknown>> = [];
  const allSkills: Array<Record<string, unknown>> = [];
  const allCommands: Array<Record<string, unknown>> = [];
  const allMcpServers: Array<Record<string, unknown>> = [];
  for (const record of installed) {
    if (!record.enabled) {
      continue;
    }
    const manifestPath = path.join(record.installDir, 'async.plugin.json');
    let parsed: ParsedPluginManifest;
    try {
      parsed = parsePluginManifest(record.dirName, await fs.readFile(manifestPath, 'utf-8'));
    } catch {
      continue;
    }
    if (!parsed.ok) {
      continue;
    }
    const skills = await scanSkillsInDir(record.installDir, parsed.skillsDir, {
      id: record.id,
      pluginName: record.pluginName,
      installDir: record.installDir,
    });
    const commands = parsed.commands.map((cmd) => ({
      ...cmd,
      origin: 'plugin',
      pluginSourceName: record.pluginName,
      pluginRootAbs: record.installDir,
    }));
    const pluginView = {
      pluginId: record.id,
      pluginName: record.pluginName,
      installDir: record.installDir,
      scope: record.scope,
      skills,
      commands,
      mcpServers: [],
    };
    plugins.push(pluginView);
    allSkills.push(...skills);
    allCommands.push(...commands);
  }
  return { plugins, skills: allSkills, commands: allCommands, mcpServers: allMcpServers };
}

/**
 * 本地目录安装（复制目录到指定域插件根）
 * scope=user（默认）落用户根；scope=project 落工作区 .yuna/plugins，无工作区报 project-scope-requires-workspace
 */
export async function installPluginFromDirectory(
  sourceDir: string,
  scope: 'user' | 'project' = 'user',
): Promise<{ ok: boolean; error?: string }> {
  const manifestPath = path.join(sourceDir, 'async.plugin.json');
  let raw: string;
  try {
    raw = await fs.readFile(manifestPath, 'utf-8');
  } catch {
    return { ok: false, error: 'manifest-not-found' };
  }
  const parsed = parsePluginManifest(path.basename(sourceDir), raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error ?? 'invalid-manifest' };
  }
  // info 解析目标根：project 域取工作区插件根（可能为 null），user 域取用户插件根
  const targetRoot = scope === 'project' ? await getProjectPluginsRoot() : getUserPluginsRoot();
  if (!targetRoot) {
    return { ok: false, error: 'project-scope-requires-workspace' };
  }
  const targetDir = path.join(targetRoot, path.basename(sourceDir));
  try {
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    await fs.cp(sourceDir, targetDir, { recursive: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  return { ok: true };
}

/** 设置启用状态（按 installDir 定位记录偏好） */
export async function setPluginEnabled(installDir: string, enabled: boolean): Promise<void> {
  const snapshot = readSnapshot();
  const existing = snapshot.installed.find((r) => r.installDir === installDir);
  if (existing) {
    existing.enabled = enabled;
  } else {
    // info 磁盘扫描型记录尚无偏好条目：从磁盘扫描结果补一条
    const projectRoot = await getProjectPluginsRoot();
    const record = await scanPluginAt(
      installDir,
      projectRoot && installDir.startsWith(projectRoot) ? 'project' : 'user',
    );
    if (record) {
      record.enabled = enabled;
      snapshot.installed.push(record);
    }
  }
  writeSnapshot(snapshot);
}

/** 卸载插件（删除目录 + 清除记录） */
export async function uninstallPlugin(installDir: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await fs.rm(installDir, { recursive: true, force: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const snapshot = readSnapshot();
  snapshot.installed = snapshot.installed.filter((r) => r.installDir !== installDir);
  writeSnapshot(snapshot);
  return { ok: true };
}

/** 添加本地目录市场（读取 marketplace.json 清单） */
export async function addLocalMarketplace(inputPath: string): Promise<{ ok: boolean; error?: string; name?: string }> {
  const manifestPath = path.join(inputPath, MARKETPLACE_MANIFEST_NAME);
  let raw: string;
  try {
    raw = await fs.readFile(manifestPath, 'utf-8');
  } catch {
    return { ok: false, error: 'marketplace-manifest-not-found' };
  }
  let manifest: MarketplaceManifest;
  try {
    manifest = JSON.parse(raw) as MarketplaceManifest;
  } catch {
    return { ok: false, error: 'marketplace-manifest-invalid' };
  }
  const name = (manifest.name || path.basename(inputPath)).trim();
  const snapshot = readSnapshot();
  if (snapshot.marketplaces.some((m) => m.name === name)) {
    return { ok: false, error: 'marketplace-already-exists' };
  }
  snapshot.marketplaces.push({
    name,
    rootDir: inputPath,
    manifestPath,
    addedAt: Date.now(),
  });
  writeSnapshot(snapshot);
  return { ok: true, name };
}

/** 构建市场视图列表（含每个市场下的插件清单） */
export async function listMarketplaces(): Promise<Array<Record<string, unknown>>> {
  const snapshot = readSnapshot();
  const views: Array<Record<string, unknown>> = [];
  for (const market of snapshot.marketplaces) {
    let manifest: MarketplaceManifest | null = null;
    try {
      manifest = JSON.parse(await fs.readFile(market.manifestPath, 'utf-8')) as MarketplaceManifest;
    } catch {
      views.push({
        name: market.name,
        description: null,
        sourceKind: 'directory',
        sourceLabel: market.rootDir,
        installLocation: market.rootDir,
        manifestPath: market.manifestPath,
        pluginCount: 0,
        isLocal: true,
        canRefresh: true,
        plugins: [],
        error: 'marketplace-manifest-unreadable',
      });
      continue;
    }
    const pluginViews = (manifest.plugins ?? []).map((p) => ({
      name: p.name ?? '',
      description: p.description ?? null,
      version: p.version ?? null,
      category: p.category ?? null,
      tags: Array.isArray(p.tags) ? p.tags : [],
      sourceKind: 'relative',
      installs: [] as Array<Record<string, unknown>>,
    }));
    views.push({
      name: market.name,
      description: manifest.description ?? null,
      sourceKind: 'directory',
      sourceLabel: market.rootDir,
      installLocation: market.rootDir,
      manifestPath: market.manifestPath,
      pluginCount: pluginViews.length,
      isLocal: true,
      canRefresh: true,
      plugins: pluginViews,
      error: null,
    });
  }
  return views;
}

/** 移除市场（仅移除记录，不动已安装插件目录） */
export async function removeMarketplace(name: string): Promise<boolean> {
  const snapshot = readSnapshot();
  const before = snapshot.marketplaces.length;
  snapshot.marketplaces = snapshot.marketplaces.filter((m) => m.name !== name);
  writeSnapshot(snapshot);
  return snapshot.marketplaces.length < before;
}

/** 设置用户插件根目录（reset=true 回落默认） */
export function setUserPluginsRoot(dir: string | null): void {
  const snapshot = readSnapshot();
  snapshot.userPluginsRoot = dir ?? '';
  writeSnapshot(snapshot);
}

/** 清空插件存储（IDE 数据目录重置用：已安装/市场/自定义根一并复位） */
export function clearIdePluginStore(): void {
  pluginStore.delete(StoreStorageKey.IdeYunaPluginStore);
}

/** 重新扫描本地市场清单（重读 manifest；返回市场数，清单读失败记为错误视图不抛异常） */
export async function refreshMarketplaces(): Promise<number> {
  const views = await listMarketplaces();
  return views.length;
}

/** 面板状态组装（getState 数据源） */
export async function getPluginPanelState(): Promise<{
  userPluginsRoot: string;
  defaultUserPluginsRoot: string;
  userPluginsRootCustomized: boolean;
  projectPluginsRoot: string | null;
  installed: InstalledPluginRecord[];
  marketplaces: Array<Record<string, unknown>>;
}> {
  const [installed, marketplaces] = await Promise.all([
    scanInstalledPlugins(),
    listMarketplaces(),
  ]);
  return {
    userPluginsRoot: getUserPluginsRoot(),
    defaultUserPluginsRoot: getDefaultUserPluginsRoot(),
    userPluginsRootCustomized: isUserPluginsRootCustomized(),
    projectPluginsRoot: await getProjectPluginsRoot(),
    installed,
    marketplaces,
  };
}
