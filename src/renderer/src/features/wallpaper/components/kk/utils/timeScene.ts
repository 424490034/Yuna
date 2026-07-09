import type { TimeSceneType } from '../types/types';

/** 获取当前时间场景 */
export const getTimeScene = (): TimeSceneType => {
  const h = new Date().getHours();
  if (h >= 6 && h < 11) {
    return 'morning';
  }
  if (h >= 11 && h < 14) {
    return 'noon';
  }
  if (h >= 14 && h < 18) {
    return 'afternoon';
  }
  if (h >= 18 && h < 22) {
    return 'evening';
  }
  return 'latenight';
};

/** 时间场景显示名称 */
export const TIME_SCENE_NAMES: Record<TimeSceneType, string> = {
  morning: '早晨',
  noon: '中午',
  afternoon: '下午',
  evening: '傍晚',
  latenight: '深夜',
};

/** 获取时间场景显示名称 */
export const getTimeSceneName = (scene: TimeSceneType): string => {
  return TIME_SCENE_NAMES[scene];
};
