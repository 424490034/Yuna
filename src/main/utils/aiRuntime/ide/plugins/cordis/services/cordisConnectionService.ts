/**
 * cordisConnectionService — cordis `ctx.connection` 服务（宿主实现）。
 *
 * 职责：
 *   1. 对外暴露 `connection.fetch.register`：插件注册精确 HTTP 路由（流式/原生响应）
 *   2. 把注册的路由挂到宿主 nodeServer 的 `/plugin-api` 前缀下，由 Express 承载
 *   3. 提供 `connection.authentication.register`：插件可注册请求鉴别器（fail-closed）
 *
 * 约束：
 *   - 路由路径必须为绝对路径且不含路径穿越
 *   - 同名路由重复注册 fail-loud（插件缺陷）
 *   - 无鉴权器时一律放行（IDE 本机回环服务，与既有 API 口径一致）
 *   - 适配层不引入 express 类型，仅用结构兼容的处理器契约
 */

/** 支持的方法（与 DSH 路由方法口径一致） */
export type CordisFetchMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** 请求体模式 */
export type CordisRequestBodyMode = 'buffered' | 'streaming';

/** 路由处理函数（Fetch 形状） */
export type CordisFetchHandler = (request: Request) => Promise<Response>;

/** 路由注册项 */
export interface CordisFetchRoute {
  /** 绝对路径（如 `/hello`） */
  path: string;
  /** 该路由拥有的方法 */
  methods: readonly CordisFetchMethod[];
  /** 请求体模式 */
  requestBody?: CordisRequestBodyMode;
  /** 处理函数 */
  fetch: CordisFetchHandler;
}

/** 请求鉴别器（返回 true 放行） */
export type CordisConnectionAuthenticator = (request: {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
}) => boolean | Promise<boolean>;

/** connection.fetch 服务面 */
export interface CordisConnectionFetch {
  /** 注册精确路由，返回异步注销函数 */
  register: (route: CordisFetchRoute) => () => Promise<void>;
}

/** connection.authentication 服务面 */
export interface CordisConnectionAuthentication {
  /** 注册请求鉴别器，返回注销函数 */
  register: (verifier: CordisConnectionAuthenticator) => () => void;
}

/** connection 服务对象形状 */
export interface CordisConnectionService {
  /** 精确路由注册表 */
  readonly fetch: CordisConnectionFetch;
  /** 请求鉴别器注册表 */
  readonly authentication: CordisConnectionAuthentication;
  /** 是否允许非回环来源（IDE 默认 false） */
  readonly allowsRemoteAuthorities: boolean;
}

/** 宿主 Express 路由挂载点（由 nodeServer 注入） */
export type CordisConnectionMount = (route: {
  path: string;
  methods: readonly string[];
  handler: (
    req: {
      method: string;
      url: string;
      headers: Record<string, string | string[] | undefined>;
      arrayBuffer: () => Promise<ArrayBuffer>;
      text: () => Promise<string>;
    },
    res: {
      status: (code: number) => { send: (body: string | Buffer) => void };
      setHeader: (name: string, value: string) => void;
    },
  ) => Promise<void>;
}) => () => Promise<void>;

/** 模块级挂载点 */
let hostMount: CordisConnectionMount | null = null;

/** 已注册路径（防重复） */
const registeredPaths = new Set<string>();

/** 已注册鉴别器 */
const authenticators = new Set<CordisConnectionAuthenticator>();

/**
 * 注入宿主挂载点（nodeServer 初始化时调用）
 *
 * @param mount 挂载实现；null 表示卸下（运行时关闭）
 */
export function configureCordisConnectionMount(mount: CordisConnectionMount | null): void {
  hostMount = mount;
}

/**
 * 校验路由路径合法性
 *
 * @param rawPath 原始路径
 * @returns 归一后的绝对路径；非法时抛错
 */
function normalizeRoutePath(rawPath: string): string {
  const value = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!value.startsWith('/')) {
    throw new Error(`connection.fetch route path must be absolute: "${rawPath}"`);
  }
  if (value.includes('..')) {
    throw new Error(`connection.fetch route path must not traverse: "${rawPath}"`);
  }
  return value;
}

/**
 * 创建 connection 服务实例
 *
 * @param options 是否允许非回环来源
 * @returns 服务对象
 */
export function createCordisConnectionService(
  options: { allowsRemoteAuthorities?: boolean } = {},
): CordisConnectionService {
  return {
    allowsRemoteAuthorities: options.allowsRemoteAuthorities === true,

    fetch: {
      register(route: CordisFetchRoute): () => Promise<void> {
        const path = normalizeRoutePath(route.path);
        if (typeof route.fetch !== 'function') {
          throw new TypeError(`connection.fetch route "${path}" must declare fetch()`);
        }
        if (registeredPaths.has(path)) {
          throw new Error(`connection.fetch route "${path}" is already registered`);
        }
        if (!hostMount) {
          throw new Error('connection.fetch is unavailable: host HTTP server is not mounted');
        }
        registeredPaths.add(path);
        // info 交给宿主 Express 挂载：把 Express 请求/响应适配为 Fetch 语义
        const unmount = hostMount({
          path,
          methods: route.methods,
          handler: async (req, res) => {
            // info 鉴权器依序判定；任一拒绝即 403（fail-closed）
            for (const verifier of authenticators) {
              const allowed = await verifier({ method: req.method, url: req.url, headers: req.headers });
              if (!allowed) {
                res.status(403).send('forbidden');
                return;
              }
            }
            const body =
              req.method === 'GET' || req.method === 'HEAD'
                ? undefined
                : await req.arrayBuffer();
            const response = await route.fetch(
              new Request(`http://127.0.0.1${req.url}`, {
                method: req.method,
                headers: Object.entries(req.headers).flatMap(([key, value]) =>
                  value === undefined
                    ? []
                    : Array.isArray(value)
                      ? value.map((item) => [key, item] as [string, string])
                      : [[key, value] as [string, string]],
                ),
                ...(body && body.byteLength > 0 ? { body } : {}),
              }),
            );
            const text = await response.text();
            for (const [name, value] of response.headers.entries()) {
              res.setHeader(name, value);
            }
            res.status(response.status).send(text);
          },
        });
        let removed = false;
        return async () => {
          if (removed) return;
          removed = true;
          registeredPaths.delete(path);
          await unmount();
        };
      },
    },

    authentication: {
      register(verifier: CordisConnectionAuthenticator): () => void {
        authenticators.add(verifier);
        return () => {
          authenticators.delete(verifier);
        };
      },
    },
  };
}

/**
 * 清空注册表（运行时关闭时调用）
 */
export function resetCordisConnection(): void {
  registeredPaths.clear();
  authenticators.clear();
  hostMount = null;
}
