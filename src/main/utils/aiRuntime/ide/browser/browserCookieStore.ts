// info 内嵌浏览器 Cookie / StorageState 映射：Playwright 兼容的序列化与反序列化
// info 纯函数模块，不引入 Electron 运行时，便于在测试中验证往返一致性

/** Playwright 兼容的 Cookie 形状 */
export interface BrowserCookie {
  /** Cookie 名称 */
  name: string;
  /** Cookie 值 */
  value: string;
  /** 域名 */
  domain: string;
  /** 路径 */
  path: string;
  /** 过期时间（秒；会话 Cookie 为 -1） */
  expires: number;
  /** 是否仅 HTTP */
  httpOnly: boolean;
  /** 是否安全 Cookie */
  secure: boolean;
  /** SameSite 策略 */
  sameSite?: 'Strict' | 'Lax' | 'None';
}

/** Electron Cookie 结构子集 */
export interface CookieLike {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  expirationDate?: number;
  session?: boolean;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
}

/** StorageState 单个 origin 的 localStorage 条目 */
export interface BrowserStorageOrigin {
  /** 页面 origin */
  origin: string;
  /** localStorage 键值集合 */
  localStorage: Array<{ name: string; value: string }>;
}

/** Playwright 兼容的 StorageState */
export interface BrowserStorageState {
  /** Cookie 列表 */
  cookies: BrowserCookie[];
  /** origin 与 localStorage 列表 */
  origins: BrowserStorageOrigin[];
}

/** 设置 Cookie 所需的字段（由 Electron CookiesSetDetails 使用） */
export interface BrowserCookieSetDetails {
  /** 关联 URL */
  url: string;
  /** Cookie 名称 */
  name: string;
  /** Cookie 值 */
  value: string;
  /** 域名 */
  domain?: string;
  /** 路径 */
  path?: string;
  /** 是否安全 Cookie */
  secure?: boolean;
  /** 是否仅 HTTP */
  httpOnly?: boolean;
  /** 过期时间（秒） */
  expirationDate?: number;
  /** SameSite 策略 */
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
}

/** Electron SameSite 转 Playwright 表达 */
function toPlaywrightSameSite(
  raw: string | undefined,
): 'Strict' | 'Lax' | 'None' | undefined {
  if (raw === 'strict') {
    return 'Strict';
  }
  if (raw === 'lax') {
    return 'Lax';
  }
  if (raw === 'no_restriction') {
    return 'None';
  }
  return undefined;
}

/** Playwright SameSite 转 Electron 表达 */
function toElectronSameSite(
  raw: string | undefined,
): 'unspecified' | 'no_restriction' | 'lax' | 'strict' | undefined {
  if (raw === 'Strict') {
    return 'strict';
  }
  if (raw === 'Lax') {
    return 'lax';
  }
  if (raw === 'None') {
    return 'no_restriction';
  }
  return undefined;
}

/** 单条 Electron Cookie 转 Playwright 形状 */
export function mapBrowserCookie(cookie: CookieLike): BrowserCookie {
  const sameSite = toPlaywrightSameSite(cookie.sameSite);
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain ?? '',
    path: cookie.path ?? '/',
    expires:
      typeof cookie.expirationDate === 'number' ? cookie.expirationDate : -1,
    httpOnly: cookie.httpOnly === true,
    secure: cookie.secure === true,
    ...(sameSite ? { sameSite } : {}),
  };
}

/** 批量转换 Cookie 列表 */
export function mapBrowserCookies(cookies: CookieLike[]): BrowserCookie[] {
  return cookies.map(mapBrowserCookie);
}

/** 从 Cookie 记录构造 Electron 设置参数 */
export function buildCookieSetDetails(
  cookie: CookieLike & { url?: string },
  fallbackUrl: string,
): BrowserCookieSetDetails {
  const domain = cookie.domain ?? '';
  const path = cookie.path ?? '/';
  const url =
    cookie.url ??
    (domain
      ? `http${cookie.secure ? 's' : ''}://${domain.replace(/^\./, '')}${path}`
      : fallbackUrl);
  const sameSite = toElectronSameSite(cookie.sameSite);
  return {
    url,
    name: cookie.name,
    value: cookie.value,
    ...(domain ? { domain } : {}),
    ...(path ? { path } : {}),
    ...(cookie.secure !== undefined ? { secure: cookie.secure } : {}),
    ...(cookie.httpOnly !== undefined ? { httpOnly: cookie.httpOnly } : {}),
    ...(typeof cookie.expirationDate === 'number'
      ? { expirationDate: cookie.expirationDate }
      : {}),
    ...(sameSite ? { sameSite } : {}),
  };
}

/** 构造 StorageState 对象 */
export function buildBrowserStorageState(
  cookies: BrowserCookie[],
  origins: BrowserStorageOrigin[],
): BrowserStorageState {
  return { cookies, origins };
}

/** 序列化 StorageState（缩进 JSON，便于人工审阅） */
export function serializeBrowserStorageState(
  state: BrowserStorageState,
): string {
  return JSON.stringify(state, null, 2);
}

/** 校验并反序列化 StorageState */
export function parseBrowserStorageState(raw: string): BrowserStorageState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('storage-state-invalid: file is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('storage-state-invalid: root must be an object');
  }
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.cookies) || !Array.isArray(obj.origins)) {
    throw new Error('storage-state-invalid: cookies and origins are required arrays');
  }
  return {
    cookies: obj.cookies.map((item) => normalizePersistedCookie(item)),
    origins: obj.origins.map((item) => normalizePersistedOrigin(item)),
  };
}

/** 反序列化时归一化单条 Cookie */
function normalizePersistedCookie(raw: unknown): BrowserCookie {
  if (!raw || typeof raw !== 'object') {
    throw new Error('storage-state-invalid: cookie entry must be an object');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || typeof obj.value !== 'string') {
    throw new Error('storage-state-invalid: cookie name/value must be strings');
  }
  const sameSite =
    obj.sameSite === 'Strict' || obj.sameSite === 'Lax' || obj.sameSite === 'None'
      ? obj.sameSite
      : undefined;
  return {
    name: obj.name,
    value: obj.value,
    domain: typeof obj.domain === 'string' ? obj.domain : '',
    path: typeof obj.path === 'string' ? obj.path : '/',
    expires: typeof obj.expires === 'number' ? obj.expires : -1,
    httpOnly: obj.httpOnly === true,
    secure: obj.secure === true,
    ...(sameSite ? { sameSite } : {}),
  };
}

/** 反序列化时归一化单个 origin 条目 */
function normalizePersistedOrigin(raw: unknown): BrowserStorageOrigin {
  if (!raw || typeof raw !== 'object') {
    throw new Error('storage-state-invalid: origin entry must be an object');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.origin !== 'string' || !Array.isArray(obj.localStorage)) {
    throw new Error('storage-state-invalid: origin/localStorage required');
  }
  return {
    origin: obj.origin,
    localStorage: obj.localStorage.map((item) => {
      if (!item || typeof item !== 'object') {
        throw new Error('storage-state-invalid: localStorage entry invalid');
      }
      const entry = item as Record<string, unknown>;
      if (typeof entry.name !== 'string') {
        throw new Error('storage-state-invalid: localStorage name required');
      }
      return {
        name: entry.name,
        value: typeof entry.value === 'string' ? entry.value : '',
      };
    }),
  };
}
