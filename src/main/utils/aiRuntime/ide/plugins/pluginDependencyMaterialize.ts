/**
 * pluginDependencyMaterialize — 插件依赖物化编排（文件系统 + 包管理器）。
 *
 * 在插件激活前确保「插件根共享 node_modules」满足该插件的依赖声明：
 *   1. dependencies：聚合进插件根 package.json，缺失时用系统包管理器（pnpm → npm）安装
 *   2. peerDependencies：宿主已有副本以 junction/符号链接接入（生态约定：宿主作用域
 *      peer 包不走 npm，避免重复副本导致模块身份分裂）
 *   3. 幂等：依赖齐备时不执行包管理器；并发激活按根目录单飞去重
 *
 * 失败不抛出：安装期包管理器失败只记录 installError，激活链路继续
 * （运行时解析 hook 作为最后防线兜底宿主可提供的包）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

import { aiLogger } from '../../../logger';
import {
  buildPeerLinkPlan,
  buildPluginSelfLinkPlan,
  findMissingPackagesSync,
  mergeDependencyMaps,
  readPluginDependencyManifestSync,
} from './pluginDependencyMaterializeCore';
import {
  detectPackageManager,
  installArgsFor,
  systemPackageManagerRunner,
  type PackageManagerKind,
  type PackageManagerRunner,
} from './pluginPackageManager';

/** 包管理器种类（再导出，保持物化器类型面自洽） */
export type { PackageManagerKind, PackageManagerRunner } from './pluginPackageManager';

/** 物化入参选项 */
export interface DependencyMaterializeOptions {
  /** 宿主基准目录（peer 解析锚点；缺省取应用根） */
  hostBase?: string;
  /** 显式包管理器（缺省按 runner 探测 pnpm → npm） */
  packageManager?: PackageManagerKind;
  /** 包管理器执行器（缺省系统探测） */
  runPackageManager?: PackageManagerRunner;
}

/** 物化结果 */
export interface DependencyMaterializeResult {
  /** 流程是否完成（不含包管理器失败；失败见 installError） */
  ok: boolean;
  /** 是否因无依赖声明而跳过 */
  skipped?: boolean;
  /** 插件根目录 */
  root: string;
  /** 是否执行了包管理器安装 */
  installRan?: boolean;
  /** 实际使用的包管理器 */
  packageManager?: PackageManagerKind;
  /** 包管理器失败信息（不阻断激活） */
  installError?: string;
  /** 已链接的宿主 peer 包 */
  linkedPeers?: string[];
}

/** 按插件根目录的单飞去重（并发激活共享同一次物化） */
const inflightByRoot = new Map<string, Promise<DependencyMaterializeResult>>();

/**
 * 同依赖指纹的失败记忆（根目录 → 失败结果）
 *
 * 依赖清单未变化的失败安装不再逐次重跑：每次激活触发的 pnpm install
 * 在缺依赖无法解析的包时必然重复失败（如插件引用未发布包），一次运行
 * 数十秒拖住激活串行链。清单变化（升级/重装）即失效重算。
 */
const failedMemoByRoot = new Map<string, { depsKey: string; result: DependencyMaterializeResult }>();

/** 读取插件依赖清单指纹（依赖与 peer 依赖的稳定序列化；清单不可读时 undefined） */
function readDepsKey(installDir: string): string | undefined {
  try {
    const manifest = readPluginDependencyManifestSync(installDir);
    if (!manifest) {
      return undefined;
    }
    return JSON.stringify(manifest.dependencies) + '\u0000' + JSON.stringify(manifest.peerDependencies);
  } catch {
    return undefined;
  }
}

/**
 * 读取宿主基准目录（peer 解析锚点；非 Electron 环境回落进程工作目录）
 *
 * @returns 应用根绝对路径
 */
export function resolveHostBase(): string {
  try {
    return app?.getAppPath?.() ?? process.cwd();
  } catch {
    return process.cwd();
  }
}

/**
 * 确保插件根 package.json 聚合了插件依赖（存在则合并，缺失则创建骨架）
 *
 * @param root 插件根目录
 * @param deps 插件 dependencies
 * @returns 合并后的依赖映射
 */
function mergeRootPackageJsonSync(root: string, deps: Record<string, string>): Record<string, string> {
  const pkgPath = path.join(root, 'package.json');
  let base: Record<string, unknown> = {};
  try {
    base = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
  } catch {
    // info 首次物化或既有文件损坏：以骨架重建
  }
  const existing = (base.dependencies ?? {}) as Record<string, string>;
  const merged = mergeDependencyMaps(existing, [deps]);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    pkgPath,
    JSON.stringify(
      {
        ...(Object.keys(base).length === 0 ? { name: 'yuna-plugins-root', private: true } : base),
        dependencies: merged,
      },
      null,
      2,
    ),
    'utf8',
  );
  return merged;
}

/**
 * 在插件根 node_modules 建立宿主 peer 链接（Windows junction / POSIX 目录符号链接）
 *
 * @param root 插件根目录
 * @param hostBase 宿主基准目录
 * @param peers peer 依赖映射
 * @returns 成功链接的包名列表
 */
function linkHostPeersSync(root: string, hostBase: string, peers: Record<string, string>): string[] {
  const plan = buildPeerLinkPlan(root, peers, hostBase);
  const linked: string[] = [];
  for (const item of plan) {
    const linkPath = path.join(root, 'node_modules', item.name);
    try {
      fs.mkdirSync(path.dirname(linkPath), { recursive: true });
      // info 既有链接已指向当前宿主目标：视为幂等满足。
      // asar 内的包经 junction 无法被 existsSync 探测到 package.json，plan 仍会把它当缺失；
      // 直接重建会 EEXIST 告警并让每次插件激活都重复尝试，故先按链接目标比对。
      if (existingLinkTargets(linkPath, item.target)) {
        linked.push(item.name);
        continue;
      }
      // info 悬空/旧版本链接：仅删除符号链接本身后改指向当前宿主目标，不递归删除目标内容
      try {
        if (fs.lstatSync(linkPath).isSymbolicLink()) {
          fs.unlinkSync(linkPath);
        }
      } catch {
        // info 链接不存在或不可读时按新建处理
      }
      fs.symlinkSync(item.target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      linked.push(item.name);
    } catch (error) {
      // info 单条链接失败不阻断其余（激活链路继续，hook 兜底）
      aiLogger.warn(
        `[ide-plugin] peer 链接失败 ${item.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return linked;
}

/**
 * 判断已存在的符号链接是否已指向期望目标（含 Windows junction 的 `\\?\` 前缀归一）。
 *
 * @param linkPath 链接路径
 * @param expectedTarget 期望目标绝对路径
 * @returns 已是指向期望目标的链接时为 true
 */
function existingLinkTargets(linkPath: string, expectedTarget: string): boolean {
  try {
    if (!fs.lstatSync(linkPath).isSymbolicLink()) {
      return false;
    }
    const raw = fs.readlinkSync(linkPath);
    const actual = path.resolve(path.dirname(linkPath), raw).replace(/^(\\\\\?|\\\?\?)\\/, '');
    const expected = path.resolve(expectedTarget).replace(/^(\\\\\?|\\\?\?)\\/, '');
    const normalize = (value: string): string =>
      process.platform === 'win32' ? value.toLowerCase() : value;
    return normalize(actual) === normalize(expected);
  } catch {
    return false;
  }
}

/**
 * 在插件根 node_modules 建立插件自链接（Windows junction / POSIX 目录符号链接）
 *
 * bundle 插件以自身包名自引用内部模块（官方 bundle patch 子行常见形态）时，
 * Node 解析要求插件根 node_modules 存在指向安装目录的自链接。
 *
 * @param installDir 插件安装目录
 * @param root 插件根目录
 * @returns 自链接状态（created=本次创建；conflict=既有链接指向其他目录）
 */
function ensurePluginSelfLinkSync(
  installDir: string,
  root: string,
): { created?: boolean; conflict?: boolean } {
  const plan = buildPluginSelfLinkPlan(installDir, root);
  if (!plan.name) {
    return {};
  }
  if (plan.conflict) {
    aiLogger.warn(
      `[ide-plugin] 自链接冲突（既有链接指向其他目录，不覆盖） ${plan.name}: ${root}`,
    );
    return { conflict: true };
  }
  if (!plan.needed) {
    return {};
  }
  const linkPath = path.join(root, 'node_modules', plan.name);
  try {
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(path.resolve(installDir), linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    aiLogger.info(`[ide-plugin] 插件自链接完成 ${plan.name} → ${path.resolve(installDir)}`);
    return { created: true };
  } catch (error) {
    // info 自链接失败不阻断激活（hook 兜底仍可按锚点解析），仅告警
    aiLogger.warn(
      `[ide-plugin] 插件自链接失败 ${plan.name}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return {};
  }
}

/**
 * 确保插件依赖已物化到插件根（激活前调用；幂等 + 单飞 + 同指纹失败记忆）
 *
 * @param installDir 插件安装目录
 * @param options 物化选项
 * @returns 物化结果（不抛出）
 */
export function ensurePluginDependenciesMaterializedAsync(
  installDir: string,
  options: DependencyMaterializeOptions = {},
): Promise<DependencyMaterializeResult> {
  const root = path.dirname(path.resolve(installDir));
  // info 自链接在任何短路（单飞/失败记忆）之前保证：廉价幂等文件操作，
  //      bundle 插件子行按包名自引用依赖它，与依赖安装流程解耦
  ensurePluginSelfLinkSync(installDir, root);
  const inflight = inflightByRoot.get(root);
  if (inflight) {
    return inflight;
  }
  // info 同依赖指纹的失败直接复用上次结果：清单未变时重复安装必然重复失败
  //      （不可解析依赖），重跑只会拖住激活串行链
  const depsKey = readDepsKey(installDir);
  const memo = depsKey !== undefined ? failedMemoByRoot.get(root) : undefined;
  if (memo && memo.depsKey === depsKey) {
    aiLogger.info(`[ide-plugin] 依赖物化复用失败记忆 ${installDir}: ${memo.result.installError ?? 'unknown'}`);
    return Promise.resolve(memo.result);
  }
  const task = materializeUnsafe(installDir, root, options)
    .then((result) => {
      if (result.installError && depsKey !== undefined) {
        failedMemoByRoot.set(root, { depsKey, result });
      } else {
        failedMemoByRoot.delete(root);
      }
      return result;
    })
    .finally(() => {
      inflightByRoot.delete(root);
    });
  inflightByRoot.set(root, task);
  return task;
}

/** 测试用：清空失败记忆（用例间互不污染） */
export function resetDependencyMaterializeMemoForTest(): void {
  failedMemoByRoot.clear();
}

/**
 * 卸载面：失效指定插件根的依赖物化记忆与在途任务
 * （卸载后清单变化，旧失败记忆不可复用；并发在途任务一并丢弃）
 *
 * @param root 插件根目录
 */
export function evictDependencyMemoByRoot(root: string): void {
  const resolved = path.resolve(root);
  failedMemoByRoot.delete(resolved);
  inflightByRoot.delete(resolved);
}

/**
 * 物化串行实现（外部请走 ensurePluginDependenciesMaterializedAsync）
 *
 * @param installDir 插件安装目录
 * @param root 插件根目录
 * @param options 物化选项
 * @returns 物化结果
 */
async function materializeUnsafe(
  installDir: string,
  root: string,
  options: DependencyMaterializeOptions,
): Promise<DependencyMaterializeResult> {
  try {
    return await materializeInner(installDir, root, options);
  } catch (error) {
    // info 任何异常都不阻断激活链路：归入 installError 交由调用方告警
    const message = error instanceof Error ? error.message : String(error);
    aiLogger.warn(`[ide-plugin] 依赖物化异常 ${installDir}: ${message}`);
    return { ok: false, root, installError: message };
  }
}

/**
 * 物化实现体（异常由 materializeUnsafe 统一收口）
 *
 * @param installDir 插件安装目录
 * @param root 插件根目录
 * @param options 物化选项
 * @returns 物化结果
 */
async function materializeInner(
  installDir: string,
  root: string,
  options: DependencyMaterializeOptions,
): Promise<DependencyMaterializeResult> {
  aiLogger.info(`[ide-plugin] 依赖物化开始 ${installDir}`);
  const manifest = readPluginDependencyManifestSync(installDir);
  if (!manifest || (Object.keys(manifest.dependencies).length === 0 && Object.keys(manifest.peerDependencies).length === 0)) {
    aiLogger.info(`[ide-plugin] 依赖物化跳过（无声明） ${installDir}`);
    return { ok: true, skipped: true, root };
  }
  const runner = options.runPackageManager ?? systemPackageManagerRunner;
  const result: DependencyMaterializeResult = { ok: true, root, installRan: false };
  // info 依赖聚合进根 package.json：包管理器安装与幂等判定的依据
  mergeRootPackageJsonSync(root, manifest.dependencies);
  const missing = findMissingPackagesSync(root, manifest.dependencies);
  aiLogger.info(`[ide-plugin] 依赖缺失检测 ${installDir}: ${missing.length ? missing.join(', ') : '无'}`);
  if (missing.length > 0) {
    const kind = options.packageManager ?? (await detectPackageManager(runner));
    if (!kind) {
      result.installRan = false;
      result.installError = 'no package manager available (pnpm/npm not found in PATH)';
      aiLogger.warn(`[ide-plugin] 插件依赖物化失败 ${installDir}: ${result.installError}`);
    } else {
      result.packageManager = kind;
      result.installRan = true;
      const run = await runner(root, kind, installArgsFor(kind));
      if (run.exitCode !== 0) {
        result.installError = `${kind} install failed: ${(run.stderr ?? '').slice(0, 500)}`;
        aiLogger.warn(`[ide-plugin] 插件依赖安装失败 ${installDir}: ${result.installError}`);
      }
    }
  }
  // info peer 链接在安装后执行：包管理器已提供的条目不覆盖
  result.linkedPeers = linkHostPeersSync(root, options.hostBase ?? resolveHostBase(), manifest.peerDependencies);
  if (result.linkedPeers.length > 0) {
    aiLogger.info(`[ide-plugin] 宿主 peer 链接完成 ${installDir}: ${result.linkedPeers.join(', ')}`);
  }
  return result;
}
