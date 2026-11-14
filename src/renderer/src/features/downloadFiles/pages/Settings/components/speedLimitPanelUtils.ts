import { localized } from '../../../i18n';
import type {
  SpeedLimitAdaptive,
  SpeedLimitSchedule,
  SpeedLimitSettings,
  SpeedLimitVideoApp,
} from '../../../../../apis/aria2/speedLimit';

/** 自动配置补丁 */
export interface SpeedLimitAutoPatch {
  /** 日程 */
  schedule?: Partial<SpeedLimitSchedule>;
  /** 视频应用 */
  videoApp?: Partial<SpeedLimitVideoApp>;
  /** 自适应 */
  adaptive?: Partial<SpeedLimitAdaptive>;
}

/** 星期标签 */
export const WEEKDAYS = localized(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);

/** 低速模式选项 */
export const TURTLE_OPTIONS = localized([
  { label: "Close", value: 'off' },
  { label: "On", value: 'on' },
  { label: "Auto", value: 'auto' },
]);

/** 原因文案 */
export const REASON_TEXT: Record<string, string> = localized({
  base: "Regular speed limit",
  turtle: "Low-speed mode",
  schedule: "Speed limit schedule",
  videoApp: "Video apps",
  adaptive: "Adaptive speed limit",
  none: "No limit",
});

/**
 * 更新档位数值
 * @param draft 设置
 * @param profile 档位
 * @param key 字段
 * @param value 数值
 * @returns 新设置
 */
export const withProfile = (
  draft: SpeedLimitSettings,
  profile: 'base' | 'alt',
  key: 'download' | 'upload',
  value: string,
): SpeedLimitSettings => ({
  ...draft,
  [profile]: {
    ...draft[profile],
    [key]: Math.max(0, Number(value) || 0),
  },
});

/**
 * 更新自动配置
 * @param draft 设置
 * @param patch 自动补丁
 * @returns 新设置
 */
export const withAuto = (
  draft: SpeedLimitSettings,
  patch: SpeedLimitAutoPatch,
): SpeedLimitSettings => ({
  ...draft,
  auto: {
    ...draft.auto,
    ...patch,
    schedule: { ...draft.auto.schedule, ...(patch.schedule ?? {}) },
    videoApp: { ...draft.auto.videoApp, ...(patch.videoApp ?? {}) },
    adaptive: { ...draft.auto.adaptive, ...(patch.adaptive ?? {}) },
  },
});
