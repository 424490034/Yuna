import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  DownloadPluginOptionValue,
  DownloadPluginOptions,
} from './types';

/** 允许插件修改的引擎选项 */
const ALLOWED_OPTION_KEYS: ReadonlySet<string> = new Set([
  'dir',
  'out',
  'header',
  'user-agent',
  'referer',
  'split',
  'max-connection-per-server',
  'min-split-size',
  'seed-time',
  'select-file',
]);

/** 允许的下载链接协议 */
const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set([
  'http:',
  'https:',
  'ftp:',
  'magnet:',
]);

/** 链接数量上限 */
const MAX_URIS = 64;

/** 单条链接字节上限 */
const MAX_URI_LENGTH = 16 * 1024;

/** 路径字节上限 */
const MAX_PATH_LENGTH = 32 * 1024;

/** 选项数量上限 */
const MAX_OPTIONS = 32;

/** 请求头数量上限 */
const MAX_HEADERS = 32;

/** 允许的效果字段 */
const ALLOWED_EFFECT_KEYS: ReadonlySet<string> = new Set([
  'uris',
  'outs',
  'saveDir',
  'options',
  'headers',
]);

/**
 * 判断是否为普通对象
 * @param value 待判断值
 * @returns 是否为普通对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 校验下载链接
 * @param value 链接
 * @returns 是否为合法链接
 */
const isValidUri = (value: string): boolean => {
  if (!value || value.length > MAX_URI_LENGTH || value.includes('\0')) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      ALLOWED_PROTOCOLS.has(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
};

/**
 * 校验路径文本
 * @param value 路径
 * @returns 是否为合法路径
 */
const isValidPath = (value: string): boolean =>
  Boolean(value.trim()) &&
  value.length <= MAX_PATH_LENGTH &&
  !value.includes('\0');

/**
 * 校验单个选项值
 * @param value 选项值
 * @returns 是否为合法值
 */
const isValidOptionValue = (value: unknown): value is DownloadPluginOptionValue => {
  if (typeof value === 'string') {
    return !value.includes('\0') && value.length <= MAX_PATH_LENGTH;
  }
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'string' &&
        !item.includes('\0') &&
        item.length <= MAX_PATH_LENGTH,
    )
  );
};

/**
 * 校验请求头名称
 * @param name 请求头名称
 * @returns 是否合法
 */
const isValidHeaderName = (name: string): boolean =>
  /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name);

/**
 * 归一化请求头为引擎 header 数组
 * @param current 当前 header 选项
 * @param headers 新增请求头
 * @returns 合并后的 header 数组
 */
const mergeHeaders = (
  current: DownloadPluginOptionValue | undefined,
  headers: Record<string, string>,
): string[] => {
  const existing = Array.isArray(current)
    ? current.map((item) => String(item))
    : typeof current === 'string'
      ? [current]
      : [];
  const names = new Set(
    existing.map((item) => item.split(':')[0]?.trim().toLowerCase() ?? ''),
  );
  Object.entries(headers).forEach(([name, value]) => {
    const lower = name.toLowerCase();
    if (names.has(lower)) {
      return;
    }
    names.add(lower);
    existing.push(`${name}: ${value}`);
  });
  return existing;
};

/**
 * 合并创建任务前效果
 * @param current 当前请求
 * @param effects 插件效果
 * @returns 合并后的请求
 */
export const mergeBeforeCreateEffects = (
  current: BeforeCreatePluginRequest,
  effects: BeforeCreatePluginEffects,
): BeforeCreatePluginRequest => {
  if (!isRecord(effects)) {
    throw new Error('插件返回值不是对象');
  }
  Object.keys(effects).forEach((key) => {
    if (!ALLOWED_EFFECT_KEYS.has(key)) {
      throw new Error(`插件返回了不允许的字段：${key}`);
    }
  });

  const next: BeforeCreatePluginRequest = {
    ...current,
    uris: [...current.uris],
    outs: current.outs ? [...current.outs] : undefined,
    options: { ...(current.options ?? {}) },
    headers: { ...(current.headers ?? {}) },
  };

  if (effects.uris !== undefined) {
    if (
      !Array.isArray(effects.uris) ||
      effects.uris.length === 0 ||
      effects.uris.length > MAX_URIS ||
      effects.uris.some((uri) => typeof uri !== 'string' || !isValidUri(uri))
    ) {
      throw new Error('插件返回的链接列表不合法');
    }
    next.uris = [...effects.uris];
  }

  if (effects.outs !== undefined) {
    if (
      !Array.isArray(effects.outs) ||
      effects.outs.length > MAX_URIS ||
      effects.outs.some((item) => typeof item !== 'string' || item.includes('\0'))
    ) {
      throw new Error('插件返回的输出文件名不合法');
    }
    next.outs = [...effects.outs];
  }

  if (effects.saveDir !== undefined) {
    if (typeof effects.saveDir !== 'string' || !isValidPath(effects.saveDir)) {
      throw new Error('插件返回的保存目录不合法');
    }
    next.saveDir = effects.saveDir;
  }

  if (effects.options !== undefined) {
    if (!isRecord(effects.options)) {
      throw new Error('插件返回的引擎选项不合法');
    }
    const patch: DownloadPluginOptions = {};
    const entries = Object.entries(effects.options);
    if (entries.length > MAX_OPTIONS) {
      throw new Error('插件返回的引擎选项过多');
    }
    entries.forEach(([key, value]) => {
      if (!ALLOWED_OPTION_KEYS.has(key)) {
        throw new Error(`插件不允许修改引擎选项：${key}`);
      }
      if (!isValidOptionValue(value)) {
        throw new Error(`插件返回的引擎选项取值不合法：${key}`);
      }
      patch[key] = value;
    });
    next.options = { ...next.options, ...patch };
  }

  if (effects.headers !== undefined) {
    if (!isRecord(effects.headers)) {
      throw new Error('插件返回的请求头不合法');
    }
    const entries = Object.entries(effects.headers);
    if (entries.length > MAX_HEADERS) {
      throw new Error('插件返回的请求头过多');
    }
    const headers: Record<string, string> = {};
    entries.forEach(([name, value]) => {
      if (
        !isValidHeaderName(name) ||
        typeof value !== 'string' ||
        /[\r\n\0]/.test(value)
      ) {
        throw new Error(`插件返回的请求头不合法：${name}`);
      }
      headers[name] = value;
    });
    next.headers = { ...next.headers, ...headers };
    next.options = {
      ...next.options,
      header: mergeHeaders(next.options?.header, headers),
    };
  }

  return next;
};
