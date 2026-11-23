import {
  DEFAULT_GEOIP_SETTINGS,
  DEFAULT_NAT_SETTINGS,
  normalizeGeoIpSettings,
  normalizeNatSettings,
  type GeoIpSettings,
  type NatSettings,
} from '../../main/utils/aria2/settings';
import {
  DEFAULT_SPEED_LIMIT_SETTINGS,
  applySpeedLimitPatch,
  type SpeedLimitSettings,
  type SpeedLimitSettingsPatch,
} from '../../main/utils/aria2/speedLimit';
import {
  createDefaultNotificationSettings,
  mergeNotificationSettings,
  type NotificationSettings,
} from './notificationSettings';
import {
  DEFAULT_TUNING_SETTINGS,
  normalizeTuningSettings,
  type TuningSettings,
} from './tuning';
import { validateBypassRules } from '../../main/utils/aria2/proxy/validation';
import {
  redactProxyUrl,
  splitProxyCredentials,
} from '../../main/utils/aria2/proxy/serializers';
import { HttpError } from './errors';

export {
  MAX_NOTIFICATION_DURATION_SEC,
  MIN_NOTIFICATION_DURATION_SEC,
  createDefaultNotificationSettings,
  mergeNotificationSettings,
  normalizeNotificationSettings,
  normalizeNotificationSettingsPatch,
  type NotificationSettings,
} from './notificationSettings';

/** 服务可持久化设置 */
export interface ServerSettings {
  /** 全局代理地址，空字符串表示不使用代理 */
  proxyUrl: string;
  /** 代理用户名；与代理地址分离存储 */
  proxyUsername: string;
  /** 代理密码；仅服务端使用，API 不回传 */
  proxyPassword: string;
  /** 不走代理的主机或 IP/CIDR 列表，逗号分隔 */
  noProxy: string;
  /** BT Tracker 列表 */
  trackers: string[];
  /** Tracker 黑名单，命中的条目不参与下发 */
  blacklist: string[];
  /** Tracker 订阅源地址，未配置时不保存 */
  sourceUrl?: string;
  /** 是否启用 Tracker 健康探测 */
  probeEnabled: boolean;
  /** 自动同步间隔小时，0 表示关闭 */
  autoSyncHours: number;
  /** 最低成功率阈值，0 到 1 */
  minSuccessRate: number;
  /** NAT 端口映射设置 */
  nat: NatSettings;
  /** GeoIP 设置 */
  geoip: GeoIpSettings;
  /** 限速设置 */
  speedLimit: SpeedLimitSettings;
  /** 全局下载调优参数 */
  tuning: TuningSettings;
  /** 通知偏好设置 */
  notifications: NotificationSettings;
}

/** 设置读写契约 */
export interface SettingsPersistence {
  /** 读取设置 */
  read(): Promise<ServerSettings>;
  /** 写入设置 */
  write(settings: ServerSettings): Promise<void>;
}

/** 允许持久化的代理协议 */
const PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

/** aria2 可直接应用的代理协议 */
const ARIA2_PROXY_PROTOCOLS = new Set(['http:', 'https:']);

/** 允许的 Tracker 协议 */
const TRACKER_PROTOCOLS = new Set(['udp:', 'http:', 'https:']);

/** Tracker 数量上限 */
export const MAX_TRACKERS = 1000;

/** 自动同步间隔上限（小时） */
export const MAX_AUTO_SYNC_HOURS = 24 * 30;

/** 默认启用健康探测 */
export const DEFAULT_PROBE_ENABLED = true;

/** 默认关闭自动同步 */
export const DEFAULT_AUTO_SYNC_HOURS = 0;

/** 默认最低成功率 */
export const DEFAULT_MIN_SUCCESS_RATE = 0.5;

/** Tracker 订阅源协议 */
const TRACKER_SOURCE_PROTOCOLS = new Set(['http:', 'https:']);

/** 更新设置时的可选下发参数 */
export interface UpdateSettingsOptions {
  /** 覆盖下发给引擎的有效 Tracker 列表，不影响持久化内容 */
  effectiveTrackers?: string[];
}

/**
 * 创建默认设置
 * @returns 独立默认设置
 */
export const createDefaultSettings = (): ServerSettings => {
  return {
    proxyUrl: '',
    proxyUsername: '',
    proxyPassword: '',
    noProxy: '',
    trackers: [],
    blacklist: [],
    probeEnabled: DEFAULT_PROBE_ENABLED,
    autoSyncHours: DEFAULT_AUTO_SYNC_HOURS,
    minSuccessRate: DEFAULT_MIN_SUCCESS_RATE,
    nat: {
      ...DEFAULT_NAT_SETTINGS,
      stunServers: [...DEFAULT_NAT_SETTINGS.stunServers],
      portCheckerEndpoints: [...DEFAULT_NAT_SETTINGS.portCheckerEndpoints],
    },
    geoip: { ...DEFAULT_GEOIP_SETTINGS },
    speedLimit: structuredClone(DEFAULT_SPEED_LIMIT_SETTINGS),
    tuning: { ...DEFAULT_TUNING_SETTINGS },
    notifications: createDefaultNotificationSettings(),
  };
};

/**
 * 复制设置，避免调用方修改内部状态
 * @param settings 原始设置
 * @returns 设置副本
 */
export const copySettings = (settings: ServerSettings): ServerSettings => {
  return structuredClone(settings);
};

/**
 * 判断字符串是否包含控制字符或换行
 * @param value 待检查字符串
 * @returns 是否包含控制字符
 */
const hasControlChars = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) {
      return true;
    }
  }
  return false;
};

/**
 * 校验并归一化代理地址
 * @param value 原始代理地址
 * @returns 合法代理地址，空字符串表示不使用代理
 */
export const normalizeProxyUrl = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_PROXY', '代理地址必须为字符串');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  if (hasControlChars(value)) {
    throw new HttpError(400, 'INVALID_PROXY', '代理地址包含非法控制字符');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpError(
      400,
      'INVALID_PROXY',
      `代理地址格式错误：${redactProxyUrl(trimmed)}`,
    );
  }
  if (!PROXY_PROTOCOLS.has(parsed.protocol)) {
    throw new HttpError(
      400,
      'INVALID_PROXY',
      `代理协议仅支持 http/https/socks5/socks5h：${parsed.protocol}`,
    );
  }
  if (!parsed.hostname) {
    throw new HttpError(400, 'INVALID_PROXY', '代理地址缺少主机名');
  }
  if (parsed.port === '0') {
    throw new HttpError(400, 'INVALID_PROXY', '代理端口必须在 1-65535 之间');
  }
  return trimmed;
};

/** 代理凭据最大长度 */
const MAX_PROXY_CREDENTIAL_LENGTH = 512;

/**
 * 校验并规范化代理凭据字段
 * @param value 原始值
 * @param field 字段名
 * @returns 规范化后的凭据
 */
export const normalizeProxyCredential = (
  value: unknown,
  field: 'proxyUsername' | 'proxyPassword',
): string => {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_PROXY', `${field} 必须为字符串`);
  }
  if (value.length > MAX_PROXY_CREDENTIAL_LENGTH) {
    throw new HttpError(400, 'INVALID_PROXY', `${field} 长度超出限制`);
  }
  if (hasControlChars(value)) {
    throw new HttpError(400, 'INVALID_PROXY', `${field} 不能包含控制字符`);
  }
  return field === 'proxyUsername' ? value.trim() : value;
};

/**
 * 判断代理协议是否可被 aria2 直接应用
 * @param value 代理地址
 * @returns 是否支持
 */
export const isAria2ProxySupported = (value: string): boolean => {
  const normalized = normalizeProxyUrl(value);
  if (!normalized) {
    return true;
  }
  return ARIA2_PROXY_PROTOCOLS.has(new URL(normalized).protocol);
};

/**
 * 校验 aria2 可直接应用的代理协议
 * @param value 代理地址
 */
export const assertAria2ProxyUrl = (value: string): void => {
  if (isAria2ProxySupported(value)) {
    return;
  }
  throw new HttpError(
    400,
    'PROXY_UNSUPPORTED',
    'aria2 1.36 不支持 SOCKS5/SOCKS5H 代理，请改用 HTTP/HTTPS 代理；桌面端可使用本地 SOCKS5 桥接',
  );
};

/**
 * 校验并归一化 no-proxy 列表
 * @param value 原始列表
 * @returns 逗号分隔的合法列表
 */
export const normalizeNoProxy = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_PROXY', 'noProxy 必须为字符串');
  }
  const entries = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const validation = validateBypassRules(entries);
  if (!validation.ok) {
    throw new HttpError(400, 'INVALID_PROXY', validation.reason);
  }
  return entries.join(',');
};

/**
 * 校验并归一化 Tracker 列表
 * @param value 原始 Tracker 列表
 * @param options 错误码与字段名
 * @returns 去重后的合法 Tracker
 */
const normalizeTrackerList = (
  value: unknown,
  options: { code: string; label: string },
): string[] => {
  if (!Array.isArray(value)) {
    throw new HttpError(400, options.code, `${options.label} 必须为数组`);
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new HttpError(400, options.code, `${options.label} 元素必须为字符串`);
    }
    if (hasControlChars(item)) {
      throw new HttpError(
        400,
        options.code,
        `${options.label} 包含非法控制字符`,
      );
    }
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new HttpError(
        400,
        options.code,
        `${options.label} 格式错误：${trimmed}`,
      );
    }
    if (!TRACKER_PROTOCOLS.has(parsed.protocol)) {
      throw new HttpError(
        400,
        options.code,
        `${options.label} 协议仅支持 udp/http/https：${parsed.protocol}`,
      );
    }
    if (!parsed.hostname) {
      throw new HttpError(400, options.code, `${options.label} 缺少主机名`);
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }

  if (result.length > MAX_TRACKERS) {
    throw new HttpError(
      400,
      options.code,
      `${options.label} 数量不能超过 ${MAX_TRACKERS}`,
    );
  }
  return result;
};

/**
 * 校验并归一化 Tracker 列表
 * @param value 原始 Tracker 列表
 * @returns 去重后的合法 Tracker
 */
export const normalizeTrackers = (value: unknown): string[] =>
  normalizeTrackerList(value, { code: 'INVALID_TRACKERS', label: 'tracker' });

/**
 * 校验并归一化 Tracker 黑名单
 * @param value 原始黑名单
 * @returns 去重后的合法条目
 */
export const normalizeTrackerBlacklist = (value: unknown): string[] =>
  normalizeTrackerList(value, {
    code: 'INVALID_BLACKLIST',
    label: 'blacklist',
  });

/**
 * 校验并归一化 Tracker 订阅源地址
 * @param value 原始地址
 * @returns 归一化地址，空字符串表示未配置
 */
export const normalizeTrackerSourceUrl = (value: unknown): string => {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'Tracker 源地址必须为字符串');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  if (hasControlChars(value)) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      'Tracker 源地址包含非法控制字符',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      `Tracker 源地址格式错误：${trimmed}`,
    );
  }
  if (!TRACKER_SOURCE_PROTOCOLS.has(parsed.protocol)) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      `Tracker 源仅支持 http/https：${parsed.protocol}`,
    );
  }
  if (!parsed.hostname) {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'Tracker 源地址缺少主机名');
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      'Tracker 源地址不能包含账号信息',
    );
  }
  return trimmed;
};

/**
 * 校验健康探测开关
 * @param value 原始值
 * @returns 是否启用
 */
export const normalizeProbeEnabled = (value: unknown): boolean => {
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_TRACKER_OPTIONS', 'probeEnabled 必须为布尔值');
  }
  return value;
};

/**
 * 校验自动同步间隔
 * @param value 原始值
 * @returns 0 到 720 之间的整数
 */
export const normalizeAutoSyncHours = (value: unknown): number => {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_AUTO_SYNC_HOURS
  ) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_OPTIONS',
      `autoSyncHours 必须为 0 到 ${MAX_AUTO_SYNC_HOURS} 的整数`,
    );
  }
  return value;
};

/**
 * 校验最低成功率
 * @param value 原始值
 * @returns 0 到 1 之间的数值
 */
export const normalizeMinSuccessRate = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_OPTIONS',
      'minSuccessRate 必须为 0 到 1 之间的数值',
    );
  }
  return value;
};

/**
 * 按换行或逗号解析 Tracker 文本
 * @param text 原始文本
 * @returns 去空后的条目
 */
export const parseTrackerText = (text: string): string[] => {
  if (typeof text !== 'string') {
    return [];
  }
  return text
    .split(/[\r\n,]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
};

/**
 * 读取对象补丁，非对象时返回空补丁
 * @param value 原始值
 * @returns 对象补丁
 */
const readObjectPatch = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * 校验并合并部分设置
 * @param current 当前设置
 * @param input 待更新字段
 * @returns 合并后的新设置
 */
export const mergeSettings = (
  current: ServerSettings,
  input: Partial<ServerSettings>,
): ServerSettings => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'INVALID_SETTINGS', '设置必须为对象');
  }
  const record = input as Record<string, unknown>;
  const hasProxy = Object.prototype.hasOwnProperty.call(record, 'proxyUrl');
  const hasProxyUsername = Object.prototype.hasOwnProperty.call(
    record,
    'proxyUsername',
  );
  const hasProxyPassword = Object.prototype.hasOwnProperty.call(
    record,
    'proxyPassword',
  );
  const hasNoProxy = Object.prototype.hasOwnProperty.call(record, 'noProxy');
  const hasTrackers = Object.prototype.hasOwnProperty.call(record, 'trackers');
  const hasBlacklist = Object.prototype.hasOwnProperty.call(
    record,
    'blacklist',
  );
  const hasSourceUrl = Object.prototype.hasOwnProperty.call(record, 'sourceUrl');
  const hasProbeEnabled = Object.prototype.hasOwnProperty.call(
    record,
    'probeEnabled',
  );
  const hasAutoSyncHours = Object.prototype.hasOwnProperty.call(
    record,
    'autoSyncHours',
  );
  const hasMinSuccessRate = Object.prototype.hasOwnProperty.call(
    record,
    'minSuccessRate',
  );
  const natPatch = readObjectPatch(record.nat);
  const geoipPatch = readObjectPatch(record.geoip);
  const speedLimitPatch = readObjectPatch(record.speedLimit);
  const tuningPatch = readObjectPatch(record.tuning);
  const hasNotifications = Object.prototype.hasOwnProperty.call(
    record,
    'notifications',
  );
  const notificationsBase =
    current.notifications ?? createDefaultNotificationSettings();
  let proxyUrl = current.proxyUrl;
  let proxyUsername = current.proxyUsername ?? '';
  let proxyPassword = current.proxyPassword ?? '';
  if (hasProxy) {
    const normalizedUrl = normalizeProxyUrl(record.proxyUrl);
    const parts = splitProxyCredentials(normalizedUrl);
    const urlChanged = parts.url !== current.proxyUrl;
    proxyUrl = parts.url;
    if (parts.user || parts.password) {
      proxyUsername = parts.user;
      proxyPassword = parts.password;
    } else if (urlChanged) {
      proxyUsername = '';
      proxyPassword = '';
    }
  }
  if (hasProxyUsername) {
    const nextUsername = normalizeProxyCredential(
      record.proxyUsername,
      'proxyUsername',
    );
    if (!hasProxyPassword && !nextUsername) {
      proxyPassword = '';
    }
    proxyUsername = nextUsername;
  }
  if (hasProxyPassword) {
    proxyPassword = normalizeProxyCredential(
      record.proxyPassword,
      'proxyPassword',
    );
  }
  if (!proxyUrl) {
    proxyUsername = '';
    proxyPassword = '';
  }
  return {
    proxyUrl,
    proxyUsername,
    proxyPassword,
    noProxy: hasNoProxy
      ? normalizeNoProxy(record.noProxy)
      : (current.noProxy ?? ''),
    trackers: hasTrackers
      ? normalizeTrackers(record.trackers)
      : [...current.trackers],
    blacklist: hasBlacklist
      ? normalizeTrackerBlacklist(record.blacklist)
      : [...(current.blacklist ?? [])],
    sourceUrl: hasSourceUrl
      ? normalizeTrackerSourceUrl(record.sourceUrl)
      : current.sourceUrl,
    probeEnabled: hasProbeEnabled
      ? normalizeProbeEnabled(record.probeEnabled)
      : (current.probeEnabled ?? DEFAULT_PROBE_ENABLED),
    autoSyncHours: hasAutoSyncHours
      ? normalizeAutoSyncHours(record.autoSyncHours)
      : (current.autoSyncHours ?? DEFAULT_AUTO_SYNC_HOURS),
    minSuccessRate: hasMinSuccessRate
      ? normalizeMinSuccessRate(record.minSuccessRate)
      : (current.minSuccessRate ?? DEFAULT_MIN_SUCCESS_RATE),
    nat: normalizeNatSettings({ ...current.nat, ...natPatch }),
    geoip: normalizeGeoIpSettings({ ...current.geoip, ...geoipPatch }),
    // 深合并限速补丁，保留未提交的日程、自适应与档位字段
    speedLimit: applySpeedLimitPatch(
      current.speedLimit,
      speedLimitPatch as unknown as SpeedLimitSettingsPatch,
    ),
    tuning: normalizeTuningSettings({
      ...(current.tuning ?? DEFAULT_TUNING_SETTINGS),
      ...tuningPatch,
    }),
    notifications: mergeNotificationSettings(
      notificationsBase,
      hasNotifications ? record.notifications : {},
    ),
  };
};
