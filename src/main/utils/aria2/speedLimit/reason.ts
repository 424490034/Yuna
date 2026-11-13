import { withinWindow } from './effectiveLimits';
import type {
  SpeedLimitReason,
  SpeedLimitSettings,
} from './types';

/**
 * 判断日程是否处于生效时段
 * @param settings 设置
 * @param now 当前时间
 * @returns 是否生效
 */
export const isScheduleActive = (
  settings: SpeedLimitSettings,
  now: Date,
): boolean =>
  settings.auto.schedule.enabled && withinWindow(now, settings.auto.schedule);

/**
 * 判断限速生效原因
 * @param settings 设置
 * @param now 当前时间
 * @param videoAppRunning 视频应用是否运行
 * @returns 原因
 */
export const resolveSpeedLimitReason = (
  settings: SpeedLimitSettings,
  now: Date,
  videoAppRunning: boolean,
): SpeedLimitReason => {
  if (settings.turtle === 'off') {
    return settings.base.download > 0 || settings.base.upload > 0
      ? 'base'
      : 'none';
  }
  if (settings.turtle === 'on') {
    return 'turtle';
  }
  const { schedule, videoApp, adaptive } = settings.auto;
  if (schedule.enabled && withinWindow(now, schedule)) {
    return 'schedule';
  }
  if (videoApp.enabled && videoAppRunning) {
    return 'videoApp';
  }
  if (adaptive.enabled) {
    return 'adaptive';
  }
  return 'none';
};
