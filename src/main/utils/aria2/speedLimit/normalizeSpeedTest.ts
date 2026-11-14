import { DEFAULT_SPEED_TEST } from './defaults';
import { normalizeSchedule, normalizeVideoApp } from './normalizePrimitives';
import type {
  SpeedLimitAdaptive,
  SpeedLimitAuto,
  SpeedTestProvider,
  SpeedTestSettings,
} from './types';

/**
 * 判断测速地址是否合法
 * @param value 地址
 * @returns 是否合法
 */
const isSpeedTestUrl = (value: unknown): value is string => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * 归一化测速提供方
 * @param raw 原始提供方
 * @returns 提供方或 null
 */
const normalizeProvider = (raw: unknown): SpeedTestProvider | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const input = raw as Record<string, unknown>;
  const id = String(input.id ?? '').trim();
  if (!id) {
    return null;
  }
  const downloadInput =
    input.download && typeof input.download === 'object'
      ? (input.download as Record<string, unknown>)
      : null;
  const uploadInput =
    input.upload && typeof input.upload === 'object'
      ? (input.upload as Record<string, unknown>)
      : null;
  const download =
    downloadInput && isSpeedTestUrl(downloadInput.url)
      ? {
          url: String(downloadInput.url),
          sizeParam:
            typeof downloadInput.sizeParam === 'string' &&
            downloadInput.sizeParam.length > 0
              ? downloadInput.sizeParam
              : undefined,
        }
      : null;
  const upload =
    uploadInput && isSpeedTestUrl(uploadInput.url)
      ? { url: String(uploadInput.url) }
      : null;
  if (!download && !upload) {
    return null;
  }
  const label = String(input.label ?? id).trim();
  return { id, label: label || id, download, upload };
};

/**
 * 归一化整数
 * @param value 原始值
 * @param min 最小值
 * @param max 最大值
 * @param fallback 回退值
 * @returns 整数
 */
const clampInteger = (
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
};

/**
 * 归一化测速配置
 * @param raw 原始配置
 * @returns 测速配置
 */
export const normalizeSpeedTest = (raw: unknown): SpeedTestSettings => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const providers = Array.isArray(input.providers)
    ? input.providers
        .map((item) => normalizeProvider(item))
        .filter((item): item is SpeedTestProvider => item !== null)
        .slice(0, 16)
    : DEFAULT_SPEED_TEST.providers;
  const selectedProviderId = String(input.selectedProviderId ?? '').trim();
  const selected = providers.some((item) => item.id === selectedProviderId)
    ? selectedProviderId
    : (providers[0]?.id ?? '');
  return {
    providers,
    selectedProviderId: selected,
    concurrency: clampInteger(input.concurrency, 1, 16, 4),
    maxDurationSec: clampInteger(input.maxDurationSec, 1, 60, 10),
    maxDataMB: clampInteger(input.maxDataMB, 1, 10240, 1024),
  };
};

/**
 * 归一化自适应配置
 * @param raw 原始配置
 * @returns 自适应配置
 */
export const normalizeAdaptive = (raw: unknown): SpeedLimitAdaptive => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : false,
    linkDown: Number.isFinite(Number(input.linkDown))
      ? Math.max(0, Math.floor(Number(input.linkDown)))
      : 0,
    linkUp: Number.isFinite(Number(input.linkUp))
      ? Math.max(0, Math.floor(Number(input.linkUp)))
      : 0,
    headroomPercent: clampInteger(input.headroomPercent, 1, 100, 80),
    speedTest: normalizeSpeedTest(input.speedTest),
  };
};

/**
 * 归一化自动配置
 * @param raw 原始配置
 * @returns 自动配置
 */
export const normalizeAuto = (raw: unknown): SpeedLimitAuto => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    schedule: normalizeSchedule(input.schedule),
    videoApp: normalizeVideoApp(input.videoApp),
    adaptive: normalizeAdaptive(input.adaptive),
  };
};
