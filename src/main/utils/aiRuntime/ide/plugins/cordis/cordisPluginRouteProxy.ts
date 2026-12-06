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
 */
import http from 'node:http';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { getCordisWebServerOrigin } from './cordisWebServerOrigin';
import { listCordisWebServerRoutePrefixes } from './services/cordisWebServerRoutes';

/** 标准反代前缀（dsh 生态插件客户端的固定请求段） */
const STANDARD_PROXIED_PREFIX = '/plugins';

/** 上游故障统一状态码 */
const BAD_GATEWAY = 502;

/** 是否带路由前缀（匹配时统一补 `/`） */
function hasRoutePrefix(reqPath: string, prefix: string): boolean {
  return reqPath === prefix || reqPath.startsWith(`${prefix}/`);
}

/**
 * 判断请求是否命中插件路由（动态数据源）
 *
 * 官方客户端把路由算死在「页面 origin + 路由段」：生产页面在 origin 根（如 /dsh-pet-7340），
 * dev 页面在子路径（如 /packages/ide/dsh-pet-7340）。因此除首段匹配外，还要在路径中定位
 * 已注册路由段（任意位置），命中即反代并在转发时把前缀重写掉。
 *
 * @param reqPath 请求路径（不含查询串）
 * @returns 是否需要反代
 */
function isProxiedRoute(reqPath: string): boolean {
  // info 标准段 /plugins 恒定命中；其余前缀来自 webServer 运行时注册的路由表
  //      （如 dsh-pet 客户端把路由算死在 /dsh-pet-7340，由其注册路由自动覆盖）
  if (hasRoutePrefix(reqPath, STANDARD_PROXIED_PREFIX)) {
    return true;
  }
  return listCordisWebServerRoutePrefixes().some(
    (prefix) => hasRoutePrefix(reqPath, prefix) || locateRouteSegment(reqPath, prefix) >= 0,
  );
}

/**
 * 在请求路径中定位路由段（任意位置；仅按 `/` 边界匹配）
 *
 * @param reqPath 请求路径（不含查询串）
 * @param prefix 路由段（如 /dsh-pet-7340）
 * @returns 段起始索引；未命中为 -1
 */
function locateRouteSegment(reqPath: string, prefix: string): number {
  if (!reqPath.startsWith('/')) {
    return -1;
  }
  // info prefix 自带前导 '/'：匹配到的 '/' 即段边界（不会误吃 'xdsh-pet-7340' 这类段内子串，
  //      因为 indexOf('/dsh-…') 要求紧邻 '/'）；尾部再按 '/' 或路径结束判边界
  let from = 0;
  while (from <= reqPath.length) {
    const index = reqPath.indexOf(prefix, from);
    if (index < 0) {
      return -1;
    }
    const after = index + prefix.length;
    const endsAtBoundary = after === reqPath.length || reqPath[after] === '/';
    if (endsAtBoundary) {
      return index;
    }
    from = index + 1;
  }
  return -1;
}

/**
 * 解析转发目标路径：把页面 mount 前缀截掉，从路由段起透传
 *
 * @param originalUrl 原始请求 URL（含查询串）
 * @param reqPath 请求路径（不含查询串）
 * @returns 转发路径；无法定位段时返回 null
 */
function resolveProxiedPath(originalUrl: string, reqPath: string): string | null {
  for (const prefix of listCordisWebServerRoutePrefixes()) {
    const index = locateRouteSegment(reqPath, prefix);
    if (index > 0) {
      return originalUrl.slice(index);
    }
    if (index === 0) {
      return originalUrl;
    }
  }
  // info 标准段 /plugins：首段命中无需重写
  if (hasRoutePrefix(reqPath, STANDARD_PROXIED_PREFIX)) {
    return originalUrl;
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
    if (!origin || !isProxiedRoute(req.path)) {
      next();
      return;
    }
    // info dev 页面 mount 前缀下的插件路由（/packages/ide/dsh-pet-7340/...）：重写到路由段起透传
    const proxiedPath = resolveProxiedPath(req.originalUrl || req.url || '/', req.path);
    if (proxiedPath === null) {
      next();
      return;
    }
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
    const headers: http.OutgoingHttpHeaders = {
      ...req.headers,
      host: target.host,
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
