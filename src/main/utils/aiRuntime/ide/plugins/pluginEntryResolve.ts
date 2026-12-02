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
 * 读取包目录 package.json 的 main 入口（并校验落在包目录内且存在）
 *
 * @param pkgDir 包目录
 * @returns 入口文件绝对路径；无声明或不存在时 null
 */
function readPackageMainEntry(pkgDir: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { main?: unknown };
    const main = typeof parsed.main === 'string' ? parsed.main.trim() : '';
    if (!main) {
      return null;
    }
    const resolved = path.resolve(pkgDir, main);
    return isPathInsidePluginRoot(resolved, pkgDir) && fs.existsSync(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

/**
 * 按裸包名在插件目录内解析入口文件
 *
 * @param installDir 插件安装目录
 * @param specifier 裸包名
 * @returns 入口文件绝对路径；无法解析时 null
 */
function resolveBareModuleEntry(installDir: string, specifier: string): string | null {
  // info 形态一：插件自带依赖（<installDir>/node_modules/<pkg>）
  const nestedEntry = readPackageMainEntry(path.join(installDir, 'node_modules', specifier));
  if (nestedEntry) {
    return nestedEntry;
  }
  // info 形态二：插件包本身就是该包（安装目录即包根）
  try {
    const raw = fs.readFileSync(path.join(installDir, 'package.json'), 'utf8');
    const selfName = (JSON.parse(raw) as { name?: unknown }).name;
    if (typeof selfName === 'string' && selfName.trim() === specifier) {
      return readPackageMainEntry(installDir);
    }
  } catch {
    // info 无 package.json 或非法：按不可解析处理
  }
  return null;
}

/**
 * 解析插件入口模块的绝对路径
 *
 * @param installDir 插件安装目录
 * @param entryModule 入口声明
 * @returns 入口文件绝对路径；无法解析时 null
 */
export function resolvePluginEntryModulePath(installDir: string, entryModule: string): string | null {
  if (!isBareModuleSpecifier(entryModule)) {
    return path.resolve(installDir, entryModule);
  }
  return resolveBareModuleEntry(installDir, entryModule);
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
