/**
 * pluginClientLoader — 插件客户端模块的远程加载（渲染层，Spike H3 路径）。
 *
 * 加载链：插件包内客户端入口 → 宿主 HTTP 端点取源码 → Blob URL → 动态 import。
 * 这样插件代码不进入打包产物，也不需要 Node 权限，符合渲染层安全边界。
 *
 * 约束：
 *   - 只接受 http(s) 与 blob 结果，拒绝 file:// 与任意本地路径
 *   - 同一 URL 重复加载复用同一 Promise（并发去重，避免重复求值）
 *   - 加载失败必须回收 Blob URL，防止内存泄漏
 */

/** 客户端模块导出面（插件自定义；宿主只要求可读取 slots/activate） */
export type PluginClientModule = Record<string, unknown>;

/** 加载结果 */
export interface PluginClientLoadResult {
  /** 是否加载成功 */
  ok: boolean;
  /** 模块导出（成功时存在） */
  module?: PluginClientModule;
  /** 失败原因 */
  error?: string;
  /** 是否命中缓存 */
  cached: boolean;
}

/** 单 URL 的加载缓存（成功缓存模块，失败不缓存以便重试） */
const moduleCache = new Map<string, PluginClientModule>();
/** 进行中的加载（并发去重） */
const inflight = new Map<string, Promise<PluginClientLoadResult>>();
/** 预写源码缓存（combo 批量拉取分发；U6 全套。命中后跳过 fetch、仍走求值） */
const sourcePrefetch = new Map<string, string>();
/** 已拉取源码缓存（隔离域预执行与加载共享；按 URL 回收，避免重复往返） */
const sourceCache = new Map<string, string>();
/** 进行中的源码拉取（并发去重） */
const sourceInflight = new Map<string, Promise<string>>();
/** 进程内加载缓存条目上限（超出后按写入序淘汰最早条目，避免跨工作区累积） */
const MAX_PLUGIN_CLIENT_CACHE_ENTRIES = 256;

/**
 * 写入有界缓存（命中键刷新写入序，超限淘汰最早条目）
 *
 * @param map 目标缓存表
 * @param key 缓存键
 * @param value 缓存值
 */
function setBoundedCacheEntry<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > MAX_PLUGIN_CLIENT_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    map.delete(oldest);
  }
}

/** 可注入的源码获取器（测试替换；缺省用 fetch） */
export type PluginClientSourceFetcher = (url: string) => Promise<string>;

/**
 * 可注入的模块求值器（测试替换；缺省走 Blob + 动态 import）
 *
 * 生产路径必须用 Blob 求值（CSP 只放行 blob:）；测试环境无 Blob URL 能力，
 * 通过替换求值器注入受控模块导出，保持生产实现不被测试妥协。
 */
export type PluginClientModuleEvaluator = (source: string, url: string) => Promise<PluginClientModule>;

/** 插件源码获取超时（毫秒）：挂起请求会让该插件的串行激活链永久占位 */
export const PLUGIN_CLIENT_FETCH_TIMEOUT_MS = 15_000;

/** 缺省获取器：走宿主 HTTP 端点取源码文本（带超时，避免挂起锁死串行链） */
const defaultFetcher: PluginClientSourceFetcher = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(PLUGIN_CLIENT_FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`plugin-client-fetch-failed: ${response.status}`);
  }
  return response.text();
};

/** 缺省求值器：Blob URL + 动态 import（插件代码不进入宿主打包产物） */
const defaultEvaluator: PluginClientModuleEvaluator = async (source) => {
  const blob = new Blob([source], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    const loaded: unknown = await import(/* @vite-ignore */ blobUrl);
    return (loaded ?? {}) as PluginClientModule;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
};

/** 当前获取器（测试可替换） */
let sourceFetcher: PluginClientSourceFetcher = defaultFetcher;

/** 当前求值器（测试可替换） */
let moduleEvaluator: PluginClientModuleEvaluator = defaultEvaluator;

/**
 * 替换源码获取器（测试用）
 *
 * @param fetcher 获取器；null 恢复缺省
 */
export function configurePluginClientSourceFetcher(
  fetcher: PluginClientSourceFetcher | null,
): void {
  sourceFetcher = fetcher ?? defaultFetcher;
}

/**
 * 替换模块求值器（测试用）
 *
 * @param evaluator 求值器；null 恢复缺省
 */
export function configurePluginClientModuleEvaluator(
  evaluator: PluginClientModuleEvaluator | null,
): void {
  moduleEvaluator = evaluator ?? defaultEvaluator;
}

/**
 * 拉取源码文本（并发去重；不写缓存，由调用方决定是否托管）
 *
 * @param key 入口源码地址
 * @returns 源码文本
 */
async function fetchSourceText(key: string): Promise<string> {
  const pending = sourceInflight.get(key);
  if (pending) {
    return pending;
  }
  const task = Promise.resolve().then(() => sourceFetcher(key));
  sourceInflight.set(key, task);
  try {
    return await task;
  } finally {
    if (sourceInflight.get(key) === task) {
      sourceInflight.delete(key);
    }
  }
}

/**
 * 校验加载地址合法性
 *
 * @param url 原始地址
 * @returns 是否可作为插件客户端入口
 */
export function isLoadablePluginClientUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  // info 只允许网络地址；本地路径与 file:// 一律拒绝（渲染层无文件权限）
  return /^https?:\/\//i.test(trimmed);
}

/**
 * 加载插件客户端模块
 *
 * @param url 模块源码地址（宿主 HTTP 端点）
 * @returns 加载结果
 */
export async function loadPluginClientModule(url: string): Promise<PluginClientLoadResult> {
  const key = url.trim();
  if (!isLoadablePluginClientUrl(key)) {
    return { ok: false, error: 'plugin-client-url-invalid', cached: false };
  }
  const cachedModule = moduleCache.get(key);
  if (cachedModule) {
    return { ok: true, module: cachedModule, cached: true };
  }
  const pending = inflight.get(key);
  if (pending) {
    return pending;
  }
  const task = (async (): Promise<PluginClientLoadResult> => {
    try {
      // info U6 全套：combo 预写源码优先（单请求已拉全），其次已缓存源码，缺失再走单文件 fetch
      const source =
        sourcePrefetch.get(key) ?? sourceCache.get(key) ?? (await fetchSourceText(key));
      // info 求值策略可注入：生产走 Blob + 动态 import（插件代码不进入宿主打包产物）
      const module = await moduleEvaluator(source, key);
      setBoundedCacheEntry(moduleCache, key, module);
      // info 求值成功才托管源码：失败不缓存源码，保持失败可重试语义
      setBoundedCacheEntry(sourceCache, key, source);
      // info 预写源码已转入正式源码缓存：移除预写项避免同一 URL 双份驻留
      sourcePrefetch.delete(key);
      return { ok: true, module, cached: false };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        cached: false,
      };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}

/**
 * 拉取插件客户端源码文本（不做求值；script 隔离域 realm 预执行用）
 *
 * 走与 loadPluginClientModule 同一获取器（combo 预写优先、已缓存源码其次，缺失走单文件端点，
 * 并发拉取共享同一 Promise）；成功结果写入源码缓存，供加载器按需复用与按代回收。
 *
 * @param url 入口源码地址
 * @returns 源码文本；非法地址或拉取失败为 null（调用方降级）
 */
export async function fetchPluginClientSource(url: string): Promise<string | null> {
  const key = url.trim();
  if (!isLoadablePluginClientUrl(key)) {
    return null;
  }
  const prefetched = sourcePrefetch.get(key);
  if (prefetched !== undefined) {
    return prefetched;
  }
  const cached = sourceCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  try {
    const source = await fetchSourceText(key);
    setBoundedCacheEntry(sourceCache, key, source);
    return source;
  } catch {
    return null;
  }
}

/**
 * 预写单个 URL 的源码缓存（combo 批量拉取后按入口分发；U6 全套）
 *
 * 命中后 loadPluginClientModule 跳过 fetch、直接求值该源码（仍走求值器与模块缓存）。
 * 仅预写成功态；已缓存模块或已有预写的 URL 跳过（首写优先，与加载时序无关）。
 *
 * @param url 入口源码地址
 * @param source combo 组合文本（各入口 bundle 已按序拼接，求值期各自 load 注册）
 */
export function putPluginClientSource(url: string, source: string): void {
  const key = url.trim();
  if (
    !isLoadablePluginClientUrl(key) ||
    moduleCache.has(key) ||
    sourcePrefetch.has(key) ||
    sourceCache.has(key)
  ) {
    return;
  }
  setBoundedCacheEntry(sourcePrefetch, key, source);
}

/**
 * 预置已求值的模块缓存（script 隔离域已在 iframe 注册 factory 时避免主页面重复求值）
 *
 * @param url 入口源码地址
 * @param module 模块导出面
 */
export function putPluginClientModule(url: string, module: PluginClientModule): void {
  const key = url.trim();
  if (!isLoadablePluginClientUrl(key)) {
    return;
  }
  setBoundedCacheEntry(moduleCache, key, module);
}

/**
 * 回收单个 URL 的模块求值缓存（保留源码缓存，供重载时免网络重新求值）
 *
 * @param url 入口源码地址
 */
export function evictPluginClientModule(url: string): void {
  const key = url.trim();
  moduleCache.delete(key);
  inflight.delete(key);
}

/**
 * 清空加载缓存（插件更新或测试用）
 *
 * @param url 指定地址；缺省清空全部
 */
export function clearPluginClientCache(url?: string): void {
  if (url) {
    const key = url.trim();
    moduleCache.delete(key);
    sourcePrefetch.delete(key);
    sourceCache.delete(key);
    inflight.delete(key);
    sourceInflight.delete(key);
    return;
  }
  moduleCache.clear();
  sourcePrefetch.clear();
  sourceCache.clear();
  inflight.clear();
  sourceInflight.clear();
}
