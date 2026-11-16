import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { logInfo } from '../logger';

/** Web UI 内容安全策略 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

/** 权限策略，默认关闭浏览器高权限能力 */
const PERMISSIONS_POLICY = [
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'display-capture=()',
].join(', ');

/** HSTS 有效期，一年 */
const HSTS_VALUE = 'max-age=31536000; includeSubDomains';

/** 单个限流规则配置 */
export interface RateLimitRuleConfig {
  /** 统计窗口（毫秒） */
  windowMs: number;
  /** 窗口内最大请求数 */
  max: number;
  /** 失败锁定时间（毫秒） */
  lockMs: number;
  /** 触发锁定的失败次数 */
  maxFailures: number;
}

/** 安全配置 */
export interface SecurityConfig {
  /** 限流配置 */
  rateLimit: {
    /** 是否启用限流 */
    enabled: boolean;
    /** 登录入口 */
    login: RateLimitRuleConfig;
    /** 配对入口 */
    pairing: RateLimitRuleConfig;
    /** MDXP 命令入口 */
    mdxp: RateLimitRuleConfig;
  };
  /** CSRF 配置 */
  csrf: {
    /** 是否启用 Cookie 会话写操作校验 */
    enabled: boolean;
  };
  /** 公开绑定配置 */
  publicBinding: {
    /** 是否显式允许非 TLS 的公网明文访问 */
    allowInsecure: boolean;
  };
}

/** 默认安全配置 */
export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  rateLimit: {
    enabled: true,
    login: {
      windowMs: 60000,
      max: 10,
      lockMs: 300000,
      maxFailures: 5,
    },
    pairing: {
      windowMs: 60000,
      max: 30,
      lockMs: 300000,
      maxFailures: 10,
    },
    mdxp: {
      windowMs: 60000,
      max: 600,
      lockMs: 60000,
      maxFailures: 50,
    },
  },
  csrf: {
    enabled: true,
  },
  publicBinding: {
    allowInsecure: false,
  },
};

/** 敏感文本脱敏模式 */
const SENSITIVE_TEXT_PATTERNS: Array<{
  pattern: RegExp;
  replacement: string;
}> = [
  { pattern: /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1[REDACTED]' },
  {
    pattern:
      /((?:proxy-)?authorization["':\s]+)(?:[A-Za-z][A-Za-z0-9._~-]*\s+)?[^\s"',]+/gi,
    replacement: '$1[REDACTED]',
  },
  {
    pattern:
      /(^|[\s?&])((?:token|secret|password|access_token|id_token|code|state)=)[^&\s]+/gi,
    replacement: '$1$2[REDACTED]',
  },
  { pattern: /(x-yuna-token["':\s]+)[^\s"',]+/gi, replacement: '$1[REDACTED]' },
  { pattern: /(yuna_session=)[^;,\s]+/gi, replacement: '$1[REDACTED]' },
];

/**
 * 脱敏文本中的令牌与密钥
 * @param text 原始文本
 * @returns 脱敏文本
 */
export const redactSensitiveText = (text: string): string => {
  return SENSITIVE_TEXT_PATTERNS.reduce(
    (result, item) => result.replace(item.pattern, item.replacement),
    text,
  );
};

/**
 * 设置安全响应头
 * @param req 请求
 * @param res 响应
 * @param next 下一中间件
 */
export const securityHeaders = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', HSTS_VALUE);
  }
  if (req.originalUrl.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
};

/** 请求 ID 合法格式，限制字符集避免响应头注入 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * 解析请求 ID，非法或缺失时重新生成
 * @param candidate 客户端提供的请求 ID
 * @returns 合法请求 ID
 */
export const resolveRequestId = (candidate: string | undefined): string => {
  const value = candidate?.trim();
  if (value && REQUEST_ID_PATTERN.test(value)) {
    return value;
  }
  return randomUUID();
};

/**
 * 记录请求方法与脱敏路径，不记录查询参数与请求体
 * @param req 请求
 * @param res 响应
 * @param next 下一中间件
 */
export const requestLogger = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const requestId = resolveRequestId(req.get('x-request-id'));
  res.setHeader('X-Request-Id', requestId);
  const startedAt = Date.now();
  const route = redactSensitiveText(
    req.originalUrl.split('?')[0].split('#')[0],
  );
  res.on('finish', () => {
    logInfo('request', {
      requestId,
      method: req.method,
      path: route,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });
  next();
};

/** 公开绑定安全判定入参 */
export interface PublicBindingInput {
  /** 监听地址 */
  host: string;
  /** 是否启用内置 TLS */
  tlsEnabled: boolean;
  /** 可信反向代理配置 */
  trustProxy: boolean | string | string[];
  /** 是否 NAS 网关模式，TLS 由平台终止 */
  nasMode: boolean;
  /** 是否显式允许明文公开访问 */
  allowInsecure: boolean;
}

/**
 * 判断监听地址是否为本机回环
 * @param host 监听地址
 * @returns 是否为回环地址
 */
const isLoopbackAddress = (host: string): boolean => {
  const normalized = host.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized === 'localhost' || normalized === '::1') {
    return true;
  }
  return /^127\./.test(normalized);
};

/**
 * 判断是否已声明可信反向代理
 * @param trustProxy 代理配置
 * @returns 是否声明
 */
const isTrustProxyDeclared = (
  trustProxy: boolean | string | string[],
): boolean => {
  if (trustProxy === false) {
    return false;
  }
  if (Array.isArray(trustProxy)) {
    return trustProxy.length > 0;
  }
  return true;
};

/**
 * 校验公开绑定安全约束，不满足时拒绝启动
 * @param input 判定入参
 */
export const assertPublicBindingSafe = (input: PublicBindingInput): void => {
  if (input.nasMode) {
    return;
  }
  if (isLoopbackAddress(input.host)) {
    return;
  }
  if (input.tlsEnabled || isTrustProxyDeclared(input.trustProxy)) {
    return;
  }
  if (input.allowInsecure) {
    return;
  }
  throw new Error(
    `拒绝在非回环地址 ${input.host} 启动：未启用 TLS 且未声明可信反向代理。` +
      '请配置 YUNA_TLS_CERT_FILE/YUNA_TLS_KEY_FILE，或设置 YUNA_TRUST_PROXY 声明终止 TLS 的代理；' +
      '如确需明文公开访问，必须显式设置 YUNA_ALLOW_INSECURE_PUBLIC=1。',
  );
};
