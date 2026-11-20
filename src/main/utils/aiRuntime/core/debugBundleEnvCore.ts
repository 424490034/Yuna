/**
 * 调试包环境变量采集：白名单收录 + 敏感键名与凭据形态双重脱敏。
 *
 * 口径：
 * - 仅白名单内的非敏感变量允许携带原值；
 * - 命中敏感键名（key/secret/token/password/auth/credential 等）一律掩码；
 * - 白名单变量值若呈凭据形态（JWT/PEM/常见前缀/长随机串）同样掩码；
 * - 未列入白名单的变量直接丢弃，不进入调试包。
 */

/** 脱敏占位 */
export const DEBUG_ENV_REDACTED = '[REDACTED]';

/** 允许携带原值的环境变量白名单（跨平台常见且不含凭据语义） */
export const DEBUG_ENV_ALLOWLIST = [
  'NODE_ENV',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'TERM',
  'TERM_PROGRAM',
  'SHELL',
  'ComSpec',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'PROCESSOR_IDENTIFIER',
] as const;

/** 敏感键名匹配（大小写无关子串） */
const SENSITIVE_NAME_PATTERNS = [
  'key',
  'secret',
  'token',
  'pass',
  'auth',
  'credential',
  'cookie',
  'session',
  'private',
  'database',
  'dsn',
  'connection',
];

/** 常见凭据值前缀 */
const SECRET_VALUE_PREFIXES = [
  'sk-',
  'pk-',
  'ghp_',
  'gho_',
  'ghs_',
  'github_pat_',
  'xoxb-',
  'xoxp-',
  'AKIA',
  'ASIA',
  'AIza',
  'eyJ',
  '-----BEGIN',
];

/** 允许的键与值都显式传入的采集入参 */
export interface DebugEnvSanitizeOptions {
  /** 覆盖默认白名单 */
  allowlist?: readonly string[];
}

/** 判断键名是否敏感 */
export function isSensitiveEnvName(name: string): boolean {
  const lowered = name.toLowerCase();
  return SENSITIVE_NAME_PATTERNS.some((pattern) => lowered.includes(pattern));
}

/**
 * 判断值是否呈凭据形态。
 * @param value 环境变量值
 * @returns 是否疑似凭据
 */
export function looksLikeSecretValue(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (SECRET_VALUE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
    return true;
  }
  // 长随机串：无空白、无路径分隔，长度超 40 且含大小写/数字混合
  if (trimmed.length > 40 && !/\s/.test(trimmed) && !/[\\/]/.test(trimmed)) {
    return /[A-Z]/.test(trimmed) && /[a-z]/.test(trimmed) && /\d/.test(trimmed);
  }
  return false;
}

/**
 * 采集并脱敏环境变量。
 * @param env 原始环境变量
 * @param options 白名单覆盖
 * @returns 可写入调试包的环境变量
 */
export function sanitizeDebugEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options: DebugEnvSanitizeOptions = {},
): Record<string, string> {
  const allowlist = new Set(options.allowlist ?? DEBUG_ENV_ALLOWLIST);
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (typeof value !== 'string') {
      continue;
    }
    if (isSensitiveEnvName(name)) {
      result[name] = DEBUG_ENV_REDACTED;
      continue;
    }
    if (!allowlist.has(name)) {
      continue;
    }
    result[name] = looksLikeSecretValue(value) ? DEBUG_ENV_REDACTED : value;
  }
  return result;
}
