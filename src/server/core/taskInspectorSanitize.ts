/** 检查器数据上限 */
export const INSPECTOR_LIMITS = {
  /** Tracker 条数 */
  trackers: 100,
  /** 对等节点条数 */
  peers: 100,
  /** 服务器条数 */
  servers: 100,
  /** 地址条数 */
  uris: 100,
  /** 选项条数 */
  options: 200,
  /** 选项值字符数 */
  optionValue: 512,
  /** 服务器地址字符数 */
  serverUri: 1024,
  /** 位图字符数 */
  bitfield: 4096,
} as const;

/** 敏感选项键 */
const SENSITIVE_OPTION_KEYS = new Set([
  'header',
  'http-user',
  'http-passwd',
  'ftp-user',
  'ftp-passwd',
  'proxy-user',
  'proxy-passwd',
  'all-proxy-user',
  'all-proxy-passwd',
  'rpc-secret',
  'token',
  'certificate',
  'private-key',
  'load-cookies',
  'save-cookies',
  'netrc-path',
  'input-file',
  'index-out',
  'server-stat-of',
  'log',
  'save-session',
]);

/** 文件路径类选项关键字，dir 除外 */
const PATH_OPTION_HINTS = ['path', 'cookie', 'netrc'];

/**
 * 安全转换为非负数字
 * @param value 原始值
 * @returns 非负数字
 */
export const toNumber = (value: string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/**
 * 截断超长文本
 * @param value 原始文本
 * @param limit 最大长度
 * @returns 截断后的文本
 */
export const truncate = (value: string, limit: number): string => {
  return value.length > limit ? value.slice(0, limit) : value;
};

/**
 * 去除 URI 中的账号密码并限制长度
 * @param value 原始地址
 * @returns 安全地址
 */
export const sanitizeUri = (value: string): string => {
  const raw = typeof value === 'string' ? value : '';
  if (!raw) {
    return '';
  }
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) {
      parsed.username = '';
      parsed.password = '';
    }
    return truncate(parsed.toString(), 2048);
  } catch {
    return truncate(raw, 2048);
  }
};

/**
 * 判断选项键是否应隐藏
 * @param key 选项键
 * @returns 是否隐藏
 */
const shouldHideOption = (key: string): boolean => {
  const lower = key.toLowerCase();
  if (SENSITIVE_OPTION_KEYS.has(lower)) {
    return true;
  }
  if (
    lower.includes('passwd') ||
    lower.includes('password') ||
    lower.includes('secret') ||
    lower.startsWith('on-')
  ) {
    return true;
  }
  if (lower === 'dir') {
    return false;
  }
  return PATH_OPTION_HINTS.some((hint) => lower.includes(hint));
};

/**
 * 过滤并限制任务选项
 * @param raw 原始选项
 * @returns 安全选项
 */
export const sanitizeInspectorOptions = (
  raw: Record<string, string> | undefined,
): Record<string, string> => {
  const result: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') {
    return result;
  }
  const keys = Object.keys(raw)
    .filter((key) => key.length > 0 && key.length <= 64)
    .sort((left, right) => left.localeCompare(right))
    .slice(0, INSPECTOR_LIMITS.options);
  for (const key of keys) {
    if (shouldHideOption(key)) {
      continue;
    }
    const value = raw[key];
    if (typeof value !== 'string') {
      continue;
    }
    result[key] = truncate(value, INSPECTOR_LIMITS.optionValue);
  }
  return result;
};
