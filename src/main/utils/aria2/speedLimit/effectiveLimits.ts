import type {
  SpeedLimitProfile,
  SpeedLimitSchedule,
  SpeedLimitSettings,
} from './types';

/** 生效限速上下文 */
export interface EffectiveLimitContext {
  /** 当前时间 */
  now: Date;
  /** 视频应用是否运行 */
  videoAppRunning: boolean;
}

/**
 * 取最小非零限速
 * 0 表示不限速，只有全部为 0 时才返回 0
 * @param values 限速列表
 * @returns 最小非零限速
 */
export const minCap = (values: number[]): number => {
  let min = 0;
  values.forEach((value) => {
    if (value <= 0) {
      return;
    }
    if (min === 0 || value < min) {
      min = value;
    }
  });
  return min;
};

/**
 * 将 HH:mm 转为分钟数
 * @param value 时间文本
 * @returns 分钟数
 */
export const toMinutes = (value: string): number => {
  const [hours, minutes] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
};

/**
 * 判断当前时间是否处于日程窗口
 * @param now 当前时间
 * @param schedule 日程
 * @returns 是否处于窗口
 */
export const withinWindow = (
  now: Date,
  schedule: SpeedLimitSchedule,
): boolean => {
  if (schedule.days.length > 0 && !schedule.days.includes(now.getDay())) {
    return false;
  }
  const current = now.getHours() * 60 + now.getMinutes();
  const from = toMinutes(schedule.from);
  const to = toMinutes(schedule.to);
  if (from === to) {
    return false;
  }
  if (from < to) {
    return current >= from && current < to;
  }
  return current >= from || current < to;
};

/**
 * 计算当前生效限速
 * @param settings 限速设置
 * @param context 上下文
 * @returns 生效限速
 */
export const computeEffectiveLimits = (
  settings: SpeedLimitSettings,
  context: EffectiveLimitContext,
): SpeedLimitProfile => {
  if (settings.turtle === 'off') {
    return { ...settings.base };
  }
  const lowSpeed = {
    download:
      settings.alt.download > 0 ? settings.alt.download : settings.base.download,
    upload:
      settings.alt.upload > 0 ? settings.alt.upload : settings.base.upload,
  };
  if (settings.turtle === 'on') {
    return lowSpeed;
  }
  const { schedule, videoApp, adaptive } = settings.auto;
  const altActive =
    (schedule.enabled && withinWindow(context.now, schedule)) ||
    (videoApp.enabled && context.videoAppRunning);
  const selected = altActive ? lowSpeed : settings.base;
  const downloads = [selected.download];
  const uploads = [selected.upload];
  if (adaptive.enabled) {
    downloads.push(
      Math.floor((adaptive.linkDown * adaptive.headroomPercent) / 100),
    );
    uploads.push(
      Math.floor((adaptive.linkUp * adaptive.headroomPercent) / 100),
    );
  }
  return {
    download: minCap(downloads),
    upload: minCap(uploads),
  };
};
