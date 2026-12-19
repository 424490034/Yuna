/**
 * cordisWebServerRoutes — 官方 webServer 路由表的轻量读取面。 *
 * 反代命中判定数据源：插件运行时通过 webServer.register 注册路由（exact/prefix 两类），
 * dsh 客户端把路由算死在页面 origin 的首段（如 dsh-pet 的 /dsh-pet-7340）。
 * 反代按「路由表首段 + 标准段 /plugins」动态判定，不再维护插件名单。
 *
 * 独立成模块：nodeServer 反代与 cordis 挂载层互不拉入对方依赖树。
 */

import { getSharedPluginState } from '../../sharedPluginState';

/** webServer 实例的最小形状（exact/prefixes 两张路由表） */
interface WebServerRoutesView {
  /** 精确路由表（path → route） */
  exact?: Map<string, unknown>;
  /** 前缀路由表（path → route） */
  prefixes?: Map<string, unknown>;
}

/** 已挂载的官方 webServer 实例引用（挂载层写入；跨 chunk 共享单例） */
const mountedWebServerState = getSharedPluginState(
  'cordisWebServerRoutes.mountedWebServer',
  () => ({ current: undefined as WebServerRoutesView | undefined }),
);

/**
 * 登记官方 webServer 实例（cordisHostServiceMount 挂载后调用）
 *
 * @param webServer webServer 实例（按最小形状收窄）
 */
export function setCordisWebServerRoutes(webServer: unknown): void {
  mountedWebServerState.current = webServer as WebServerRoutesView | undefined;
}

/** 清空实例引用（运行时关闭时调用） */
export function resetCordisWebServerRoutes(): void {
  mountedWebServerState.current = undefined;
}

/**
 * 列出 webServer 已注册路由的请求前缀
 *
 * @returns 已注册路由的首段集合
 */
export function listCordisWebServerRoutePrefixes(): string[] {
  const prefixes = new Set<string>();
  const collect = (table: Map<string, unknown> | undefined): void => {
    if (!table) {
      return;
    }
    for (const routePath of table.keys()) {
      // info 路由 path 形如 /dsh-pet-7340/... 或 /plugins/...：取首段
      const first = routePath.split('/').filter(Boolean)[0];
      if (first) {
        prefixes.add(`/${first}`);
      }
    }
  };
  collect(mountedWebServerState.current?.exact);
  collect(mountedWebServerState.current?.prefixes);
  return [...prefixes];
}

/**
 * 判断请求路径是否命中插件 webServer 自己登记的精确路由或具体前缀路由。
 *
 * nodeServer 默认保护宿主 `/api` 命名空间；但官方插件常把控制面固定写成
 * `/api/<plugin>/*` 并通过 webServer 注册。这里只在插件确实声明了该路径（精确）
 * 或至少两段的具体前缀（例如 `/api/bcdp`）时放行反代，避免宽泛的 `/api` 或
 * `/mcp` 注册截胡宿主既有接口。
 *
 * @param reqPath 不含查询串的请求路径
 * @returns 存在可安全优先转发的插件路由时返回 true
 */
export function hasCordisWebServerScopedRoute(reqPath: string): boolean {
  if (!reqPath.startsWith('/')) {
    return false;
  }
  const normalized = reqPath.length > 1 ? reqPath.replace(/\/+$/, '') : reqPath;
  if (mountedWebServerState.current?.exact?.has(normalized)) {
    return true;
  }
  for (const rawPrefix of mountedWebServerState.current?.prefixes?.keys() ?? []) {
    const prefix = rawPrefix.length > 1 ? rawPrefix.replace(/\/+$/, '') : rawPrefix;
    const segmentCount = prefix.split('/').filter(Boolean).length;
    if (segmentCount < 2) {
      continue;
    }
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}
