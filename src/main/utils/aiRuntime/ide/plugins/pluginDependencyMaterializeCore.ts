/**
 * pluginDependencyMaterializeCore — 插件依赖物化的纯逻辑层。
 *
 * 生态约定（DSH 官方引擎同构）：插件根持有共享 package.json + node_modules，
 * 插件 dependencies 由包管理器物化到根；宿主作用域 peer 包（@deepseek-ai/* 等）
 * 不走 npm，安装期以链接方式接入宿主已有副本。
 *
 * 本模块只做无副作用计算与清单读取；文件系统写入与包管理器执行见
 * pluginDependencyMaterialize.ts。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 插件依赖声明（package.json 摘要） */
export interface PluginDependencyManifest {
  /** 运行时依赖（包管理器物化） */
  dependencies: Record<string, string>;
  /** 宿主 peer 依赖（链接物化） */
  peerDependencies: Record<string, string>;
}

/** peer 链接计划项 */
export interface PeerLinkPlan {
  /** 包名 */
  name: string;
  /** 宿主包目录（链接目标） */
  target: string;
}

/**
 * 读取插件目录的依赖声明（清单缺失或不可解析返回 null）
 *
 * @param pluginDir 插件安装目录
 * @returns 依赖声明；无 package.json 时 null
 */
export function readPluginDependencyManifestSync(pluginDir: string): PluginDependencyManifest | null {
  const pkgPath = path.join(pluginDir, 'package.json');
  let raw: string;
  try {
    raw = fs.readFileSync(pkgPath, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as {
      dependencies?: unknown;
      peerDependencies?: unknown;
    };
    return {
      dependencies: pickStringMap(parsed.dependencies),
      peerDependencies: pickStringMap(parsed.peerDependencies),
    };
  } catch {
    return null;
  }
}

/**
 * 从未知结构中提取「包名 → 版本区间」映射
 *
 * @param value 原始字段值
 * @returns 仅保留字符串值的映射
 */
function pickStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [name, range] of Object.entries(value as Record<string, unknown>)) {
    if (typeof range === 'string' && range.length > 0) {
      result[name] = range;
    }
  }
  return result;
}

/**
 * 合并多份依赖映射为并集：既有条目优先，防止后装插件把已安装版本拉低漂移
 *
 * @param existing 既有映射（根 package.json 当前值）
 * @param additions 追加映射数组（按序合并，先到先得）
 * @returns 合并结果
 */
export function mergeDependencyMaps(
  existing: Record<string, string>,
  additions: Array<Record<string, string>>,
): Record<string, string> {
  const merged = { ...existing };
  for (const addition of additions) {
    for (const [name, range] of Object.entries(addition)) {
      if (!(name in merged)) {
        merged[name] = range;
      }
    }
  }
  return merged;
}

/**
 * 找出根 node_modules 中缺失的依赖包
 *
 * @param root 插件根目录
 * @param deps 依赖映射
 * @returns 缺失包名列表（保持声明顺序）
 */
export function findMissingPackagesSync(root: string, deps: Record<string, string>): string[] {
  const missing: string[] = [];
  for (const name of Object.keys(deps)) {
    if (!fs.existsSync(path.join(root, 'node_modules', name, 'package.json'))) {
      missing.push(name);
    }
  }
  return missing;
}

/**
 * 沿宿主基准目录的祖先链定位包目录（不经过 exports 条件，存在即可解析）
 *
 * @param name 包名（支持 @scope/name）
 * @param hostBase 宿主基准目录（应用根或其子目录）
 * @returns 宿主包真实目录；找不到返回 null
 */
export function findHostPackageDirSync(name: string, hostBase: string): string | null {
  // info 宿主基准目录本身可能不存在，仍需沿其祖先链查找（测试与边界场景）
  for (let dir = path.resolve(hostBase); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      try {
        return fs.realpathSync(candidate);
      } catch {
        return candidate;
      }
    }
    // info dirname 到达盘根后 parent === dir：查找终止
    if (path.dirname(dir) === dir) {
      return null;
    }
  }
}

/**
 * 构建 peer 链接计划：只包含「根 node_modules 缺失 且 宿主树可提供」的 peer 包
 *
 * @param root 插件根目录
 * @param peers peer 依赖映射
 * @param hostBase 宿主基准目录
 * @returns 链接计划
 */
export function buildPeerLinkPlan(
  root: string,
  peers: Record<string, string>,
  hostBase: string,
): PeerLinkPlan[] {
  const plan: PeerLinkPlan[] = [];
  for (const name of Object.keys(peers)) {
    if (fs.existsSync(path.join(root, 'node_modules', name, 'package.json'))) {
      continue;
    }
    const target = findHostPackageDirSync(name, hostBase);
    if (target) {
      plan.push({ name, target });
    }
  }
  return plan;
}

/** 自链接检查结果 */
export interface PluginSelfLinkPlan {
  /** 需要创建的自链接（根 node_modules/<name> → 安装目录） */
  needed: boolean;
  /** 插件包名（清单不可读时 null） */
  name: string | null;
  /** 既有链接冲突（已存在同名链接但指向其他目录） */
  conflict: boolean;
}

/**
 * 构建插件自链接计划（bundle 插件以自身包名自引用内部模块的安装期物化）
 *
 * 官方组合数据面：bundle patch 子行常以裸包名（可带子路径）引用插件内模块，
 * Node 解析要求插件根 node_modules 存在指向插件安装目录的自链接。
 *
 * @param installDir 插件安装目录
 * @param root 插件根目录（共享 node_modules 所在）
 * @returns 自链接计划
 */
export function buildPluginSelfLinkPlan(installDir: string, root: string): PluginSelfLinkPlan {
  const name = readPackageNameSafe(installDir);
  if (!name) {
    return { needed: false, name: null, conflict: false };
  }
  const linkPath = path.join(root, 'node_modules', name);
  const resolvedInstall = path.resolve(installDir);
  if (fs.existsSync(path.join(linkPath, 'package.json'))) {
    // info 已有同名链接：指向本目录即幂等满足；指向其他目录视为冲突（不覆盖，交告警）
    let target: string;
    try {
      target = fs.realpathSync(linkPath);
    } catch {
      target = path.resolve(linkPath);
    }
    const sameTarget = target.toLowerCase() === resolvedInstall.toLowerCase();
    return { needed: false, name, conflict: !sameTarget };
  }
  return { needed: true, name, conflict: false };
}

/**
 * 读取目录 package.json 的 name（容错；Core 层不依赖 pluginEntryResolve 以免环）
 *
 * @param dir 目录
 * @returns 包名；不可读时 null
 */
function readPackageNameSafe(dir: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      name?: unknown;
    };
    return typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : null;
  } catch {
    return null;
  }
}
