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
export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 低速模式选项 */
export const TURTLE_OPTIONS = [
  { label: '关闭', value: 'off' },
  { label: '开启', value: 'on' },
  { label: '自动', value: 'auto' },
];

/** 原因文案 */
export const REASON_TEXT: Record<string, string> = {
  base: '常规限速',
  turtle: '低速模式',
  schedule: '限速日程',
  videoApp: '视频应用',
  adaptive: '自适应限速',
  none: '不限速',
};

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
