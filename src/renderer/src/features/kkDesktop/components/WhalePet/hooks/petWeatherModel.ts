/**
 * petWeatherModel — 天气播报纯函数（WMO 码映射 / 气泡文案 / 对话环境行）。
 *
 * 主进程只回实况数值，图标与措辞在渲染层统一组装，便于单测与文案调整。
 */

/** 天气实况切片（主进程 environment 成功结构） */
export interface WeatherSummary {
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
}

/** 天气图标与描述的映射项 */
type WeatherDescriptor = {
  /** 图标 */
  icon: string;
  /** 描述 */
  text: string;
};

/** WMO 天气代码 → 图标与描述（未知码按多云兜底） */
export const describeWeatherCode = (code: number): WeatherDescriptor => {
  if (code === 0) {
    return { icon: '☀️', text: '晴' };
  }
  if (code === 1) {
    return { icon: '🌤️', text: '大部晴朗' };
  }
  if (code === 2) {
    return { icon: '⛅', text: '局部多云' };
  }
  if (code === 3) {
    return { icon: '☁️', text: '阴' };
  }
  if (code === 45 || code === 48) {
    return { icon: '🌫️', text: '有雾' };
  }
  if (code === 51 || code === 53 || code === 55) {
    return { icon: '🌦️', text: '毛毛雨' };
  }
  if (code === 56 || code === 57 || code === 66 || code === 67) {
    return { icon: '🌧️', text: '冻雨' };
  }
  if (code === 61 || code === 63 || code === 65) {
    return { icon: '🌧️', text: '下雨' };
  }
  if (code === 71 || code === 73 || code === 75 || code === 77) {
    return { icon: '🌨️', text: '下雪' };
  }
  if (code === 80 || code === 81 || code === 82) {
    return { icon: '🌦️', text: '阵雨' };
  }
  if (code === 85 || code === 86) {
    return { icon: '❄️', text: '阵雪' };
  }
  if (code === 95 || code === 96 || code === 99) {
    return { icon: '⛈️', text: '雷暴' };
  }
  return { icon: '⛅', text: '多云' };
};

/** 温度与风速的展示取整（湿度本就整数，统一取整避免小数尾巴） */
const round1 = (value: number): number => Math.round(value * 10) / 10;

/** 城市名兜底文案（定位失败但天气成功时用） */
const CITY_FALLBACK = '你所在的城市';

/** 组装右键查询气泡（图标/城市/天气/气温/体感/湿度/风速 + 粗估说明） */
export const buildWeatherBubble = (info: WeatherSummary): string => {
  /** 天气描述 */
  const descriptor = describeWeatherCode(info.code);
  /** 城市展示名 */
  const city = info.city.trim() || CITY_FALLBACK;
  return [
    `${descriptor.icon} ${city} ${descriptor.text} ${round1(info.tempC)}℃（体感 ${round1(info.feelsLikeC)}℃）`,
    `湿度 ${round1(info.humidity)}% · 风速 ${round1(info.windSpeed)} km/h`,
    '（城市是粗估的，不一定准）',
  ].join('\n');
};

/** 组装天气不可用气泡（外部服务失败或定位失败） */
export const buildWeatherUnavailableBubble = (): string =>
  '这次没查到天气，待会儿再试试～（和我说「换个城市」可以在设置里指定城市）';

/** 组装对话/碎碎念背景行（单行紧凑；调用方拼进提示词） */
export const buildWeatherEnvLine = (info: WeatherSummary): string => {
  /** 天气描述 */
  const descriptor = describeWeatherCode(info.code);
  /** 城市展示名 */
  const city = info.city.trim() || CITY_FALLBACK;
  return `${city} ${descriptor.text} ${round1(info.tempC)}℃（体感 ${round1(info.feelsLikeC)}℃）、湿度 ${round1(info.humidity)}%、风速 ${round1(info.windSpeed)}km/h（城市是粗估的，不一定准）`;
};

/** 判定主进程响应是否为成功实况（失败结构只有 city='' 与 error） */
export const isWeatherAvailable = (info: unknown): info is WeatherSummary => {
  if (typeof info !== 'object' || info === null) {
    return false;
  }
  /** 待校验字段表 */
  const record = info as Record<string, unknown>;
  return (
    typeof record.city === 'string' &&
    typeof record.tempC === 'number' &&
    typeof record.feelsLikeC === 'number' &&
    typeof record.humidity === 'number' &&
    typeof record.windSpeed === 'number' &&
    typeof record.code === 'number'
  );
};
