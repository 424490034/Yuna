/**
 * pluginDependencyEvict — 卸载面的依赖残留回收（官方 dsh 卸载语义：逐步停止、失败不阻断）。
 *
 * 卸载链在删除插件目录前调用：
 *   1. 从插件根共享 package.json 摘除该插件声明的 dependency 键（仍被兄弟插件
 *      声明的键保留，防拉低漂移）；
 *   2. 经包管理器 reconcile 根（install 幂等重算，等价官方 pnpm remove 的净效果；
 *      失败仅告警，不阻断卸载、不回开）；
 *   3. 失效该插件根的依赖物化失败记忆（清单已变化，旧失败记忆不可复用）。
 */
import fs from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import { evictDependencyMemoByRoot } from './pluginDependencyMaterialize';
import { readPluginDependencyManifestSync } from './pluginDependencyMaterializeCore';
import { detectPackageManager, installArgsFor, systemPackageManagerRunner } from './pluginPackageManager';

/** 回收结果 */
export interface DependencyEvictResult {
  /** 是否因无依赖声明而跳过 */
  skipped?: boolean;
  /** 已从根 package.json 摘除的依赖键 */
  removedKeys: string[];
  /** 是否执行了包管理器 reconcile */
  installRan: boolean;
  /** 包管理器失败信息（不阻断卸载） */
  installError?: string;
}

/**
 * 移除插件自链接（仅当既有链接指向本插件目录；冲突链接不碰）
 *
 * @param installDir 待卸载插件目录
 * @param root 插件根目录
 */
function removePluginSelfLinkSync(installDir: string, root: string): void {
  const name = readSelfLinkName(installDir);
  if (!name) {
    return;
  }
  const linkPath = path.join(root, 'node_modules', name);
  if (!fs.existsSync(path.join(linkPath, 'package.json'))) {
    return;
  }
  // info 只摘指向本目录的链接：指向其他目录的链接属于兄弟插件，不碰
  let target: string;
  try {
    target = fs.realpathSync(linkPath);
  } catch {
    return;
  }
  if (target.toLowerCase() !== path.resolve(installDir).toLowerCase()) {
    aiLogger.warn(`[ide-plugin] 自链接指向其他目录（卸载不触碰） ${name}: ${target}`);
    return;
  }
  try {
    fs.rmSync(linkPath, { recursive: true, force: true });
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] 自链接移除失败（不阻断卸载） ${name}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  aiLogger.info(`[ide-plugin] 插件自链接已移除 ${name}`);
}

/**
 * 读取插件目录 package.json 的 name（容错）
 *
 * @param dir 目录
 * @returns 包名；不可读时 null
 */
function readSelfLinkName(dir: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      name?: unknown;
    };
    return typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : null;
  } catch {
    return null;
  }
}

/** 读取插件根 package.json 的 dependencies（缺失/损坏返回空表） */
function readRootDependencies(root: string): Record<string, string> {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      dependencies?: unknown;
    };
    const deps = parsed.dependencies;
    if (!deps || typeof deps !== 'object' || Array.isArray(deps)) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [name, range] of Object.entries(deps as Record<string, unknown>)) {
      if (typeof range === 'string') {
        result[name] = range;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * 卸载依赖残留回收（失败不抛出：包管理器失败只记 installError）
 *
 * @param installDir 待卸载插件目录
 * @param siblingDirs 同插件根内的其余已安装插件目录（保留其声明的依赖键）
 * @returns 回收结果
 */
export async function evictPluginDependencies(
  installDir: string,
  siblingDirs: string[] = [],
): Promise<DependencyEvictResult> {
  const result: DependencyEvictResult = { removedKeys: [], installRan: false };
  const manifest = readPluginDependencyManifestSync(installDir);
  const root = path.dirname(path.resolve(installDir));
  // info 记忆失效放最前：即便后续失败，旧失败记忆也不可复用（清单即将变化）
  evictDependencyMemoByRoot(root);
  // info 自链接回收不依赖依赖声明：无 deps 插件同样要清理（先于早期返回）
  removePluginSelfLinkSync(installDir, root);
  if (!manifest || Object.keys(manifest.dependencies).length === 0) {
    result.skipped = true;
    return result;
  }
  // info 兄弟插件仍声明的依赖键保留（聚合口径：既有条目优先，防版本漂移）
  const claimedBySiblings = new Set<string>();
  for (const sibling of siblingDirs) {
    const siblingManifest = readPluginDependencyManifestSync(sibling);
    for (const name of Object.keys(siblingManifest?.dependencies ?? {})) {
      claimedBySiblings.add(name);
    }
  }
  const rootDeps = readRootDependencies(root);
  for (const name of Object.keys(manifest.dependencies)) {
    if (name in rootDeps && !claimedBySiblings.has(name)) {
      delete rootDeps[name];
      result.removedKeys.push(name);
    }
  }
  if (result.removedKeys.length === 0) {
    return result;
  }
  const pkgPath = path.join(root, 'package.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    fs.writeFileSync(
      pkgPath,
      JSON.stringify({ ...parsed, dependencies: rootDeps }, null, 2),
      'utf8',
    );
  } catch (error) {
    // info 根 package.json 不可写：依赖键残留留给下次物化合并，不阻断卸载
    aiLogger.warn(`[ide-plugin] 依赖摘除写根清单失败: ${error instanceof Error ? error.message : String(error)}`, {
      root,
    });
    result.installError = 'root-manifest-unwritable';
    return result;
  }
  // info reconcile 根（pnpm/npm install 幂等重算，等价官方 pnpm remove 的净效果）
  const kind = await detectPackageManager(systemPackageManagerRunner);
  if (!kind) {
    result.installError = 'package-manager-unavailable';
    return result;
  }
  result.installRan = true;
  const run = await systemPackageManagerRunner(root, kind, installArgsFor(kind));
  if (run.exitCode !== 0) {
    result.installError = run.stderr?.trim() || `${kind} install failed (exit ${run.exitCode})`;
    aiLogger.warn(`[ide-plugin] 卸载依赖 reconcile 失败（不阻断卸载）: ${result.installError}`, { root });
  }
  return result;
}
