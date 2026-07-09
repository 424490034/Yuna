// info 错误信息脱敏(避免泄露内部 IP/堆栈到 lastError 字段)

// info 错误关键字到枚举码的映射
const ERROR_PATTERNS: ReadonlyArray<{ pattern: RegExp; code: string }> = [
  // info 超时类
  { pattern: /timeout|etimedout|esockettimedout/i, code: 'EDGE_FAVICON_FETCH_TIMEOUT' },
  // info 连接被拒
  { pattern: /econnrefused/i, code: 'EDGE_FAVICON_CONNECTION_REFUSED' },
  // info 主机不可达
  { pattern: /ehostunreach|enetunreach/i, code: 'EDGE_FAVICON_HOST_UNREACHABLE' },
  // info DNS 解析失败
  { pattern: /enotfound|getaddrinfo|dns/i, code: 'EDGE_FAVICON_DNS_FAILED' },
  // info 连接重置
  { pattern: /econnreset|esocket/i, code: 'EDGE_FAVICON_CONNECTION_RESET' },
  // info SSL/TLS 错误
  { pattern: /certificate|ssl|tls|unable.to.verify/i, code: 'EDGE_FAVICON_TLS_ERROR' },
  // info HTTP 状态错误
  { pattern: /status code (\d+)/i, code: 'EDGE_FAVICON_HTTP_ERROR' },
  // info 内容过大
  { pattern: /maxContentLength|maxContentLength/i, code: 'EDGE_FAVICON_OVERSIZE' },
  // info 内容类型不允许
  { pattern: /content.type|mime/i, code: 'EDGE_FAVICON_INVALID_CONTENT_TYPE' },
];

// info 已知安全错误码前缀(已经是脱敏过的,直接保留)
const SAFE_ERROR_PREFIX = 'EDGE_FAVICON_';

// info 将任意错误信息脱敏为枚举码
export const sanitizeErrorForStorage = (rawError: string): string => {
  // info 已经是脱敏后的错误码,直接返回
  if (rawError.startsWith(SAFE_ERROR_PREFIX)) {
    return rawError;
  }

  // info 按模式匹配
  for (const { pattern, code } of ERROR_PATTERNS) {
    if (pattern.test(rawError)) {
      return code;
    }
  }

  // info 兜底通用错误码
  return 'EDGE_FAVICON_FETCH_FAILED';
};
