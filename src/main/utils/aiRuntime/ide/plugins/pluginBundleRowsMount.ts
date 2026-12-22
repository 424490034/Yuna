/**
 * pluginBundleRowsMount — 用户插件 dsh.bundle.patch 子行挂载（官方 profile 层栈语义的宿主等价）。
 *
 * 官方语义：bundle 插件的 cordis.patch.yml 是它在配置树的一层——除主入口外
 * 可声明任意子行（多模块 / 带 config / disabled），官方宿主按层栈逐行装配。
 * 本模块在插件激活时读取该层并经 Loader 逐行挂载（复用组合行挂载引擎），
 * 使 bundle 插件声明子行零宿主代码。
 *
 * 口径：
 *   - manifest 主入口仍走既有 insertPlugin 链（贡献/配置面的 id 稳定）；
 *     patch 中解析结果与主入口相同模块的行去重跳过
 *   - 行内 `!!js` 表达式（disabled/config）原样透传，求值归 Loader 官方语义
 *   - 行名解析：相对路径与裸自包名经共享解析器定位到插件目录内文件；
 *     宿主作用域包（@deepseek-ai/* 等）回退宿主 node_modules 解析并允许挂载
 *     （安全边界：插件根内或宿主 node_modules 内）；解析不到的行跳过并记录
 */
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import {
  readBundlePatchRowsFromFile,
  type CordisBundlePatchRow,
} from './cordis/cordisBaseBundlePatch';
import { mountBundleRows, type CordisBundleMountResult } from './cordis/services/cordisBundleMount';
import { applyPresetRowHostDiffs } from './cordis/services/cordisBundleOverlay';
import { getRootCtx } from './cordis/cordisRuntime';
import {
  isEntryAllowedForPlugin,
  resolvePluginEntryModulePath,
  type PluginEntryResolveOptions,
} from './pluginEntryResolve';

/** 收集结果 */
export interface PluginBundleRows {
  /** 可挂载行（name 已解析为绝对路径；布尔禁用行已剔除） */
  rows: CordisBundlePatchRow[];
  /** 与主入口同模块而去重的行 id */
  dedupedEntryRowIds: string[];
  /** 解析失败的行（id + 原因） */
  unresolved: Array<{ id: string; reason: string }>;
}

/**
 * 判断插件是否声明了可读的 dsh.bundle.patch 层
 *
 * @param installDir 插件安装目录
 * @returns patch 清单绝对路径；未声明或文件缺失时 null
 */
export function readDshBundlePatchPath(installDir: string): string | null {
  return readDshBundlePatchPaths(installDir)[0] ?? null;
}

/**
 * 读取插件声明的全部 dsh.bundle.patch 文件（官方支持字符串或数组）
 *
 * @param installDir 插件安装目录
 * @returns 有效 patch 文件绝对路径列表
 */
export function readDshBundlePatchPaths(installDir: string): string[] {
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return [];
  }
  const dsh = pkg?.dsh;
  if (!dsh || typeof dsh !== 'object') {
    return [];
  }
  const bundle = (dsh as { bundle?: unknown }).bundle;
  if (!bundle || typeof bundle !== 'object') {
    return [];
  }
  const patch = (bundle as { patch?: unknown }).patch;
  const declared = Array.isArray(patch) ? patch : [patch];
  const result: string[] = [];
  for (const item of declared) {
    if (typeof item !== 'string' || !item.trim()) {
      continue;
    }
    const patchPath = path.resolve(installDir, item.trim());
    // info 补丁必须落在插件目录内且真实存在（与 pluginFs 的 bundle 判据一致）
    const relative = path.relative(installDir, patchPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      continue;
    }
    if (fs.existsSync(patchPath) && !result.includes(patchPath)) {
      result.push(patchPath);
    }
  }
  return result;
}

/**
 * 收集插件的 bundle patch 子行（纯函数，挂载决策与解析都在此）
 *
 * @param installDir 插件安装目录
 * @param skipModulePath 主入口已挂载的模块绝对路径（同模块行去重）
 * @param options 解析选项（宿主基准目录可注入）
 * @returns 收集结果
 */
export function collectPluginBundleRows(
  installDir: string,
  skipModulePath?: string,
  options: PluginEntryResolveOptions = {},
): PluginBundleRows {
  const result: PluginBundleRows = { rows: [], dedupedEntryRowIds: [], unresolved: [] };
  const patchPath = readDshBundlePatchPath(installDir);
  if (!patchPath) {
    return result;
  }
  const normalizedSkip = skipModulePath ? path.resolve(skipModulePath).toLowerCase() : undefined;
  for (const rawRow of readBundlePatchRowsFromFile(patchPath)) {
    // info preset 组合行先过宿主差异（决策表禁用子行；须在 name 被模块路径替换前应用）
    const row = applyPresetRowHostDiffs(rawRow);
    // info 布尔禁用行在收集期剔除（数据每次激活重算，等价官方「禁用不删行」）
    if (row.disabled === true) {
      continue;
    }
    const resolved = resolvePluginEntryModulePath(installDir, row.name, options);
    if (!resolved) {
      result.unresolved.push({ id: row.id, reason: `模块名不可解析: ${row.name}` });
      continue;
    }
    const resolvedAbsolute = path.resolve(resolved);
    if (!isEntryAllowedForPlugin(installDir, resolvedAbsolute, options)) {
      result.unresolved.push({ id: row.id, reason: `模块越界插件根: ${row.name}` });
      continue;
    }
    if (normalizedSkip !== undefined && resolvedAbsolute.toLowerCase() === normalizedSkip) {
      result.dedupedEntryRowIds.push(row.id);
      continue;
    }
    result.rows.push({
      id: row.id,
      name: resolvedAbsolute,
      ...(row.config !== undefined ? { config: row.config } : {}),
      ...(row.disabled !== undefined ? { disabled: row.disabled } : {}),
      ...(row.group !== undefined ? { group: row.group } : {}),
      ...(row.inject !== undefined ? { inject: row.inject } : {}),
      ...(row.isolate !== undefined ? { isolate: row.isolate } : {}),
    });
  }
  return result;
}

/** 主入口行解析结果 */
export interface PluginEntryRow {
  /** 行 id（settings ns = entry id） */
  id: string;
  /** 行配置（`!!js` 仍为标记对象，求值归 Loader；组行为子行数组） */
  config: Record<string, unknown> | unknown[];
}

/**
 * 读取 patch 层中「主入口所在行」的配置（官方层栈语义：该行的 config 就是部署默认值）
 *
 * 主入口由既有 insertPlugin 链单独挂载，其行默认被去重跳过；但行上的 config
 * （如 dsh-memory 的 `path: !!js dshHomePath('memory/memory.db')`）是插件必需的
 * 部署配置——官方按层栈装配时它一定生效，宿主必须把它回填成激活配置的默认值。
 *
 * @param installDir 插件安装目录
 * @param entryModulePath 主入口模块绝对路径
 * @param options 解析选项（宿主基准目录可注入）
 * @returns 主入口行；patch 层缺失或无匹配行时 null
 */
export function readEntryRowConfig(
  installDir: string,
  entryModulePath: string,
  options: PluginEntryResolveOptions = {},
): PluginEntryRow | null {
  const patchPath = readDshBundlePatchPath(installDir);
  if (!patchPath) {
    return null;
  }
  const normalizedEntry = path.resolve(entryModulePath).toLowerCase();
  for (const row of readBundlePatchRowsFromFile(patchPath)) {
    const resolved = resolvePluginEntryModulePath(installDir, row.name, options);
    if (!resolved || path.resolve(resolved).toLowerCase() !== normalizedEntry) {
      continue;
    }
    return { id: row.id, config: row.config ?? {} };
  }
  return null;
}

/** 行挂载结果（复用组合行挂载引擎的统计口径） */
export type PluginBundleRowsMountResult = CordisBundleMountResult;

/**
 * 挂载插件的 bundle patch 子行（运行时未启动时静默跳过：主入口链会先启动运行时）
 *
 * @param installDir 插件安装目录
 * @param skipModulePath 主入口已挂载的模块绝对路径
 * @param options 解析选项（宿主基准目录可注入）
 * @returns 挂载结果；无 patch 层或运行时未启动时 undefined
 */
export async function mountPluginBundleRows(
  installDir: string,
  skipModulePath?: string,
  options: PluginEntryResolveOptions = {},
): Promise<PluginBundleRowsMountResult | undefined> {
  const collected = collectPluginBundleRows(installDir, skipModulePath, options);
  if (collected.rows.length === 0 && collected.unresolved.length === 0) {
    return undefined;
  }
  for (const failure of collected.unresolved) {
    aiLogger.warn(`[ide-plugin] bundle 子行跳过 ${failure.id} (${installDir}): ${failure.reason}`);
  }
  const ctx = getRootCtx();
  if (!ctx) {
    // info 运行时未启动：主入口链尚未执行，子行挂载无从进行（调用方时序保证）
    return undefined;
  }
  const result = await mountBundleRows(ctx, collected.rows);
  if (collected.dedupedEntryRowIds.length > 0) {
    aiLogger.info(
      `[ide-plugin] bundle 子行挂载完成 ${installDir}（${result.created.length} ok / ${result.failed.length} failed，主入口行去重 ${collected.dedupedEntryRowIds.length}）`,
    );
  }
  return result;
}
