/**
 * cordisPluginRouteProxy — 插件路由反向代理中间件（nodeServer）。
 *
 * dsh 插件客户端把插件路由算死在页面 origin 上（/dsh-pet-7340、/plugins/...），
 * 而 cordis webServer 独立监听另一端口。本中间件把命中前缀的请求经 http 反代到
 * webServer origin（未就绪时直接放行走后续路由）。
 *
 * 口径：
 *   - 仅反代 loopback 的 cordis webServer（origin 由挂载层就绪回调写入）
 *   - 鉴权口径与宿主 connection 服务一致：无鉴权器一律放行（webServer 自身为请求权威）
 *   - 已被 express.json 消费请求体的 JSON POST 按重新序列化转发，避免管道空体
 *   - 宿主 API 命名空间（/api 等）永不被反代接管；路由段只在首段或页面挂载前缀之后匹配，
 *     禁止在整条路径任意位置搜索（历史事故：插件注册 /mcp 后吞掉 /api/mcp/*）
 */
import http from 'node:http';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { getCordisWebServerOrigin } from './cordisWebServerOrigin';
import {
  hasCordisWebServerScopedRoute,
  listCordisWebServerRoutePrefixes,
} from './services/cordisWebServerRoutes';

/** 标准反代前缀（dsh 生态插件客户端的固定请求段） */
const STANDARD_PROXIED_PREFIX = '/plugins';

/** 宿主保留命名空间：命中即放行，交给宿主后续路由处理，插件路由反代不得接管 */
const HOST_RESERVED_ROUTE_PREFIXES: readonly string[] = [
  '/api',
  '/public-api',
  '/manage-api',
  '/manage',
  '/osa',
  '/osa-bridge',
  '/plugin-api',
  '/page',
  '/auth',
  '/totp-login',
  '/socket.io',
  '/dlna-remote',
];

/**
 * 页面挂载前缀（按长度降序）：dev 页面的插件路由段紧跟挂载前缀之后
 * （/packages/ide/ide.html/dsh-xxx 与 /packages/ide/dsh-xxx 两种形态），生产页面在根
 */
const PAGE_MOUNT_PREFIXES: readonly string[] = ['/packages/ide/ide.html', '/packages/ide'];

/** 反代命中结果 */
type ProxiedRouteMatch = {
  /** 转发起始索引：0 表示原样转发，其余为截掉页面挂载前缀后的段起点 */
  index: number;
};

/** 上游故障统一状态码 */
const BAD_GATEWAY = 502;

/** 是否带路由前缀（匹配时统一补 `/`） */
function hasRoutePrefix(reqPath: string, prefix: string): boolean {
  return reqPath === prefix || reqPath.startsWith(`${prefix}/`);
}

/**
 * 判断请求路径是否落在宿主保留命名空间（含其子路径）
 *
 * @param reqPath 请求路径（不含查询串）
 * @returns 命中宿主命名空间返回 true
 */
function isHostReservedPath(reqPath: string): boolean {
  return HOST_RESERVED_ROUTE_PREFIXES.some((prefix) => hasRoutePrefix(reqPath, prefix));
}

/**
 * 截取指定索引处的首段（含前导 `/`）
 *
 * @param reqPath 请求路径（不含查询串）
 * @param index 段起始索引
 * @returns 首段文本；索引越界返回空串
 */
function firstSegmentAt(reqPath: string, index: number): string {
  if (index < 0 || index >= reqPath.length) {
    return '';
  }
  const end = reqPath.indexOf('/', index + 1);
  return end < 0 ? reqPath.slice(index) : reqPath.slice(index, end);
}

/**
 * 判断指定索引处是否为已登记插件路由段（标准段 /plugins 或 webServer 运行时前缀）
 *
 * @param segment 待判定段文本
 * @param knownPrefixes webServer 运行时前缀快照
 * @returns 命中返回 true
 */
function isKnownPluginSegment(segment: string, knownPrefixes: readonly string[]): boolean {
  return (
    segment.length > 0 &&
    (segment === STANDARD_PROXIED_PREFIX || knownPrefixes.includes(segment))
  );
}

/**
 * 匹配插件路由：只允许首段或页面挂载前缀后的第一段命中
 *
 * 匹配位置固定后结果与运行时前缀表的迭代顺序无关；宿主命名空间始终优先放行。
 *
 * @param reqPath 请求路径（不含查询串）
 * @returns 命中结果；未命中返回 null
 */
function matchProxiedRoute(reqPath: string): ProxiedRouteMatch | null {
  // info 宿主 API 优先；例外是插件 webServer 明确登记了该 /api 子路由（官方客户端把
  //      /api/<plugin>/* 写死，精确路由或至少两段前缀才可越过保留区）。
  if (isHostReservedPath(reqPath) && !hasCordisWebServerScopedRoute(reqPath)) {
    return null;
  }
  const knownPrefixes = listCordisWebServerRoutePrefixes();
  // info 生产页面在根：插件路由段即请求首段
  if (isKnownPluginSegment(firstSegmentAt(reqPath, 0), knownPrefixes)) {
    return { index: 0 };
  }
  // info dev 页面在子路径：只认挂载前缀后的第一段，避免误吃更深层的同名段
  for (const mount of PAGE_MOUNT_PREFIXES) {
    if (!reqPath.startsWith(`${mount}/`)) {
      continue;
    }
    if (isKnownPluginSegment(firstSegmentAt(reqPath, mount.length), knownPrefixes)) {
      return { index: mount.length };
    }
  }
  return null;
}

/**
 * 创建插件路由反代中间件
 *
 * @returns express 中间件
 */
export function createCordisPluginRouteProxy(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = getCordisWebServerOrigin();
    // info 命中判定与转发路径共用同一结果，避免两处规则漂移
    const match = matchProxiedRoute(req.path);
    if (!origin || !match) {
      next();
      return;
    }
    const originalUrl = req.originalUrl || req.url || '/';
    // info dev 页面 mount 前缀下的插件路由（/packages/ide/ide.html/dsh-xxx）：重写到路由段起透传
    const proxiedPath = match.index === 0 ? originalUrl : originalUrl.slice(match.index);
    let target: URL;
    try {
      target = new URL(origin);
    } catch {
      next();
      return;
    }
    // info express.json 已消费 JSON 请求体时按重新序列化转发（管道会拿到空体）
    const isJsonBody =
      typeof req.body === 'object' &&
      req.body !== null &&
      String(req.headers['content-type'] ?? '').includes('application/json');
    const bodyData = isJsonBody ? JSON.stringify(req.body) : null;
    // info 保留原请求 Host：插件 webServer 侧以 Host 判定同域（本地页面 origin），改写为上游端口会 403
    const headers: http.OutgoingHttpHeaders = {
      ...req.headers,
      host: typeof req.headers.host === 'string' && req.headers.host ? req.headers.host : target.host,
      ...(bodyData !== null ? { 'content-length': Buffer.byteLength(bodyData).toString() } : {}),
    };
    const proxyReq = http.request(
      {
        host: target.hostname,
        port: target.port || 80,
        path: proxiedPath,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? BAD_GATEWAY, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    // info 上游故障：未发送响应头时回 502，否则销毁连接避免悬挂
    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.status(BAD_GATEWAY).json({ ok: false, error: 'plugin-route-proxy-failed' });
      } else {
        res.destroy();
      }
    });
    // info 客户端提前断开时终止上游请求
    res.on('error', () => proxyReq.destroy());
    req.on('error', () => proxyReq.destroy());
    if (bodyData !== null) {
      proxyReq.end(bodyData);
      return;
    }
    req.pipe(proxyReq);
  };
}
