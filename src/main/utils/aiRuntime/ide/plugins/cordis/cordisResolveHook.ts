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
import { builtinModules, createRequire, register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app } from 'electron';

import { aiLogger } from '../../../../logger';
import { resolvePackageSubpathEntry, splitPackageSpecifier } from '../pluginEntryResolve';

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

/** 已安装插件根注册表：包名 → 安装目录（激活/停用动态维护，模块加载器解析时查询） */
const pluginRootDirs = new Map<string, string>();

/**
 * 登记已安装插件根（激活链调用；同名后到覆盖，目录以最新激活为准）
 *
 * @param packageName 插件包名（package.json name）
 * @param installDir 插件安装目录
 */
export function registerCordisPluginRoot(packageName: string, installDir: string): void {
  if (!packageName) {
    return;
  }
  pluginRootDirs.set(packageName, path.resolve(installDir));
}

/**
 * 注销已安装插件根（停用/卸载链调用）
 *
 * @param packageName 插件包名
 */
export function unregisterCordisPluginRoot(packageName: string): void {
  pluginRootDirs.delete(packageName);
}

/**
 * 重置插件根注册表（测试用）
 */
export function resetCordisPluginRoots(): void {
  pluginRootDirs.clear();
}

/**
 * 规范化 Loader 解析基址为本地目录（兼容目录路径与官方 file URL 两种形态）
 *
 * 官方 Loader 的 baseUrl 可能为带尾斜杠的 file URL（preset 子行装配依赖）；
 * 相对解析与 createRequire 锚点都要求本地目录路径。
 *
 * @param baseUrl 解析基址（目录路径或 file URL）
 * @returns 本地目录绝对路径；无法解析时回落进程工作目录
 */
function normalizeLoaderBaseUrl(baseUrl?: string): string {
  if (!baseUrl) {
    return process.cwd();
  }
  if (baseUrl.startsWith('file:')) {
    try {
      // info 官方口径：baseUrl 是目录语义（尾斜杠结尾）；补尾斜杠后取目录段，避免丢末段
      const withSlash = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
      return fileURLToPath(new URL('.', withSlash));
    } catch {
      return process.cwd();
    }
  }
  return path.resolve(baseUrl);
}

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

/** 模块地址解析结果 */
export type CordisModuleAddress =
  /** 按地址导入（file URL） */
  | { kind: 'url'; href: string }
  /** 交原生动态 import 解析（裸 specifier 最后回落） */
  | { kind: 'native' };

/**
 * 解析 cordis Loader 的模块地址（纯函数；导入面与解析面分离以便单测）
 *
 * 裸 specifier 解析序：已安装插件根（官方 bundle 行自引用包名，如
 * `dsh-orb/computer-use`）→ 解析锚点内标准解析（插件自带副本 / 宿主 peer 链接）
 * → 原生动态 import（宿主依赖面兜底）。
 *
 * @param specifier 模块标识（相对路径 / 绝对路径 / file URL / 裸包名）
 * @param baseUrl 解析基址（目录路径或官方 file URL；可缺省）
 * @param compatModules 裸 specifier → 兼容模块 file URL（命中即短路）
 * @param pluginRoots 已安装插件根映射（包名 → 安装目录）
 * @returns 解析结果
 */
export function resolveCordisModuleAddress(
  specifier: string,
  baseUrl: string | undefined,
  compatModules: Record<string, string>,
  pluginRoots: Map<string, string>,
): CordisModuleAddress {
  if (Object.prototype.hasOwnProperty.call(compatModules, specifier)) {
    return { kind: 'url', href: compatModules[specifier] };
  }
  // info 绝对路径 / 盘符 / file URL：直接按地址导入
  if (specifier.startsWith('file:')) {
    return { kind: 'url', href: specifier };
  }
  if (path.isAbsolute(specifier) || /^[A-Za-z]:[\\/]/.test(specifier)) {
    return { kind: 'url', href: pathToFileURL(specifier).href };
  }
  const base = normalizeLoaderBaseUrl(baseUrl);
  // info 相对路径：以解析锚点目录为基准
  if (specifier.startsWith('.')) {
    return { kind: 'url', href: pathToFileURL(path.resolve(base, specifier)).href };
  }
  // info 已安装插件根：包名（可带子路径）落在登记的插件目录内时按 Node 语义定位
  const parsed = splitPackageSpecifier(specifier);
  if (parsed) {
    // info Node 内置模块（node:fs / fs）不走包解析：交原生 import
    const bareName = parsed.subpath === '.' ? parsed.packageName : null;
    if (bareName && isNodeBuiltinSpecifier(specifier)) {
      return { kind: 'native' };
    }
    const pluginDir = pluginRoots.get(parsed.packageName);
    if (pluginDir) {
      const pluginEntry = resolvePackageSubpathEntry(pluginDir, parsed.subpath);
      if (pluginEntry) {
        return { kind: 'url', href: pathToFileURL(pluginEntry).href };
      }
    }
  }
  // info 裸包名：先在解析锚点内按包规范定位（插件自带副本 / 宿主 peer 链接），失败回落宿主自身
  if (baseUrl && !isNodeBuiltinSpecifier(specifier)) {
    try {
      const requireFromBase = createRequire(path.join(base, 'index.mjs'));
      return { kind: 'url', href: pathToFileURL(requireFromBase.resolve(specifier)).href };
    } catch {
      // info 锚点内不可解析：回落宿主依赖面
    }
  }
  return { kind: 'native' };
}

/**
 * 判定是否 Node 内置模块 specifier（`node:` 前缀显式 或 核心模块名单命中）
 *
 * @param specifier 模块标识
 * @returns 是否内置模块
 */
function isNodeBuiltinSpecifier(specifier: string): boolean {
  return specifier.startsWith('node:') || builtinModules.includes(specifier);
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
      const address = resolveCordisModuleAddress(specifier, baseUrl, compatModules, pluginRootDirs);
      // info 原生回落走公共动态 import（生效于 resolve hook 线程，宿主依赖面兜底）
      return import(/* @vite-ignore */ address.kind === 'native' ? specifier : address.href);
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
 * 生成 session-store 兼容模块源码。
 *
 * 官方 appendPluginRecord 只接受真实 SessionStore 拥有的会话；IDE 门面会话
 * 通过进程级桥改走线程快照权威。非 IDE 会话仍回退宿主官方实现以保持身份和语义。
 *
 * @param hostEntryPath 宿主 dsh-session-store 入口文件绝对路径
 * @returns 兼容模块源码
 */
export function buildSessionStoreCompatModuleSource(hostEntryPath: string): string {
  const hostUrl = pathToFileURL(hostEntryPath).href;
  return `/**
 * 宿主兼容层（由 IDE 运行时生成，勿手改）：接管 IDE 会话的官方插件记录入口。
 */
import * as hostSessionStore from ${JSON.stringify(hostUrl)};
export * from ${JSON.stringify(hostUrl)};
export { default } from ${JSON.stringify(hostUrl)};

/** 官方 appendPluginRecord：IDE 门面走线程快照，宿主会话保持官方实现。 */
export function appendPluginRecord(session, type, data) {
  const bridge = globalThis[Symbol.for('yuna.dsh.session.append-plugin-record')];
  if (typeof bridge === 'function') {
    const seq = bridge(session, type, data);
    if (seq !== undefined) return seq;
  }
  return hostSessionStore.appendPluginRecord(session, type, data);
}
`;
}

/**
 * 写入 session-store 兼容模块并返回 file URL。
 *
 * @param hookDir 兼容模块落盘目录
 * @returns 兼容模块地址；宿主包不可解析或写入失败时 undefined
 */
export function ensureSessionStoreCompatModule(hookDir: string): string | undefined {
  try {
    const hostEntry = requireFromHere.resolve('@deepseek-ai/dsh-session-store');
    if (!fs.existsSync(hostEntry)) return undefined;
    const compatDir = path.join(hookDir, 'compat');
    const compatPath = path.join(compatDir, 'dsh-session-store.mjs');
    const source = buildSessionStoreCompatModuleSource(hostEntry);
    fs.mkdirSync(compatDir, { recursive: true });
    if (!fs.existsSync(compatPath) || fs.readFileSync(compatPath, 'utf8') !== source) {
      fs.writeFileSync(compatPath, source, 'utf8');
    }
    return pathToFileURL(compatPath).href;
  } catch (error) {
    aiLogger.warn(
      `[cordis] session-store 兼容模块生成失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return undefined;
  }
}

/**
 * 生成宿主兼容模块映射（裸 specifier → 兼容模块 file URL；无需兼容时为空对象）
 *
 * @param hookDir 落盘目录（缺省 userData/cordis-hooks）
 * @returns 兼容模块映射
 */
export function ensureCordisCompatModules(hookDir?: string): Record<string, string> {
  const map: Record<string, string> = {};
  const settingsPath = ensureSettingsNamespaceCompatModule(hookDir ?? defaultHookDir());
  if (settingsPath) {
    map['@deepseek-ai/dsh-settings'] = pathToFileURL(settingsPath).href;
  }
  // info 官方 ui-theme 行模块：宿主自有实现（官方生态以独立行包承载，npm 树未含该包）；
  //      行 id=ui-theme（= settings ns），Config schema {preference}，dsh-orb watchAppearance 消费
  const uiThemePath = ensureUiThemeCompatModule(hookDir ?? defaultHookDir());
  if (uiThemePath) {
    map['@deepseek-ai/dsh-client-ui-theme'] = pathToFileURL(uiThemePath).href;
  }
  const sessionStoreUrl = ensureSessionStoreCompatModule(hookDir ?? defaultHookDir());
  if (sessionStoreUrl) {
    map['@deepseek-ai/dsh-session-store'] = sessionStoreUrl;
  }
  return map;
}

/**
 * 生成宿主自有 ui-theme 行模块（官方 dsh-client-locale 相同模式）
 *
 * 官方语义：settings 文档 ns = 行 id（ui-theme），schema = 行插件 runtime 的
 * Config（volatile {preference}），值变更经 loader.update 热更并广播
 * settings/document-updated；dsh-orb watchAppearance 读 `preference`
 * （light/dark/system）投影到 helper nativeTheme.themeSource。
 * apply 关闭该行 auto 表单（宿主侧无独立偏好 UI，仅作为数据行承载）。
 *
 * @param hookDir 落盘目录
 * @returns 模块绝对路径；写入失败时 null（行不挂载，功能降级不阻断）
 */
export function ensureUiThemeCompatModule(hookDir: string): string | null {
  const compatDir = path.join(hookDir, 'compat');
  const compatPath = path.join(compatDir, 'dsh-client-ui-theme.mjs');
  const source = `/**
 * 宿主自有 ui-theme 行模块（由 IDE 运行时生成，勿手改）。
 * 官方 dsh-client-locale 相同模式：行 id 即 settings ns，Config volatile 投影。
 */
import z from '@deepseek-ai/schemastery';

/** 偏好取值域（官方 ui-theme 语义：light / dark / system） */
const PREFERENCES = ['light', 'dark', 'system'];

/** preference 字段 schema（volatile 标记：settings 表单可热编辑） */
const Preference = z.string().default('system').volatile();

/** 行插件 Config：{preference} 对象本身不 volatile，仅字段级 volatile（官方相同：外层 volatile 会挂载失败） */
const Config = z.object({
  preference: Preference,
});

export { Config };

/**
 * 行插件 apply：关闭本行 auto 表单（宿主侧无独立偏好 UI，行仅作数据承载）
 *
 * @param ctx cordis Context
 */
export function apply(ctx) {
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber));
  });
}
`;
  try {
    fs.mkdirSync(compatDir, { recursive: true });
    if (!fs.existsSync(compatPath) || fs.readFileSync(compatPath, 'utf8') !== source) {
      fs.writeFileSync(compatPath, source, 'utf8');
    }
    return compatPath;
  } catch (error) {
    aiLogger.warn(
      `[cordis] ui-theme 行模块写入失败: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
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
