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

/** 可注入的源码获取器（测试替换；缺省用 fetch） */
export type PluginClientSourceFetcher = (url: string) => Promise<string>;

/** 缺省获取器：走宿主 HTTP 端点取源码文本 */
const defaultFetcher: PluginClientSourceFetcher = async (url) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`plugin-client-fetch-failed: ${response.status}`);
  }
  return response.text();
};

/** 当前获取器（测试可替换） */
let sourceFetcher: PluginClientSourceFetcher = defaultFetcher;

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
    let blobUrl: string | null = null;
    try {
      const source = await sourceFetcher(key);
      const blob = new Blob([source], { type: 'text/javascript' });
      blobUrl = URL.createObjectURL(blob);
      // info 动态 import 走 Blob URL：插件代码不进入宿主打包产物
      const loaded: unknown = await import(/* @vite-ignore */ blobUrl);
      const module = (loaded ?? {}) as PluginClientModule;
      moduleCache.set(key, module);
      return { ok: true, module, cached: false };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        cached: false,
      };
    } finally {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}

/**
 * 清空加载缓存（插件更新或测试用）
 *
 * @param url 指定地址；缺省清空全部
 */
export function clearPluginClientCache(url?: string): void {
  if (url) {
    moduleCache.delete(url.trim());
    inflight.delete(url.trim());
    return;
  }
  moduleCache.clear();
  inflight.clear();
}
