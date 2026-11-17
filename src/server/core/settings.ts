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
  normalizeSpeedLimitSettings,
  type SpeedLimitSettings,
} from '../../main/utils/aria2/speedLimit';
import { HttpError } from './errors';

/** 服务可持久化设置 */
export interface ServerSettings {
  /** 全局代理地址，空字符串表示不使用代理 */
  proxyUrl: string;
  /** BT Tracker 列表 */
  trackers: string[];
  /** NAT 端口映射设置 */
  nat: NatSettings;
  /** GeoIP 设置 */
  geoip: GeoIpSettings;
  /** 限速设置 */
  speedLimit: SpeedLimitSettings;
}

/** 设置读写契约 */
export interface SettingsPersistence {
  /** 读取设置 */
  read(): Promise<ServerSettings>;
  /** 写入设置 */
  write(settings: ServerSettings): Promise<void>;
}

/** 允许的代理协议 */
const PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

/** 允许的 Tracker 协议 */
const TRACKER_PROTOCOLS = new Set(['udp:', 'http:', 'https:']);

/** Tracker 数量上限 */
export const MAX_TRACKERS = 1000;

/**
 * 创建默认设置
 * @returns 独立默认设置
 */
export const createDefaultSettings = (): ServerSettings => {
  return {
    proxyUrl: '',
    trackers: [],
    nat: {
      ...DEFAULT_NAT_SETTINGS,
      stunServers: [...DEFAULT_NAT_SETTINGS.stunServers],
      portCheckerEndpoints: [...DEFAULT_NAT_SETTINGS.portCheckerEndpoints],
    },
    geoip: { ...DEFAULT_GEOIP_SETTINGS },
    speedLimit: structuredClone(DEFAULT_SPEED_LIMIT_SETTINGS),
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
    throw new HttpError(400, 'INVALID_PROXY', `代理地址格式错误：${trimmed}`);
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
  return trimmed;
};

/**
 * 校验并归一化 Tracker 列表
 * @param value 原始 Tracker 列表
 * @returns 去重后的合法 Tracker
 */
export const normalizeTrackers = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_TRACKERS', 'trackers 必须为数组');
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new HttpError(400, 'INVALID_TRACKERS', 'tracker 必须为字符串');
    }
    if (hasControlChars(item)) {
      throw new HttpError(400, 'INVALID_TRACKERS', 'tracker 包含非法控制字符');
    }
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new HttpError(400, 'INVALID_TRACKERS', `tracker 格式错误：${trimmed}`);
    }
    if (!TRACKER_PROTOCOLS.has(parsed.protocol)) {
      throw new HttpError(
        400,
        'INVALID_TRACKERS',
        `tracker 协议仅支持 udp/http/https：${parsed.protocol}`,
      );
    }
    if (!parsed.hostname) {
      throw new HttpError(400, 'INVALID_TRACKERS', 'tracker 缺少主机名');
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }

  if (result.length > MAX_TRACKERS) {
    throw new HttpError(
      400,
      'INVALID_TRACKERS',
      `tracker 数量不能超过 ${MAX_TRACKERS}`,
    );
  }
  return result;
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
  const hasTrackers = Object.prototype.hasOwnProperty.call(record, 'trackers');
  const natPatch = readObjectPatch(record.nat);
  const geoipPatch = readObjectPatch(record.geoip);
  const speedLimitPatch = readObjectPatch(record.speedLimit);
  return {
    proxyUrl: hasProxy ? normalizeProxyUrl(record.proxyUrl) : current.proxyUrl,
    trackers: hasTrackers
      ? normalizeTrackers(record.trackers)
      : [...current.trackers],
    nat: normalizeNatSettings({ ...current.nat, ...natPatch }),
    geoip: normalizeGeoIpSettings({ ...current.geoip, ...geoipPatch }),
    speedLimit: normalizeSpeedLimitSettings({
      ...current.speedLimit,
      ...speedLimitPatch,
    }),
  };
};
