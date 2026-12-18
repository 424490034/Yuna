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

/** 官方 admit 裁决（拒绝时携带 rejection，放行时无该键） */
export interface CordisAdmitVerdict {
  /** 拒绝响应（官方语义：verdict 带 rejection 键即拒绝） */
  rejection?: { status: number; message: string };
}

/** 官方 fence 面的请求形状（插件传原生 http.IncomingMessage，仅用 remoteAddress） */
export interface CordisConnectionRequestLike {
  socket?: { remoteAddress?: string };
}

/** connection 服务对象形状 */
export interface CordisConnectionService {
  /** 精确路由注册表 */
  readonly fetch: CordisConnectionFetch;
  /** 请求鉴别器注册表 */
  readonly authentication: CordisConnectionAuthentication;
  /** 是否允许非回环来源（IDE 默认 false） */
  readonly allowsRemoteAuthorities: boolean;
  /**
   * 官方 fence 语义：裁决一个请求。放行返回不带 rejection 的 verdict，
   * 拒绝返回 `{ rejection }`。dsh 生态插件（better-sidebar / vision-router 等）
   * 以 `connection.admit` 存在性探测宿主鉴权面，缺席时插件路由全部不可用。
   */
  readonly admit: (request: CordisConnectionRequestLike) => CordisAdmitVerdict;
  /**
   * 官方 fence 语义的 rejection 形式：放行返回 undefined，拒绝返回 rejection。
   * 与 admit 同一裁决，仅供偏好该形状的插件调用。
   */
  readonly requestRejection: (
    request: CordisConnectionRequestLike,
  ) => CordisAdmitVerdict['rejection'] | undefined;
  /**
   * 官方鉴权探针：请求是否通过 fence 裁决（等价 admit 无 rejection）
   * dsh-orb 等生态插件以 `connection.isAuthenticated(request)` 判定路由准入。
   */
  readonly isAuthenticated: (request: CordisConnectionRequestLike) => boolean;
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

import { getSharedPluginState } from '../../sharedPluginState';

/** 模块级挂载点、已注册路径与鉴别器（跨 chunk 共享单例） */
const connectionState = getSharedPluginState('cordisConnectionService.state', () => ({
  hostMount: null as CordisConnectionMount | null,
  registeredPaths: new Set<string>(),
  authenticators: new Set<CordisConnectionAuthenticator>(),
}));
const { registeredPaths, authenticators } = connectionState;

/**
 * 注入宿主挂载点（nodeServer 初始化时调用）
 *
 * @param mount 挂载实现；null 表示卸下（运行时关闭）
 */
export function configureCordisConnectionMount(mount: CordisConnectionMount | null): void {
  connectionState.hostMount = mount;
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
 * 回环地址判定（IPv4/IPv6/IPv4-mapped IPv6）
 *
 * @param remote 请求来源地址
 * @returns 是否回环
 */
function isLoopbackRemote(remote: string): boolean {
  return (
    remote === '127.0.0.1' ||
    remote === '::1' ||
    remote === '::ffff:127.0.0.1' ||
    remote === 'localhost'
  );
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
  const allowsRemoteAuthorities = options.allowsRemoteAuthorities === true;
  // info 官方 fence 裁决：回环放行（verdict 无 rejection 键）；非回环拒绝（403）。
  //      allowsRemoteAuthorities 时非回环也放行（官方 remote authorities 语义）
  const admit = (request: CordisConnectionRequestLike): CordisAdmitVerdict => {
    if (allowsRemoteAuthorities) return {};
    const remote = request?.socket?.remoteAddress ?? '';
    if (isLoopbackRemote(remote)) return {};
    return { rejection: { status: 403, message: 'forbidden' } };
  };
  return {
    allowsRemoteAuthorities,

    admit,

    requestRejection: (request) => admit(request).rejection,

    isAuthenticated: (request) => admit(request).rejection === undefined,

    fetch: {
      register(route: CordisFetchRoute): () => Promise<void> {
        const path = normalizeRoutePath(route.path);
        if (typeof route.fetch !== 'function') {
          throw new TypeError(`connection.fetch route "${path}" must declare fetch()`);
        }
        if (registeredPaths.has(path)) {
          throw new Error(`connection.fetch route "${path}" is already registered`);
        }
        if (!connectionState.hostMount) {
          throw new Error('connection.fetch is unavailable: host HTTP server is not mounted');
        }
        registeredPaths.add(path);
        // info 交给宿主 Express 挂载：把 Express 请求/响应适配为 Fetch 语义
        const unmount = connectionState.hostMount({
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
  connectionState.hostMount = null;
}
