/**
 * cordisResolveHook — ESM 解析 hook：宿主 node_modules 兜底（最后防线）。
 *
 * 生态背景：DSH 官方引擎对宿主作用域 peer 包（@deepseek-ai/* 等）以宿主内置副本
 * 重映射解析。本宿主的主防线是安装期物化（依赖安装 + peer 链接），本模块提供
 * 进程级 resolve hook 作为最后防线：裸 specifier 标准解析失败时，以宿主应用根为
 * 解析锚点重试（沿用 import 条件，保持模块身份一致）。
 *
 * 实现：运行时把 hook 源码写入可写目录（打包后 asar 不可写），经 node:module
 * register 挂进 ESM hooks 线程；注册失败只降级（记录告警），不阻断启动。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire, register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';

import { aiLogger } from '../../../../logger';

/** 本模块文件的 require 构造器（按包名定位宿主依赖副本） */
const requireFromHere = createRequire(__filename);

/** 注册器签名（可注入，测试用） */
type ResolveHookRegistrar = (url: string) => Promise<void>;

/** 注册入参 */
export interface CordisResolveHookOptions {
  /** 宿主解析锚点目录（兜底重试的解析基准） */
  anchorDir: string;
  /** hook 文件落盘目录（缺省 userData/cordis-hooks，不可用时回落系统临时目录） */
  hookDir?: string;
  /** 注册器（缺省 node:module register） */
  registerFn?: ResolveHookRegistrar;
}

/** 进程级注册标记（module.register 每进程仅一次） */
let registered = false;

/**
 * 宿主模块加载器（供 cordis Loader 的 internal.import 使用）
 *
 * 官方 Loader 在有 `loader.internal` 时优先走 Node **内部** ESM loader，这条路径
 * 绕过 `module.register` 的 resolve hook，导致：
 *   1. 宿主兼容模块（settingsNamespace 垫片）对插件导入不生效；
 *   2. Node 24 内部 loader 与公共 import 混用时出现
 *      “module imported again after being required. Status = 0” 的僵死状态。
 *
 * 因此宿主提供等价加载器：按 Node 语义解析地址（兼容映射优先 → 相对/绝对 → 包名），
 * 统一走公共动态 import（生效于 hooks 线程，模块缓存与真实 ESM 语义一致）。
 */
export interface CordisHostModuleLoader {
  /** 导入模块（baseUrl 为解析锚点目录） */
  import(specifier: string, baseUrl?: string): Promise<unknown>;
}

/**
 * 创建宿主模块加载器（兼容映射优先，其余按 Node 语义解析后走公共 import）
 *
 * @param compatModules 裸 specifier → 兼容模块 file URL
 * @returns 模块加载器
 */
export function createCordisHostModuleLoader(
  compatModules: Record<string, string> = {},
): CordisHostModuleLoader {
  return {
    async import(specifier: string, baseUrl?: string): Promise<unknown> {
      if (Object.prototype.hasOwnProperty.call(compatModules, specifier)) {
        return import(/* @vite-ignore */ compatModules[specifier]);
      }
      // info 绝对路径 / 盘符 / file URL：直接按地址导入
      if (specifier.startsWith('file:')) {
        return import(/* @vite-ignore */ specifier);
      }
      if (path.isAbsolute(specifier) || /^[A-Za-z]:[\\/]/.test(specifier)) {
        return import(/* @vite-ignore */ pathToFileURL(specifier).href);
      }
      // info 相对路径：以解析锚点目录为基准
      if (specifier.startsWith('.')) {
        const base = baseUrl ? path.resolve(baseUrl) : process.cwd();
        return import(/* @vite-ignore */ pathToFileURL(path.resolve(base, specifier)).href);
      }
      // info 裸包名：先在解析锚点内按包规范定位（插件自带副本 / 宿主 peer 链接），失败回落宿主自身
      if (baseUrl) {
        try {
          const requireFromBase = createRequire(path.join(path.resolve(baseUrl), 'index.mjs'));
          return await import(/* @vite-ignore */ pathToFileURL(requireFromBase.resolve(specifier)).href);
        } catch {
          // info 锚点内不可解析：回落宿主依赖面
        }
      }
      return import(/* @vite-ignore */ specifier);
    },
  };
}

/**
 * 生成 settingsNamespace 兼容模块源码
 *
 * 官方背景：`settingsNamespace(name)` 是 dsh 主干新增的导出（`SettingsNamespace`
 * 为 Branded 字符串，运行时即名字本身），但 npm 已发布的最新版
 * `@deepseek-ai/dsh-settings`（0.2.3-alpha.4，alpha 标签）尚未导出该符号；
 * 生态插件（如 dsh-at-file 0.6.3）已按新版 API 编译，按官方语义直接 import。
 *
 * 本兼容模块以宿主依赖副本为唯一真实来源（`export *` 保持其余导出与模块身份不变），
 * 仅补上缺失的函数，语义与官方实现一致（返回命名空间标量）。
 *
 * @param hostEntryPath 宿主 dsh-settings 入口文件绝对路径
 * @returns 兼容模块源码
 */
export function buildSettingsCompatModuleSource(hostEntryPath: string): string {
  const hostUrl = pathToFileURL(hostEntryPath).href;
  return `/**
 * 宿主兼容层（由 IDE 运行时生成，勿手改）：补齐官方 settingsNamespace 导出。
 */
export * from ${JSON.stringify(hostUrl)};
export { default } from ${JSON.stringify(hostUrl)};

/** 官方 settingsNamespace(name)：返回命名空间标量（运行时即字符串本身） */
export function settingsNamespace(name) {
  return name;
}
`;
}

/**
 * 生成宿主兼容模块映射（裸 specifier → 兼容模块 file URL；无需兼容时为空对象）
 *
 * @param hookDir 落盘目录（缺省 userData/cordis-hooks）
 * @returns 兼容模块映射
 */
export function ensureCordisCompatModules(hookDir?: string): Record<string, string> {
  const compatPath = ensureSettingsNamespaceCompatModule(hookDir ?? defaultHookDir());
  if (!compatPath) {
    return {};
  }
  return { '@deepseek-ai/dsh-settings': pathToFileURL(compatPath).href };
}

/**
 * 解析宿主 node_modules 内 dsh-settings 的入口文件
 *
 * @returns 入口绝对路径；不可解析时 null
 */
function resolveHostSettingsEntry(): string | null {
  try {
    const resolved = requireFromHere.resolve('@deepseek-ai/dsh-settings');
    return fs.existsSync(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

/**
 * 判断模块入口是否已自行导出指定符号
 *
 * @param entryPath 模块入口绝对路径
 * @param symbol 符号名
 * @returns 已导出（或无法判定）为 true
 */
function moduleExportsSymbol(entryPath: string, symbol: string): boolean {
  try {
    return fs.readFileSync(entryPath, 'utf8').includes(symbol);
  } catch {
    // info 读取失败时保守视为已支持，不注入兼容模块
    return true;
  }
}

/**
 * 生成宿主兼容模块文件（按需；已支持时返回 null）
 *
 * @param hookDir 落盘目录（与 resolve hook 同目录）
 * @returns 兼容模块绝对路径；无需/无法生成时 null
 */
export function ensureSettingsNamespaceCompatModule(hookDir: string): string | null {
  const hostEntry = resolveHostSettingsEntry();
  if (!hostEntry || moduleExportsSymbol(hostEntry, 'settingsNamespace')) {
    return null;
  }
  const compatDir = path.join(hookDir, 'compat');
  const compatPath = path.join(compatDir, 'dsh-settings.mjs');
  const source = buildSettingsCompatModuleSource(hostEntry);
  try {
    fs.mkdirSync(compatDir, { recursive: true });
    if (!fs.existsSync(compatPath) || fs.readFileSync(compatPath, 'utf8') !== source) {
      fs.writeFileSync(compatPath, source, 'utf8');
    }
    return compatPath;
  } catch (error) {
    aiLogger.warn(
      `[cordis] settingsNamespace 兼容模块写入失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}

/**
 * 生成 hook 源码（内嵌宿主锚点与兼容模块映射，供 hooks 线程加载）
 *
 * @param anchorDir 宿主解析锚点目录
 * @param compatModules 裸 specifier → 宿主兼容模块 file URL（优先于标准解析）
 * @returns hook 源码
 */
export function buildResolveHookSource(
  anchorDir: string,
  compatModules: Record<string, string> = {},
): string {
  return `/**
 * 宿主兜底解析 hook（由 IDE 运行时生成；裸 specifier 标准解析失败时按宿主锚点重试）
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ANCHOR_DIR = ${JSON.stringify(anchorDir)};

/** 宿主兼容模块：官方新增 API 的宿主侧等价实现（命中即短路，优先于标准解析） */
const COMPAT_MODULES = ${JSON.stringify(compatModules)};

const RETRY_CODES = new Set([
  'ERR_MODULE_NOT_FOUND',
  'ERR_PACKAGE_PATH_NOT_EXPORTED',
  'ERR_UNSUPPORTED_DIR_IMPORT',
]);

function isBareSpecifier(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('#') || specifier.startsWith('file:')) return false;
  if (path.isAbsolute(specifier)) return false;
  return !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(specifier);
}

export async function resolve(specifier, context, nextResolve) {
  if (Object.prototype.hasOwnProperty.call(COMPAT_MODULES, specifier)) {
    return { url: COMPAT_MODULES[specifier], shortCircuit: true };
  }
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (!isBareSpecifier(specifier) || !RETRY_CODES.has(error?.code)) throw error;
    try {
      const parentURL = pathToFileURL(path.join(ANCHOR_DIR, 'anchor.mjs')).href;
      return await nextResolve(specifier, { ...context, parentURL });
    } catch {
      throw error;
    }
  }
}
`;
}

/**
 * 读取 hook 文件落盘目录（userData 优先，系统临时目录回落）
 *
 * @returns 落盘目录绝对路径
 */
function defaultHookDir(): string {
  try {
    const userData = app?.getPath?.('userData');
    if (userData) {
      return path.join(userData, 'cordis-hooks');
    }
  } catch {
    // info 非 Electron 环境回落临时目录
  }
  return path.join(os.tmpdir(), 'yuna-cordis-hooks');
}

/**
 * 注册宿主兜底解析 hook（幂等；失败仅告警不抛出）
 *
 * @param options 注册选项
 */
export async function registerCordisResolveHook(options: CordisResolveHookOptions): Promise<void> {
  if (registered) {
    return;
  }
  const hookDir = options.hookDir ?? defaultHookDir();
  // info 宿主兼容模块：为按新版 API 编译的生态插件补齐官方新增导出（见上方语义说明）
  const compatModules = ensureCordisCompatModules(hookDir);
  const settingsCompatPath = compatModules['@deepseek-ai/dsh-settings']
    ? path.join(hookDir, 'compat', 'dsh-settings.mjs')
    : null;
  const source = buildResolveHookSource(options.anchorDir, compatModules);
  const hookPath = path.join(hookDir, 'resolve-hooks.mjs');
  try {
    fs.mkdirSync(hookDir, { recursive: true });
    // info 内容变化时覆盖（同版本复用旧文件，避免 hooks 线程持有句柄时写冲突）
    if (!fs.existsSync(hookPath) || fs.readFileSync(hookPath, 'utf8') !== source) {
      fs.writeFileSync(hookPath, source, 'utf8');
    }
  } catch (error) {
    aiLogger.warn(
      `[cordis] resolve hook 文件写入失败: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  if (settingsCompatPath) {
    aiLogger.info(
      `[cordis] settingsNamespace 兼容模块已生效（宿主 dsh-settings 未导出该符号）: ${settingsCompatPath}`,
    );
  }
  try {
    const registerFn = options.registerFn ?? (async (url: string) => register(url));
    await registerFn(pathToFileURL(hookPath).href);
    registered = true;
    aiLogger.info(`[cordis] resolve hook registered (anchor=${options.anchorDir})`);
  } catch (error) {
    aiLogger.warn(
      `[cordis] resolve hook 注册失败（依赖物化为主防线）: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/**
 * 读取 hook 是否已在本进程注册
 *
 * @returns 是否已注册
 */
export function isCordisResolveHookRegistered(): boolean {
  return registered;
}

/**
 * 重置注册标记（测试用）
 */
export function resetCordisResolveHookRegistration(): void {
  registered = false;
}
