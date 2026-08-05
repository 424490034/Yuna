import { Request, Response, NextFunction } from 'express';
import ipaddr from 'ipaddr.js';
import { validateSession } from '../server/auth/sessionManager';

/** 判断是否为内网 IP */
const isInternalIP = (clientIP: string): boolean => {
  if (!ipaddr.isValid(clientIP)) return false;

  const parsedIP = ipaddr.parse(clientIP);
  const kind = parsedIP.kind();

  // 处理 IPv4-mapped IPv6 地址 (::ffff:x.x.x.x)
  if (kind === 'ipv6' && (parsedIP as ipaddr.IPv6).isIPv4MappedAddress()) {
    const v4 = (parsedIP as ipaddr.IPv6).toIPv4Address();
    const range = v4.range();
    return range === 'private' || range === 'loopback';
  }

  const range = parsedIP.range();
  return (
    range === 'private' ||
    range === 'loopback' ||
    range === 'uniqueLocal' ||
    range === 'linkLocal'
  );
};

/** 判断是否为 TOTP 鉴权相关路由（免鉴权放行） */
const isAuthRoute = (req: Request): boolean => {
  return (
    req.path.startsWith('/auth/totp/') ||
    req.path === '/totp-login'
  );
};

/**
 * TOTP 网关中间件
 * 1. 内网 IP 直接放行
 * 2. 有有效 totp_session Cookie 放行
 * 3. TOTP 鉴权相关路由放行
 * 4. 否则页面请求重定向到登录页，API 请求返回 401
 */
export const totpGateway = (req: Request, res: Response, next: NextFunction): void => {
  // 1. 内网 IP 直接放行
  const clientIP = (req.socket.remoteAddress || '').trim();
  if (isInternalIP(clientIP)) {
    return next();
  }

  // 2. Cookie 验证
  const token = req.cookies?.totp_session;
  if (token) {
    const result = validateSession(token);
    if (result.valid) {
      return next();
    }
  }

  // 3. TOTP 鉴权相关路由放行
  if (isAuthRoute(req)) {
    return next();
  }

  // 4. 未鉴权处理
  if (req.accepts('html')) {
    // 页面请求重定向到登录页，保留原始 URL 以便登录后跳回
    const redirectUrl = `/totp-login?redirect=${encodeURIComponent(req.originalUrl)}`;
    return res.redirect(redirectUrl);
  }

  // API 请求返回 401
  res.status(401).json({
    code: 'TOTP_REQUIRED',
    message: '需要 TOTP 验证',
  });
};
