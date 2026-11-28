/**
 * petWeather — 桌宠环境天气
 *
 * IP 粗定位 + Open-Meteo 实况拉取，模块级 30 分钟缓存；
 * 设置页 environmentCity 非空时跳过 IP 定位，改走地理编码解析经纬度。
 */
import { getPetSettingsStore } from './petSettingsStore';

/** 天气实况（成功） */
export interface EnvWeatherInfo {
  /** 城市名（定位或设置页指定） */
  city: string;
  /** 实时气温（摄氏度） */
  tempC: number;
  /** 体感温度（摄氏度） */
  feelsLikeC: number;
  /** 相对湿度（百分比） */
  humidity: number;
  /** 风速（km/h） */
  windSpeed: number;
  /** WMO 天气代码 */
  code: number;
  /** 拉取时间戳（毫秒） */
  fetchedAt: number;
}

/** 天气不可用（失败降级） */
export interface EnvUnavailable {
  /** 失败时城市为空 */
  city: '';
  /** 失败标记 */
  error: 'unavailable';
}

/** 环境信息联合类型 */
export type EnvInfo = EnvWeatherInfo | EnvUnavailable;

/** 拉取选项 */
export interface GetEnvironmentOptions {
  /** 跳过缓存强制刷新 */
  fresh?: boolean;
}

/** 缓存有效期（30 分钟） */
const CACHE_TTL_MS = 30 * 60 * 1000;

/** 请求超时（毫秒） */
const REQUEST_TIMEOUT_MS = 8000;

/** IP 粗定位接口 */
const IP_LOCATE_URL = 'http://ip-api.com/json?fields=status,city,lat,lon';

/** 天气实况接口基址 */
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

/** 城市地理编码接口基址 */
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';

/** 实况字段（与解析保持一致） */
const CURRENT_FIELDS =
  'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code';

/** 模块级缓存 */
let cache: { info: EnvInfo; at: number } | null = null;

/** 清空缓存（测试与设置变更后复位用） */
export function resetPetWeatherCache(): void {
  cache = null;
}

/** 安全取有限数值（非法回退 fallback） */
function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 安全取对象字段（非对象时回空对象） */
function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/** 请求 JSON（超时与状态码统一抛出） */
async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`request failed: ${response.status}`);
  }
  return response.json();
}

/** 经纬度解析结果 */
interface Coordinates {
  /** 城市名 */
  city: string;
  /** 纬度 */
  latitude: number;
  /** 经度 */
  longitude: number;
}

/** IP 粗定位（失败回 null） */
async function locateByIp(): Promise<Coordinates | null> {
  const payload = asRecord(await fetchJson(IP_LOCATE_URL));
  if (payload.status !== 'success') {
    return null;
  }
  const latitude = payload.lat;
  const longitude = payload.lon;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return null;
  }
  return {
    city: typeof payload.city === 'string' ? payload.city : '',
    latitude,
    longitude,
  };
}

/** 城市名地理编码（失败回 null） */
async function locateByCity(city: string): Promise<Coordinates | null> {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`;
  const payload = asRecord(await fetchJson(url));
  const results = Array.isArray(payload.results) ? payload.results : [];
  const first = asRecord(results[0]);
  const latitude = first.latitude;
  const longitude = first.longitude;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return null;
  }
  return {
    city: typeof first.name === 'string' && first.name ? first.name : city,
    latitude,
    longitude,
  };
}

/** 解析坐标：设置页城市优先，其次 IP 定位 */
async function resolveCoordinates(): Promise<Coordinates | null> {
  /** 设置页指定城市（空串表示自动定位） */
  const configured = getPetSettingsStore().getSettings().environmentCity.trim();
  if (configured) {
    return locateByCity(configured);
  }
  return locateByIp();
}

/** 拉取天气实况并按坐标城市组装 */
async function fetchWeather(coordinates: Coordinates): Promise<EnvWeatherInfo> {
  const url = `${WEATHER_URL}?latitude=${coordinates.latitude}&longitude=${coordinates.longitude}&current=${CURRENT_FIELDS}`;
  const payload = asRecord(await fetchJson(url));
  const current = asRecord(payload.current);
  return {
    city: coordinates.city,
    tempC: finiteOr(current.temperature_2m, 0),
    feelsLikeC: finiteOr(current.apparent_temperature, 0),
    humidity: finiteOr(current.relative_humidity_2m, 0),
    windSpeed: finiteOr(current.wind_speed_10m, 0),
    code: finiteOr(current.weather_code, 0),
    fetchedAt: Date.now(),
  };
}

/** 获取环境信息：命中缓存直接返回，失败降级 unavailable */
export async function getEnvironment(options: GetEnvironmentOptions = {}): Promise<EnvInfo> {
  const now = Date.now();
  if (!options.fresh && cache && now - cache.at < CACHE_TTL_MS) {
    return cache.info;
  }

  try {
    const coordinates = await resolveCoordinates();
    if (!coordinates) {
      return { city: '', error: 'unavailable' };
    }
    const info = await fetchWeather(coordinates);
    cache = { info, at: now };
    return info;
  } catch {
    // info 外部服务异常不阻断桌宠主流程，仅返回降级结构
    return { city: '', error: 'unavailable' };
  }
}
