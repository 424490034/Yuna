/**
 * pluginEntryResolve — 插件代码入口标识符解析（纯 IO 工具）。
 *
 * 官方 bundle 的 `cordis.patch.yml` 常以裸包名声明 insert 入口（如 `@deepseek-ai/dsh-feishu`），
 * 而插件包自身以相对路径声明 `main`（如 `lib/index.js`）。两类形态必须区别处理：
 * 裸包名要在插件依赖内定位，相对路径才按插件目录拼接。
 *
 * 本模块统一该判定，供激活、兼容性判定、配置 schema 读取与验收矩阵共用，
 * 避免各处自行实现导致规则分叉。
 */
import fs from 'node:fs';
import path from 'node:path';

import { isPathInsidePluginRoot } from './pluginProjectScopeCore';
import { findHostPackageDirSync } from './pluginDependencyMaterializeCore';
import { resolveHostBase } from './pluginDependencyMaterialize';

/**
 * 判断入口声明是否为本地路径形态（相对/绝对/file URL/盘符）
 *
 * @param specifier 入口声明
 * @returns 是否为本地路径
 */
export function isPathLikeSpecifier(specifier: string): boolean {
  return (
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('file:') ||
    /^[A-Za-z]:[\\/]/.test(specifier)
  );
}

/**
 * 判断入口声明是否为裸模块标识符（npm 包名）
 *
 * 判据：本地路径形态一律不是；`@scope/name` 恰好两段视为作用域包名；
 * 无斜杠且无脚本扩展名的单段名视为包名；其余含斜杠形态（如 `lib/index.js`）按相对路径处理。
 *
 * @param specifier 入口声明
 * @returns 是否为裸模块标识符
 */
export function isBareModuleSpecifier(specifier: string): boolean {
  if (!specifier || isPathLikeSpecifier(specifier)) {
    return false;
  }
  if (specifier.split('/').some((segment) => segment === '..')) {
    return false;
  }
  if (specifier.startsWith('@')) {
    return specifier.split('/').length === 2;
  }
  if (!specifier.includes('/')) {
    return !/\.(?:[cm]?js|ts|json)$/i.test(specifier);
  }
  return false;
}

/**
 * 按 Node 条件优先级从 exports 值中取入口路径
 *
 * @param value exports 的某个节点（字符串 / 条件映射 / 子路径映射）
 * @param depth 递归深度（防御异常深嵌套）
 * @returns 入口相对路径；无法取值时 null
 */
function pickExportsTarget(value: unknown, depth = 0): string | null {
  if (typeof value === 'string') {
    return value.trim() || null;
  }
  if (!value || typeof value !== 'object' || depth > 4) {
    return null;
  }
  const record = value as Record<string, unknown>;
  // info 与 Node 一致：条件映射按 default → import → require → node 顺序取值
  for (const condition of ['default', 'import', 'require', 'node']) {
    if (condition in record) {
      const picked = pickExportsTarget(record[condition], depth + 1);
      if (picked) {
        return picked;
      }
    }
  }
  return null;
}

/**
 * 读取 package.json exports 字段声明的根入口（"." 子路径）
 *
 * @param exportsField package.json 的 exports 字段
 * @returns 入口相对路径；未声明根入口时 null
 */
export function readExportsRootEntry(exportsField: unknown): string | null {
  if (typeof exportsField === 'string') {
    return exportsField.trim() || null;
  }
  if (!exportsField || typeof exportsField !== 'object') {
    return null;
  }
  const record = exportsField as Record<string, unknown>;
  if ('.' in record) {
    return pickExportsTarget(record['.']);
  }
  // info 无 "." 键且键名都不是子路径（不以 "." 开头）时，整个对象即根入口条件映射
  const keys = Object.keys(record);
  if (keys.length > 0 && keys.every((key) => !key.startsWith('.'))) {
    return pickExportsTarget(record);
  }
  return null;
}

/** 包 specifier 拆分结果 */
export interface PackageSpecifier {
  /** 包名（含作用域，如 `dsh-mnemon` / `@scope/name`） */
  packageName: string;
  /** 子路径（`.` 或 `./bundle`） */
  subpath: string;
}

/**
 * 拆分包 specifier 为包名与子路径（`dsh-mnemon/bundle` → dsh-mnemon + `./bundle`）
 *
 * @param specifier 入口声明
 * @returns 拆分结果；非包形态（本地路径/带脚本扩展名的文件）时 null
 */
export function splitPackageSpecifier(specifier: string): PackageSpecifier | null {
  if (!specifier || isPathLikeSpecifier(specifier)) {
    return null;
  }
  // info 带脚本扩展名的声明按相对路径处理（如 lib/index.js、dist/agent/x.js）
  if (/\.(?:[cm]?js|ts|json)$/i.test(specifier)) {
    return null;
  }
  const segments = specifier.split('/');
  let packageName: string;
  let rest: string[];
  if (specifier.startsWith('@')) {
    if (segments.length < 2 || !segments[1]) {
      return null;
    }
    packageName = `${segments[0]}/${segments[1]}`;
    rest = segments.slice(2);
  } else {
    packageName = segments[0] ?? '';
    rest = segments.slice(1);
  }
  if (!packageName || rest.some((segment) => segment === '..')) {
    return null;
  }
  return { packageName, subpath: rest.length > 0 ? `./${rest.join('/')}` : '.' };
}

/**
 * 读取包目录 package.json 的 name
 *
 * @param pkgDir 包目录
 * @returns 包名；不可读时 null
 */
function readPackageName(pkgDir: string): string | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as {
      name?: unknown;
    };
    return typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : null;
  } catch {
    return null;
  }
}

/** 解析 exports 中的精确或单星号通配子路径。 */
function resolveExportsSubpathTarget(exportsField: unknown, subpath: string): string | null {
  if (subpath === '.') {
    return readExportsRootEntry(exportsField);
  }
  if (!exportsField || typeof exportsField !== 'object') {
    return null;
  }
  const record = exportsField as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, subpath)) {
    return pickExportsTarget(record[subpath]);
  }
  const matches = Object.entries(record)
    .filter(([key]) => key.includes('*') && (key.match(/\*/g)?.length ?? 0) === 1)
    .map(([key, value]) => {
      const [prefix = '', suffix = ''] = key.split('*');
      if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix)) {
        return null;
      }
      const wildcard = subpath.slice(prefix.length, subpath.length - suffix.length);
      const target = pickExportsTarget(value);
      return target?.includes('*') ? target.replace('*', wildcard) : null;
    })
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => right.length - left.length);
  return matches[0] ?? null;
}

/**
 * 按 package.json exports / main 解析包内子路径入口
 *
 * 解析顺序与 Node 一致：exports 子路径（按条件取值）优先，其次 main（根入口）
 * 或包根相对文件（子路径 export 未声明时）。
 *
 * @param pkgDir 包目录
 * @param subpath 子路径（`.` 或 `./x`）
 * @returns 入口文件绝对路径；无法解析时 null
 */
export function resolvePackageSubpathEntry(pkgDir: string, subpath: string): string | null {
  let parsed: { main?: unknown; exports?: unknown };
  try {
    parsed = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as {
      main?: unknown;
      exports?: unknown;
    };
  } catch {
    return null;
  }
  const candidates: string[] = [];
  const exportsField = parsed.exports;
  const exportsTarget = resolveExportsSubpathTarget(exportsField, subpath);
  if (exportsTarget) {
    candidates.push(exportsTarget);
  }
  if (subpath === '.') {
    const main = typeof parsed.main === 'string' ? parsed.main.trim() : '';
    if (main) {
      candidates.push(main);
    }
  } else {
    candidates.push(subpath);
  }
  for (const candidate of candidates) {
    const resolved = path.resolve(pkgDir, candidate);
    if (isPathInsidePluginRoot(resolved, pkgDir) && fs.existsSync(resolved)) {
      return resolved;
    }
  }
  return null;
}

/**
 * 入口解析选项（宿主基准目录可注入以隔离测试环境）
 */
export interface PluginEntryResolveOptions {
  /** 宿主基准目录（宿主 node_modules 回退解析锚点；缺省取应用根） */
  hostBase?: string;
}

/**
 * 按包 specifier 解析入口文件（插件自带依赖 → 安装目录自引用 → 宿主 node_modules 回退）
 *
 * @param installDir 插件安装目录
 * @param specifier 包 specifier（可带子路径）
 * @param options 解析选项
 * @returns 入口文件绝对路径；无法解析时 null
 */
function resolvePackageEntry(
  installDir: string,
  specifier: string,
  options: PluginEntryResolveOptions = {},
): string | null {
  const parsed = splitPackageSpecifier(specifier);
  if (!parsed) {
    return null;
  }
  // info 形态一：插件自带依赖（插件根 node_modules，含宿主 peer 链接副本）
  const nestedDir = path.join(installDir, 'node_modules', parsed.packageName);
  if (fs.existsSync(path.join(nestedDir, 'package.json'))) {
    const nested = resolvePackageSubpathEntry(nestedDir, parsed.subpath);
    if (nested) {
      return nested;
    }
  }
  // info 形态二：插件包本身就是该包（安装目录即包根，官方 patch 行常见自引用写法）
  const selfName = readPackageName(installDir);
  if (selfName && selfName === parsed.packageName) {
    const self = resolvePackageSubpathEntry(installDir, parsed.subpath);
    if (self) {
      return self;
    }
  }
  // info 形态三：宿主 node_modules 回退（官方 @deepseek-ai/* 等宿主作用域包）
  const hostBase = options.hostBase ?? resolveHostBase();
  const hostDir = findHostPackageDirSync(parsed.packageName, hostBase);
  if (hostDir) {
    const fromHost = resolvePackageSubpathEntry(hostDir, parsed.subpath);
    if (fromHost) {
      return fromHost;
    }
  }
  return null;
}

/**
 * 解析插件入口模块的绝对路径
 *
 * @param installDir 插件安装目录
 * @param entryModule 入口声明
 * @param options 解析选项（宿主基准目录可注入）
 * @returns 入口文件绝对路径；无法解析时 null
 */
export function resolvePluginEntryModulePath(
  installDir: string,
  entryModule: string,
  options: PluginEntryResolveOptions = {},
): string | null {
  if (isPathLikeSpecifier(entryModule)) {
    return path.resolve(installDir, entryModule);
  }
  // info 包 specifier（含子路径导出，如 `dsh-mnemon/bundle`）按 Node 语义解析
  const fromPackage = resolvePackageEntry(installDir, entryModule, options);
  if (fromPackage) {
    return fromPackage;
  }
  // info 相对文件声明（lib/index.js 等）：存在即返回，否则视为不可解析
  const direct = path.resolve(installDir, entryModule);
  return fs.existsSync(direct) ? direct : null;
}

/**
 * 判断解析出的入口是否位于插件根内（安全边界）
 *
 * @param installDir 插件安装目录
 * @param entryPath 入口文件绝对路径
 * @returns 是否在插件根内
 */
export function isEntryInsidePluginRoot(installDir: string, entryPath: string): boolean {
  return isPathInsidePluginRoot(entryPath, installDir);
}

/**
 * 尝试读取路径的真实形态（不存在或失败时返回解析后的绝对路径）
 *
 * @param target 目标路径
 * @returns 真实路径
 */
function safeRealpath(target: string): string {
  const resolved = path.resolve(target);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/**
 * 判断入口路径是否落在宿主 node_modules 内（安全边界：外部宿主包行允许挂载）
 *
 * 沿宿主基准目录祖先链检查每一级 `node_modules`（按真实路径比对，兼容
 * node_modules 为符号链接与 pnpm 包软链场景）。
 *
 * @param entryPath 入口文件绝对路径
 * @param hostBase 宿主基准目录（缺省取应用根）
 * @returns 是否在宿主 node_modules 内
 */
export function isHostModulePath(entryPath: string, hostBase?: string): boolean {
  const realEntry = safeRealpath(entryPath);
  const base = path.resolve(hostBase ?? resolveHostBase());
  for (let dir = base; ; dir = path.dirname(dir)) {
    const nodeModulesDir = path.join(dir, 'node_modules');
    if (fs.existsSync(nodeModulesDir)) {
      if (isPathInsidePluginRoot(realEntry, safeRealpath(nodeModulesDir))) {
        return true;
      }
    }
    if (path.dirname(dir) === dir) {
      return false;
    }
  }
}

/**
 * 判断入口路径是否在插件允许的挂载边界内（插件根内或宿主 node_modules 内）
 *
 * @param installDir 插件安装目录
 * @param entryPath 入口文件绝对路径
 * @param options 解析选项
 * @returns 是否允许挂载
 */
export function isEntryAllowedForPlugin(
  installDir: string,
  entryPath: string,
  options: PluginEntryResolveOptions = {},
): boolean {
  return isEntryInsidePluginRoot(installDir, entryPath) || isHostModulePath(entryPath, options.hostBase);
}
