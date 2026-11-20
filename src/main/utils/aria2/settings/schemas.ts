import { z } from 'zod';
import { DEFAULT_STUN_SERVERS } from '../utils/stun';
import type { GeoIpSettings, NatSettings } from './types';

/** 设置域结构版本 */
export const CURRENT_ARIA2_SETTINGS_VERSION = 1;

/** STUN 地址格式 */
export const STUN_SERVER_PATTERN = /^([a-z0-9.-]+):(\d{1,5})$/i;

/** 判断 STUN 服务地址是否合法 */
export const isValidStunServer = (value: string): boolean => {
  const matched = STUN_SERVER_PATTERN.exec(value.trim());
  if (!matched) {
    return false;
  }
  const port = Number(matched[2]);
  return port >= 1 && port <= 65535;
};

/** 判断是否为 HTTPS 地址 */
export const isHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/** 判断是否为 HTTP/HTTPS 地址 */
export const isHttpUrl = (value: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** 判断是否为 IPv4 地址 */
const isIpv4 = (value: string): boolean =>
  /^(\d{1,3}\.){3}\d{1,3}$/.test(value) &&
  value.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255);

/** NAT 设置默认值 */
export const DEFAULT_NAT_SETTINGS: NatSettings = {
  enabled: true,
  preferredProtocol: 'auto',
  mappingTtl: 1200,
  gateway: '',
  remapOnNetworkChange: true,
  stunServers: [...DEFAULT_STUN_SERVERS],
  natTypeDetectionEnabled: false,
  portReachabilityCheckEnabled: false,
  portCheckerEndpoints: [],
  autoDiagnostic: false,
  diagnosticIntervalSec: 3600,
};

/** GeoIP 设置默认值 */
export const DEFAULT_GEOIP_SETTINGS: GeoIpSettings = {
  enabled: false,
  source: 'ip-location-db',
  customUrl: '',
  autoUpdate: true,
  autoUpdateIntervalDays: 7,
  lastUpdatedAt: 0,
  databaseVersion: '',
  allowRemoteLookup: false,
};

/** STUN 服务输入校验 */
export const stunServerSchema = z
  .string()
  .max(253)
  .refine(isValidStunServer, { message: 'STUN 服务格式应为 host:port' });

/** 端口检查端点校验 */
export const portCheckerSchema = z
  .string()
  .refine(isHttpsUrl, { message: '端口检查端点必须是 HTTPS 地址' });

/** NAT 严格输入 schema */
export const natSettingsInputSchema = z.object({
  enabled: z.boolean().optional(),
  preferredProtocol: z
    .enum(['auto', 'upnp', 'natpmp', 'pcp'])
    .optional(),
  mappingTtl: z.number().int().min(1200).max(7200).optional(),
  gateway: z
    .string()
    .max(64)
    .refine((value) => value.length === 0 || isIpv4(value), {
      message: '网关必须是 IPv4 地址或留空',
    })
    .optional(),
  remapOnNetworkChange: z.boolean().optional(),
  stunServers: z.array(stunServerSchema).max(10).optional(),
  natTypeDetectionEnabled: z.boolean().optional(),
  portReachabilityCheckEnabled: z.boolean().optional(),
  portCheckerEndpoints: z.array(portCheckerSchema).max(5).optional(),
  autoDiagnostic: z.boolean().optional(),
  diagnosticIntervalSec: z.number().int().min(300).max(86400).optional(),
});

/** GeoIP 严格输入 schema */
export const geoIpSettingsInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    source: z
      .enum(['ip-location-db', 'dbip-lite', 'dbip-mmdb', 'custom'])
      .optional(),
    customUrl: z.string().max(2048).optional(),
    autoUpdate: z.boolean().optional(),
    autoUpdateIntervalDays: z.number().int().min(1).max(365).optional(),
    lastUpdatedAt: z.number().int().min(0).optional(),
    databaseVersion: z.string().max(128).optional(),
    allowRemoteLookup: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.source === 'custom' && value.enabled) {
      if (!value.customUrl || !isHttpUrl(value.customUrl)) {
        ctx.addIssue({
          code: 'custom',
          path: ['customUrl'],
          message: '自定义源需要合法的 HTTP/HTTPS 地址',
        });
      }
    }
  });

/** 设置补丁 schema */
export const aria2SettingsPatchSchema = z.object({
  nat: natSettingsInputSchema.optional(),
  geoip: geoIpSettingsInputSchema.optional(),
});

/** NAT 设置补丁类型 */
export type NatSettingsPatch = z.infer<typeof natSettingsInputSchema>;

/** GeoIP 设置补丁类型 */
export type GeoIpSettingsPatch = z.infer<typeof geoIpSettingsInputSchema>;

/** 设置补丁类型 */
export type Aria2SettingsPatch = z.infer<typeof aria2SettingsPatchSchema>;

/** 归一化 NAT 设置：非法值回退默认值 */
export const normalizeNatSettings = (raw: unknown): NatSettings => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const enabled =
    typeof input.enabled === 'boolean'
      ? input.enabled
      : typeof input['enable-upnp'] === 'boolean'
        ? Boolean(input['enable-upnp'])
        : DEFAULT_NAT_SETTINGS.enabled;
  const preferredProtocol = ['auto', 'upnp', 'natpmp', 'pcp'].includes(
    String(input.preferredProtocol),
  )
    ? (input.preferredProtocol as NatSettings['preferredProtocol'])
    : DEFAULT_NAT_SETTINGS.preferredProtocol;
  const mappingTtl = Number(input.mappingTtl);
  const stunServers = Array.isArray(input.stunServers)
    ? input.stunServers
        .map((item) => String(item).trim())
        .filter((item) => isValidStunServer(item))
        .slice(0, 10)
    : [];
  const portCheckerEndpoints = Array.isArray(input.portCheckerEndpoints)
    ? input.portCheckerEndpoints
        .map((item) => String(item).trim())
        .filter((item) => isHttpsUrl(item))
        .slice(0, 5)
    : [];
  const interval = Number(input.diagnosticIntervalSec);
  const gateway = String(input.gateway ?? '').trim();

  return {
    enabled,
    preferredProtocol,
    mappingTtl:
      Number.isInteger(mappingTtl) && mappingTtl >= 1200 && mappingTtl <= 7200
        ? mappingTtl
        : DEFAULT_NAT_SETTINGS.mappingTtl,
    gateway: isIpv4(gateway) ? gateway : '',
    remapOnNetworkChange:
      typeof input.remapOnNetworkChange === 'boolean'
        ? input.remapOnNetworkChange
        : DEFAULT_NAT_SETTINGS.remapOnNetworkChange,
    stunServers:
      stunServers.length > 0 ? stunServers : [...DEFAULT_NAT_SETTINGS.stunServers],
    natTypeDetectionEnabled:
      typeof input.natTypeDetectionEnabled === 'boolean'
        ? input.natTypeDetectionEnabled
        : DEFAULT_NAT_SETTINGS.natTypeDetectionEnabled,
    portReachabilityCheckEnabled:
      typeof input.portReachabilityCheckEnabled === 'boolean'
        ? input.portReachabilityCheckEnabled
        : DEFAULT_NAT_SETTINGS.portReachabilityCheckEnabled,
    portCheckerEndpoints,
    autoDiagnostic:
      typeof input.autoDiagnostic === 'boolean'
        ? input.autoDiagnostic
        : DEFAULT_NAT_SETTINGS.autoDiagnostic,
    diagnosticIntervalSec:
      Number.isInteger(interval) && interval >= 300 && interval <= 86400
        ? interval
        : DEFAULT_NAT_SETTINGS.diagnosticIntervalSec,
  };
};

/** 归一化 GeoIP 设置：非法值回退默认值 */
export const normalizeGeoIpSettings = (raw: unknown): GeoIpSettings => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const enabled =
    typeof input.enabled === 'boolean'
      ? input.enabled
      : typeof input['peer-geo-enable'] === 'boolean'
        ? Boolean(input['peer-geo-enable'])
        : DEFAULT_GEOIP_SETTINGS.enabled;
  const source = [
    'ip-location-db',
    'dbip-lite',
    'dbip-mmdb',
    'custom',
  ].includes(String(input.source))
    ? (input.source as GeoIpSettings['source'])
    : DEFAULT_GEOIP_SETTINGS.source;
  const customUrl = String(input.customUrl ?? '').trim();
  const interval = Number(input.autoUpdateIntervalDays);
  const lastUpdatedAt = Number(input.lastUpdatedAt);

  return {
    enabled,
    source,
    customUrl: isHttpUrl(customUrl) ? customUrl : '',
    autoUpdate:
      typeof input.autoUpdate === 'boolean'
        ? input.autoUpdate
        : DEFAULT_GEOIP_SETTINGS.autoUpdate,
    autoUpdateIntervalDays:
      Number.isInteger(interval) && interval >= 1 && interval <= 365
        ? interval
        : DEFAULT_GEOIP_SETTINGS.autoUpdateIntervalDays,
    lastUpdatedAt:
      Number.isFinite(lastUpdatedAt) && lastUpdatedAt >= 0
        ? Math.trunc(lastUpdatedAt)
        : 0,
    databaseVersion: String(input.databaseVersion ?? '').slice(0, 128),
    allowRemoteLookup:
      typeof input.allowRemoteLookup === 'boolean'
        ? input.allowRemoteLookup
        : DEFAULT_GEOIP_SETTINGS.allowRemoteLookup,
  };
};
