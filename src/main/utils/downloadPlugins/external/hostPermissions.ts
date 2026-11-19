/** 全站匹配模式 */
export const ALL_URLS_PATTERN = '<all_urls>';

/** 网络作用域风险等级 */
export type HostPermissionRisk = 'low' | 'medium' | 'high';

/** 单条网络作用域最大长度 */
const MAX_PATTERN_LENGTH = 256;

/** 单条路径最大长度 */
const MAX_PATH_LENGTH = 1024;

/** 网络作用域数量上限 */
export const MAX_HOST_PERMISSIONS = 32;

/** 解析后的网络作用域 */
interface ParsedHostPermission {
  /** 原始模式 */
  raw: string;
  /** 协议 */
  scheme: 'http' | 'https' | '*';
  /** 主机 */
  host: string;
  /** 路径正则 */
  pathRegex: RegExp;
  /** 是否全站匹配 */
  allUrls: boolean;
}

/** 合法主机名格式 */
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

/** 转义正则特殊字符 */
const escapeRegExp = (value: string): string =>
  value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** 将路径转换为匹配正则 */
const compilePath = (pathValue: string): RegExp => {
  const source = pathValue
    .split('*')
    .map((part) => escapeRegExp(part))
    .join('.*');
  return new RegExp(`^${source}$`);
};

/** 校验主机名 */
const assertHostname = (host: string, raw: string): void => {
  if (
    !HOSTNAME_PATTERN.test(host) ||
    host.includes('..') ||
    host.startsWith('.') ||
    host.endsWith('.')
  ) {
    throw new Error(`网络作用域主机不合法：${raw}`);
  }
};

/**
 * 解析单条网络作用域
 * 支持 scheme://host/path，scheme 为 http/https/*，host 支持 * 与 *.domain，
 * 路径必须以 / 开头并允许 * 通配符。
 * @param value 原始模式
 * @returns 解析结果
 */
export const parseHostPermission = (
  value: unknown,
): ParsedHostPermission => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('网络作用域必须为非空字符串');
  }
  const raw = value.trim();
  if (raw.length > MAX_PATTERN_LENGTH) {
    throw new Error(`网络作用域超过长度限制：${raw}`);
  }
  if (raw === ALL_URLS_PATTERN) {
    return {
      raw,
      scheme: '*',
      host: '*',
      pathRegex: /^\/.*$/,
      allUrls: true,
    };
  }
  if (raw.includes('?') || raw.includes('#')) {
    throw new Error(`网络作用域不能包含查询串或片段：${raw}`);
  }
  const separator = raw.indexOf('://');
  if (separator <= 0) {
    throw new Error(`网络作用域格式不合法：${raw}`);
  }
  const scheme = raw.slice(0, separator).toLowerCase();
  if (scheme !== 'http' && scheme !== 'https' && scheme !== '*') {
    throw new Error(`网络作用域协议不受支持：${raw}`);
  }
  const rest = raw.slice(separator + 3);
  const slash = rest.indexOf('/');
  if (slash <= 0) {
    throw new Error(`网络作用域必须包含主机与路径：${raw}`);
  }
  const host = rest.slice(0, slash).toLowerCase();
  const path = rest.slice(slash);
  if (path.length > MAX_PATH_LENGTH) {
    throw new Error(`网络作用域路径超过长度限制：${raw}`);
  }
  if (!path.startsWith('/')) {
    throw new Error(`网络作用域路径必须以 / 开头：${raw}`);
  }
  if (host === '*') {
    // 允许任意主机
  } else if (host.startsWith('*.')) {
    const suffix = host.slice(2);
    assertHostname(suffix, raw);
    if (!suffix.includes('.')) {
      throw new Error(`网络作用域通配主机过宽：${raw}`);
    }
  } else {
    assertHostname(host, raw);
  }
  return {
    raw,
    scheme: scheme as ParsedHostPermission['scheme'],
    host,
    pathRegex: compilePath(path),
    allUrls: false,
  };
};

/**
 * 解析网络作用域列表
 * @param value 原始值
 * @returns 合法模式列表
 */
export const parseHostPermissions = (value: unknown): string[] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('清单字段 hostPermissions 必须为数组');
  }
  if (value.length > MAX_HOST_PERMISSIONS) {
    throw new Error(`网络作用域数量超过限制：${MAX_HOST_PERMISSIONS}`);
  }
  const seen = new Set<string>();
  return value.map((item) => {
    const parsed = parseHostPermission(item);
    if (seen.has(parsed.raw)) {
      throw new Error(`网络作用域重复：${parsed.raw}`);
    }
    seen.add(parsed.raw);
    return parsed.raw;
  });
};

/** 判断主机是否匹配 */
const hostMatches = (patternHost: string, hostname: string): boolean => {
  if (patternHost === '*') {
    return true;
  }
  if (patternHost.startsWith('*.')) {
    const suffix = patternHost.slice(2);
    return hostname === suffix || hostname.endsWith(`.${suffix}`);
  }
  return hostname === patternHost;
};

/**
 * 判断网络作用域是否允许访问地址
 * @param parsed 已解析模式
 * @param url 目标地址
 * @returns 是否允许
 */
const allows = (parsed: ParsedHostPermission, url: URL): boolean => {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false;
  }
  if (parsed.allUrls) {
    return true;
  }
  if (parsed.scheme !== '*' && `${parsed.scheme}:` !== url.protocol) {
    return false;
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostMatches(parsed.host, hostname)) {
    return false;
  }
  return parsed.pathRegex.test(url.pathname);
};

/**
 * 断言地址位于插件声明的网络作用域内
 * @param patterns 清单声明的模式
 * @param url 目标地址
 */
export const assertUrlAllowedByHostPermissions = (
  patterns: ReadonlyArray<string>,
  url: URL,
): void => {
  if (patterns.length === 0) {
    throw new Error(`插件未声明网络作用域，禁止访问：${url.origin}`);
  }
  let matched = false;
  for (const pattern of patterns) {
    let parsed: ParsedHostPermission;
    try {
      parsed = parseHostPermission(pattern);
    } catch (error) {
      throw new Error(
        `插件网络作用域配置非法：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    if (allows(parsed, url)) {
      matched = true;
    }
  }
  if (!matched) {
    throw new Error(`插件网络作用域不允许访问：${url.href}`);
  }
};

/**
 * 评估网络作用域风险等级
 * @param patterns 清单声明的模式
 * @returns 风险等级
 */
export const hostPermissionRisk = (
  patterns: ReadonlyArray<string>,
): HostPermissionRisk => {
  let risk: HostPermissionRisk = 'low';
  patterns.forEach((pattern) => {
    const parsed = parseHostPermission(pattern);
    if (
      parsed.allUrls ||
      parsed.host === '*' ||
      parsed.scheme === '*'
    ) {
      risk = 'high';
      return;
    }
    if (parsed.host.startsWith('*.') && risk === 'low') {
      risk = 'medium';
    }
  });
  return risk;
};
