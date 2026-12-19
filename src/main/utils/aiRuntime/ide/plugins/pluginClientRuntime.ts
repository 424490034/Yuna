/**
 * pluginClientRuntime — 插件客户端清单的宿主侧组装（有 IO）。
 *
 * 从安装目录读出清单的 `client` 段（自有格式 async.plugin.json 或双生态根清单均可），
 * 结合 nodeServer 基址算出源码分发地址，产出渲染层可直接消费的描述符。
 *
 * 用途：`plugins:getClientEntries` RPC 供渲染层启动时批量拉取并激活槽位。
 * 高频只读结果（声明/入口状态/视图/行包）按文件戳缓存，文件变化后自动重建。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  claudePluginManifestCandidatePaths,
  pluginManifestCandidatePaths,
  readJsonFile,
  resolveClaudePluginManifestPathSync,
  resolvePluginManifestPathSync,
  isLegacyYunaManifestPath,
} from './pluginFs';
import {
  buildPluginClientEntryUrl,
  parsePluginClientDeclaration,
  resolveDshClientEntryForPackage,
  type PluginClientDeclaration,
} from './pluginClientManifestCore';
import { buildContributionKey } from './pluginContribution';
import { listMountedBundleRows } from './cordis/services/cordisBundleMount';
import {
  buildFilesStamp,
  getBundleDirsCacheMap,
  getBundleEntriesCacheMap,
  getClientEntryViewCacheMap,
  getDeclarationCacheMap,
  getNormalizedDirKey,
  getStampedValue,
  invalidateBundleRowCaches,
  readEntryFileState,
  setStampedValue,
  type BundleEntryCacheEntry,
} from './pluginClientRuntimeCache';

/** 客户端入口描述符（渲染层输入） */
export interface PluginClientEntryView {
  /** 插件 id（贡献键，渲染层回收用） */
  pluginId: string;
  /** 插件展示名 */
  pluginName: string;
  /** 包名（package.json name；同步配置按包名寻址） */
  packageName?: string;
  /** 安装目录 */
  installDir: string;
  /** 客户端入口源码地址 */
  entryUrl: string;
  /** 声明要挂载的槽位 id */
  declaredSlots: string[];
  /** 官方 dsh.client.inject 包名依赖边（渲染层模块图共享依赖表消费） */
  inject?: string[];
  /** 官方 dsh.client.external 精确模块表请求 */
  external?: string[];
  /** 官方 dsh.client.immediately 一阶段预取 */
  immediately?: boolean;
  /** 官方 dsh.client.isolation（style 域 → 渲染层 scoped style；script 域宿主告警降级） */
  isolation?: 'script' | 'style' | 'scriptandstyle';
  /** 顶层 volatile 配置的浏览器同步值（由入口装配层按包名附带，视图缓存本身不携带） */
  config?: Record<string, unknown>;
}

/**
 * 合并插件与 bundle 行客户端入口，并按安装目录去重。
 *
 * 同一个插件包可能同时来自「已安装插件记录」和 bundle patch 的多个组合行（主行、
 * 子路径行都会解析回同一个 package.json）。客户端声明属于包而非 loader 行，重复下发
 * 会让同一模块 apply 两次并触发槽位冲突；这里保留先出现的描述符，让已安装插件记录
 * 携带的同步配置优先。
 *
 * @param primary 已安装插件入口
 * @param additional bundle 行入口
 * @returns 目录唯一的客户端入口清单
 */
export function mergePluginClientEntries(
  primary: readonly PluginClientEntryView[],
  additional: readonly PluginClientEntryView[],
): PluginClientEntryView[] {
  const seen = new Set<string>();
  const merged: PluginClientEntryView[] = [];
  for (const entry of [...primary, ...additional]) {
    const key = getNormalizedDirKey(entry.installDir);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(entry);
  }
  return merged;
}

/** 目录客户端声明相关文件集合（清单候选 + package.json 兜底） */
function declarationStampFiles(installDir: string): string[] {
  return [
    ...pluginManifestCandidatePaths(installDir),
    ...claudePluginManifestCandidatePaths(installDir),
    path.join(installDir, 'package.json'),
  ];
}

/**
 * 读取清单中的客户端声明（未缓存内部实现）
 *
 * @param installDir 插件安装目录
 * @returns 客户端声明；无声明或非法为 null
 */
function resolvePluginClientDeclaration(installDir: string): PluginClientDeclaration | null {
  const manifestPath = resolvePluginManifestPathSync(installDir);
  if (manifestPath) {
    const raw = readJsonFile<Record<string, unknown>>(manifestPath);
    const declaration = parsePluginClientDeclaration(raw?.client);
    if (declaration) {
      return declaration;
    }
    // info dsh 生态 client 段声明在 dsh.client 下（无 entry/slots 字段），按缺省入口合成
    const dshClient = (raw?.dsh as Record<string, unknown> | undefined)?.client;
    if (dshClient && typeof dshClient === 'object' && !Array.isArray(dshClient)) {
      const dshRecord = dshClient as Record<string, unknown>;
      if (dshRecord.platform === 'web') {
        const dshDeclaration = parsePluginClientDeclaration({
          // info 入口解析含文件存在性兜底（声明入口 → plugin/client.js → lib/client.js）
          entry: resolveDshClientEntryForPackage(raw, installDir) ?? 'lib/client.js',
          slots: [],
          // info 官方 dsh.client 字段透传（inject/external/immediately/isolation）
          ...(Array.isArray(dshRecord.inject) ? { inject: dshRecord.inject } : {}),
          ...(Array.isArray(dshRecord.external) ? { external: dshRecord.external } : {}),
          ...(dshRecord.immediately === true ? { immediately: true } : {}),
          ...(typeof dshRecord.isolation === 'string' ? { isolation: dshRecord.isolation } : {}),
        });
        if (dshDeclaration) {
          return dshDeclaration;
        }
      }
    }
  }
  // info 自有格式清单缺失 client 时再尝试双生态根清单（部分插件只在根 plugin.json 声明）
  if (manifestPath && isLegacyYunaManifestPath(manifestPath)) {
    const claudePath = resolveClaudePluginManifestPathSync(installDir);
    if (claudePath && claudePath !== manifestPath) {
      const raw = readJsonFile<Record<string, unknown>>(claudePath);
      const legacy = parsePluginClientDeclaration(raw?.client);
      if (legacy) {
        return legacy;
      }
    }
  }
  // info dsh 生态插件仅携带 package.json（无自有/双生态清单）：从 dsh.client 段兜底合成声明
  const packageJsonPath = path.join(installDir, 'package.json');
  const packageJson = readJsonFile<Record<string, unknown>>(packageJsonPath);
  if (packageJson) {
    const dshRoot = packageJson.dsh as Record<string, unknown> | undefined;
    const dshClient = dshRoot?.client;
    if (dshClient && typeof dshClient === 'object' && !Array.isArray(dshClient)) {
      const dshRecord = dshClient as Record<string, unknown>;
      if (dshRecord.platform === 'web') {
        return parsePluginClientDeclaration({
          // info 入口解析含文件存在性兜底（声明入口 → plugin/client.js → lib/client.js）
          entry: resolveDshClientEntryForPackage(packageJson, installDir) ?? 'lib/client.js',
          slots: [],
          // info 官方 dsh.client 字段透传（inject/external/immediately/isolation）
          ...(Array.isArray(dshRecord.inject) ? { inject: dshRecord.inject } : {}),
          ...(Array.isArray(dshRecord.external) ? { external: dshRecord.external } : {}),
          ...(dshRecord.immediately === true ? { immediately: true } : {}),
          ...(typeof dshRecord.isolation === 'string' ? { isolation: dshRecord.isolation } : {}),
        });
      }
    }
  }
  return null;
}

/**
 * 读取插件目录 package.json 的包名
 *
 * @param installDir 插件安装目录
 * @returns 包名；缺失或非法为 undefined
 */
function readPluginClientPackageName(installDir: string): string | undefined {
  const manifest = readJsonFile<{ name?: unknown }>(path.join(installDir, 'package.json'));
  return typeof manifest?.name === 'string' && manifest.name.trim() ? manifest.name.trim() : undefined;
}

/**
 * 读取插件清单中的客户端声明（按目录与清单候选文件戳缓存）
 *
 * 自有格式取顶层 client 字段；双生态清单取根清单 client 字段；
 * dsh 生态清单取 dsh.client 段（platform web，入口缺省 lib/client.js，槽位不限）。
 *
 * @param installDir 插件安装目录
 * @returns 客户端声明；无声明或非法为 null
 */
export function readPluginClientDeclaration(
  installDir: string,
): PluginClientDeclaration | null {
  const key = getNormalizedDirKey(installDir);
  const stamp = buildFilesStamp(declarationStampFiles(installDir));
  const cached = getStampedValue(getDeclarationCacheMap(), key, stamp);
  if (cached) {
    return cached.value;
  }
  const declaration = resolvePluginClientDeclaration(installDir);
  setStampedValue(getDeclarationCacheMap(), key, stamp, declaration);
  return declaration;
}

/**
 * 读取入口文件的 URL 修订号（按入口路径与文件戳缓存）
 *
 * @param entryFile 入口文件绝对路径
 * @returns 修订号；入口缺失或非法为 undefined
 */
export function readPluginClientEntryRev(entryFile: string): string | undefined {
  return readEntryFileState(entryFile).state.rev;
}

/** 判断行是否为官方 dsh-base 行（按真实包名判定，兼容绝对路径行名） */
function isDshBaseRow(row: ResolvedBundleRow): boolean {
  const packageName = row.packageName ?? row.name;
  return packageName === '@deepseek-ai/dsh-base' || packageName.startsWith('@deepseek-ai/dsh-base/');
}

/**
 * 组装单个插件的客户端入口描述符
 *
 * @param params 安装目录、展示名、nodeServer 基址与作用域
 * @returns 描述符；无客户端声明或地址非法为 null
 */
export function buildPluginClientEntryView(params: {
  /** 插件安装目录 */
  installDir: string;
  /** 插件展示名 */
  pluginName: string;
  /** 作用域（构造贡献键） */
  scope: 'user' | 'project';
  /** nodeServer 基址 */
  baseUrl: string;
  /** 调用窗口 id */
  yunaWinId?: string;
}): PluginClientEntryView | null {
  const declaration = readPluginClientDeclaration(params.installDir);
  if (!declaration) {
    return null;
  }
  // info 入口文件存在性门槛：清单声明了 client 但入口源码缺失（如纯 CLI 插件按 dsh.client
  //      兜底合成的入口）时不下发条目，避免渲染层 combo/file 请求 404 甚至 combo 整单失败
  const entryFile = path.resolve(params.installDir, declaration.entry);
  const entryState = readEntryFileState(entryFile);
  if (!entryState.state.valid) {
    return null;
  }
  const entryUrl = buildPluginClientEntryUrl({
    baseUrl: params.baseUrl,
    installDir: params.installDir,
    entry: declaration.entry,
    ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
  });
  if (!entryUrl) {
    return null;
  }
  const packageName = readPluginClientPackageName(params.installDir);
  return {
    pluginId: buildContributionKey(params.scope, params.installDir),
    pluginName: params.pluginName,
    ...(packageName ? { packageName } : {}),
    installDir: params.installDir,
    entryUrl,
    declaredSlots: declaration.slots,
    // info 官方 dsh.client 四字段透传（渲染层模块图/激活顺序消费；U7）
    ...(declaration.inject?.length ? { inject: declaration.inject } : {}),
    ...(declaration.external?.length ? { external: declaration.external } : {}),
    ...(declaration.immediately ? { immediately: true } : {}),
    // info isolation 透传（U-isolation）：渲染层按 style 域做 scoped style
    ...(declaration.isolation ? { isolation: declaration.isolation } : {}),
  };
}

/**
 * 组装并缓存单个插件入口视图（按目录/基址/窗口/作用域与清单和入口文件戳缓存）
 *
 * @param params 入口视图参数
 * @returns 描述符；无客户端声明或地址非法为 null
 */
export function buildPluginClientEntryViewCached(params: {
  /** 插件安装目录 */
  installDir: string;
  /** 插件展示名 */
  pluginName: string;
  /** 作用域（构造贡献键） */
  scope: 'user' | 'project';
  /** nodeServer 基址 */
  baseUrl: string;
  /** 调用窗口 id */
  yunaWinId?: string;
}): PluginClientEntryView | null {
  const declaration = readPluginClientDeclaration(params.installDir);
  const entryFile = declaration ? path.resolve(params.installDir, declaration.entry) : '';
  const stamp = buildFilesStamp([
    ...declarationStampFiles(params.installDir),
    ...(entryFile ? [entryFile] : []),
  ]);
  const key = [
    getNormalizedDirKey(params.installDir),
    params.baseUrl.trim(),
    params.yunaWinId ?? '',
    params.scope,
    params.pluginName,
  ].join('|');
  const cached = getClientEntryViewCacheMap().get(key);
  if (cached && cached.signature === stamp) {
    return cached.view;
  }
  const view = buildPluginClientEntryView(params);
  getClientEntryViewCacheMap().set(key, { signature: stamp, view });
  return view;
}

/** createRequire 锚点（CJS 构建下按本模块定位；官方组合行包在宿主 node_modules 解析） */
const requireForBundleRows = createRequire(__filename);

/** 可解析为行包目录的挂载行（含 package.json 路径） */
interface ResolvedBundleRow {
  /** 行 id */
  id: string;
  /** 行名（裸包名 / 绝对目录 / 绝对入口文件路径） */
  name: string;
  /** 真实包名（绝对入口文件路径行回填 package.json name） */
  packageName?: string;
  /** package.json 绝对路径 */
  packageJsonPath: string;
  /** 行包目录 */
  packageDir: string;
}

/**
 * 解析已挂载行对应的包目录（兼容三种行名形态）
 *
 * 行名形态：
 *   1. 裸包名（如 `@deepseek-ai/dsh-client-ui-plugin-market`）→ 宿主依赖树解析；
 *   2. 绝对目录（既有测试与部分行形态）→ 目录自身含 package.json 即采信；
 *   3. 绝对入口文件路径（用户插件 patch 行经 collectPluginBundleRows 解析为绝对路径）
 *      → 向上定位含 package.json 的包目录。
 *
 * 说明：本函数只做 stat/目录定位，不读取 package.json 内容（保持缓存读取次数口径）。
 *
 * @returns 解析成功的行清单（不可解析行跳过）
 */
function resolveMountedBundleRowDirs(): { rows: ResolvedBundleRow[]; files: string[] } {
  const rows: ResolvedBundleRow[] = [];
  const files: string[] = [];
  for (const row of listMountedBundleRows()) {
    if (!row.name || typeof row.name !== 'string') {
      continue;
    }
    const resolved = resolveMountedRowPackage(row.id, row.name);
    if (!resolved) {
      continue;
    }
    rows.push(resolved);
    files.push(resolved.packageJsonPath);
  }
  return { rows, files };
}

/**
 * 解析单个已挂载行的包目录
 *
 * @param rowId 行 id
 * @param rowName 行名（裸包名 / 绝对目录 / 绝对入口文件路径）
 * @returns 包解析结果；不可解析时 null
 */
function resolveMountedRowPackage(rowId: string, rowName: string): ResolvedBundleRow | null {
  const absoluteLike = path.isAbsolute(rowName) || /^[A-Za-z]:[\\/]/.test(rowName) || rowName.startsWith('\\\\');
  if (absoluteLike) {
    // info 形态三：绝对入口文件路径 → 向上定位含 package.json 的包目录
    const fromFile = locatePackageDirFromPath(path.resolve(rowName));
    if (!fromFile) {
      return null;
    }
    // info 绝对文件路径行回填真实包名（目录行保持既有口径，避免重复读 package.json）
    const packageName = fromFile.targetIsDirectory
      ? undefined
      : readPluginClientPackageName(fromFile.packageDir);
    return {
      id: rowId,
      name: rowName,
      ...(packageName ? { packageName } : {}),
      packageJsonPath: fromFile.packageJsonPath,
      packageDir: fromFile.packageDir,
    };
  }
  try {
    const packageJsonPath = requireForBundleRows.resolve(`${rowName}/package.json`);
    const packageDir = path.dirname(packageJsonPath);
    return { id: rowId, name: rowName, packageName: rowName, packageJsonPath, packageDir };
  } catch {
    // info 行包未落到宿主依赖树（如仅 Host 服务行）时跳过：该行本无 client 源码面
    return null;
  }
}

/**
 * 由绝对路径（目录或文件）向上定位最近的含 package.json 的包目录
 *
 * @param target 绝对路径（目录或文件）
 * @returns 包目录、package.json 路径与目标是否为目录；未找到时 null
 */
function locatePackageDirFromPath(
  target: string,
): { packageDir: string; packageJsonPath: string; targetIsDirectory: boolean } | null {
  let current: string;
  let targetIsDirectory: boolean;
  try {
    const stat = fs.statSync(target);
    targetIsDirectory = stat.isDirectory();
    current = targetIsDirectory ? target : path.dirname(target);
  } catch {
    // info 目标路径不存在时视为不可解析行（避免不存在的路径误匹配上级包目录）
    return null;
  }
  for (let dir = path.resolve(current); ; dir = path.dirname(dir)) {
    const packageJsonPath = path.join(dir, 'package.json');
    try {
      if (fs.statSync(packageJsonPath).isFile()) {
        return { packageDir: dir, packageJsonPath, targetIsDirectory };
      }
    } catch {
      // info 当前层无 package.json：继续向上
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
  }
}

/** 计算挂载行集合签名（行 id/名 + 包路径；仅用于缓存分桶） */
function bundleRowSetSignature(rows: readonly ResolvedBundleRow[]): string {
  return rows
    .map((row) => `${row.id}\u0001${row.name}\u0001${getNormalizedDirKey(row.packageDir)}`)
    .sort()
    .join('\u0002');
}

/**
 * 已挂载 bundle 组合行的 client 包目录清单（源码分发端点放行判定用）
 *
 * 行包落在宿主 node_modules 内（不在插件根内），分发端点对 getClientEntries
 * 下发的 bundle 行入口必须同样放行，否则 client 源码取不到（403）。
 * 与 buildBundleRowClientEntries 共用同一解析口径，避免两处判定漂移。
 *
 * @returns 行包目录绝对路径清单（不可解析行跳过）
 */
export function listBundleRowPackageDirs(): string[] {
  const { rows, files } = resolveMountedBundleRowDirs();
  const key = bundleRowSetSignature(rows);
  const stamp = buildFilesStamp(files);
  const cached = getStampedValue(getBundleDirsCacheMap(), key, stamp);
  if (cached) {
    return cached.value;
  }
  const dirs = rows.map((row) => row.packageDir);
  setStampedValue(getBundleDirsCacheMap(), key, stamp, dirs);
  return dirs;
}

/**
 * 组装已挂载 bundle 组合行的 client 入口（官方 client-modules「扫描 Loader 条目」语义）
 *
 * bundle patch 行（如 dsh-market 的 ui-plugin-market 行）是 cordis loader 条目而非
 * 独立安装目录：其 client 包按行包名从宿主 node_modules 解析，读包内 `dsh.client`
 * 声明（platform:'web'，入口缺省 lib/client.js）后并入渲染层激活清单。
 * 解析失败/无声明/入口缺失的行跳过（纯 Host 服务行没有 client 面，属常态）。
 *
 * @param params nodeServer 基址与调用窗口 id
 * @returns 行 client 入口清单（pluginId 为 `bundle:<行 id>` 贡献键）
 */
export function buildBundleRowClientEntries(params: {
  baseUrl: string;
  yunaWinId?: string;
}): PluginClientEntryView[] {
  const { rows, files } = resolveMountedBundleRowDirs();
  const key = bundleRowSetSignature(rows);
  const cached = getBundleEntriesCacheMap().get(key);
  if (cached) {
    const signature = [
      cached.value.entries.length.toString(),
      cached.value.files.join('\u0003'),
      buildFilesStamp(cached.value.files),
      params.baseUrl.trim(),
      params.yunaWinId ?? '',
    ].join('\u0004');
    if (cached.signature === signature) {
      return cached.value.entries;
    }
  }
  const entries: PluginClientEntryView[] = [];
  const watchedFiles: string[] = [...files];
  for (const row of rows) {
    if (isDshBaseRow(row)) {
      continue;
    }
    const declaration = readPluginClientDeclaration(row.packageDir);
    if (!declaration) {
      continue;
    }
    // info 行包入口文件存在性门槛（与 buildPluginClientEntryView 同口径）：
    //      声明了 dsh.client 但入口源码缺失的行包跳过，避免 combo 整单失败
    const rowEntryFile = path.resolve(row.packageDir, declaration.entry);
    watchedFiles.push(rowEntryFile);
    const rowEntryState = readEntryFileState(rowEntryFile);
    if (!rowEntryState.state.valid) {
      continue;
    }
    const entryUrl = buildPluginClientEntryUrl({
      baseUrl: params.baseUrl,
      installDir: row.packageDir,
      entry: declaration.entry,
      ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
    });
    if (!entryUrl) {
      continue;
    }
    entries.push({
      pluginId: `bundle:${row.id}`,
      pluginName: row.id,
      packageName: row.packageName ?? row.name,
      installDir: row.packageDir,
      entryUrl,
      declaredSlots: declaration.slots,
      // info 官方 dsh.client 四字段透传（渲染层模块图/激活顺序消费；U7）
      ...(declaration.inject?.length ? { inject: declaration.inject } : {}),
      ...(declaration.external?.length ? { external: declaration.external } : {}),
      ...(declaration.immediately ? { immediately: true } : {}),
      // info isolation 透传（U-isolation）：渲染层按 style 域做 scoped style
      ...(declaration.isolation ? { isolation: declaration.isolation } : {}),
    });
  }
  const value: BundleEntryCacheEntry = { files: watchedFiles, entries };
  const signature = [
    value.entries.length.toString(),
    value.files.join('\u0003'),
    buildFilesStamp(value.files),
    params.baseUrl.trim(),
    params.yunaWinId ?? '',
  ].join('\u0004');
  getBundleEntriesCacheMap().set(key, { signature, value });
  return entries;
}

/** 使行相关缓存失效（行挂载/卸载/重置时调用） */
export function invalidatePluginClientRowCaches(): void {
  invalidateBundleRowCaches();
}

/**
 * 单个插件入口内容的当前签名（仅 stat，不重复读盘）
 *
 * @param installDir 插件安装目录
 * @returns 声明与入口文件状态签名；声明缺失记为 missing
 */
export function getPluginClientContentSignature(installDir: string): string {
  const declaration = readPluginClientDeclaration(installDir);
  const entryFile = declaration ? path.resolve(installDir, declaration.entry) : '';
  const entryState = entryFile ? readEntryFileState(entryFile) : null;
  return [
    getNormalizedDirKey(installDir),
    JSON.stringify(declaration),
    entryState?.stamp ?? 'missing',
    entryState?.state.rev ?? '',
  ].join('\u0001');
}

/**
 * 计算 plugins:getClientEntries 响应的内容签名
 *
 * 仅依赖 stat 缓存的声明/入口状态与挂载行入口，不读取清单与源码正文；
 * 签名变化即重建响应，未变化可直接复用上次响应对象。
 *
 * @param params 记录清单与响应维度参数
 * @returns 响应签名
 */
export function buildClientEntriesResponseSignature(params: {
  /** nodeServer 基址 */
  baseUrl: string;
  /** 调用窗口 id */
  yunaWinId?: string;
  /** 工作区根 */
  workspaceRoot: string | null;
  /** 发现版本号 */
  discoveryVersion: number;
  /** Loader 条目库存版本签名（运行时条目变化即失配） */
  loaderInventoryVersion?: string;
  /** 已安装插件记录（含启停与在途门控状态） */
  records: ReadonlyArray<{
    installDir: string;
    pluginName: string;
    displayName: string;
    scope: 'user' | 'project';
    enabled: boolean;
    pending: boolean;
  }>;
}): string {
  const recordSignature = params.records
    .map((record) =>
      [
        record.installDir,
        record.pluginName,
        record.displayName,
        record.scope,
        record.enabled ? '1' : '0',
        record.pending ? '1' : '0',
        record.enabled && !record.pending
          ? getPluginClientContentSignature(record.installDir)
          : 'skipped',
      ].join('\u0001'),
    )
    .join('\u0002');
  const bundleEntries = buildBundleRowClientEntries({
    baseUrl: params.baseUrl,
    ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
  });
  const bundleSignature = bundleEntries
    .map((entry) =>
      [
        entry.pluginId,
        entry.entryUrl,
        entry.declaredSlots.join(','),
        entry.inject?.join(',') ?? '',
        entry.external?.join(',') ?? '',
        entry.immediately ? '1' : '0',
        entry.isolation ?? '',
      ].join('\u0001'),
    )
    .join('\u0002');
  return [
    params.discoveryVersion.toString(),
    params.loaderInventoryVersion ?? '',
    params.baseUrl.trim(),
    params.yunaWinId ?? '',
    params.workspaceRoot ?? '',
    recordSignature,
    bundleSignature,
  ].join('\u0003');
}
