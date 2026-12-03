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
 * @param reqPath 请求路径（不含查询串）
 * @returns 是否需要反代
 */
function isProxiedRoute(reqPath: string): boolean {
  // info 标准段 /plugins 恒定命中；其余前缀来自 webServer 运行时注册的路由表
  //      （如 dsh-pet 客户端把路由算死在 /dsh-pet-7340，由其注册路由自动覆盖）
  if (hasRoutePrefix(reqPath, STANDARD_PROXIED_PREFIX)) {
    return true;
  }
  return listCordisWebServerRoutePrefixes().some((prefix) => hasRoutePrefix(reqPath, prefix));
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
        path: req.originalUrl || req.url,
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
