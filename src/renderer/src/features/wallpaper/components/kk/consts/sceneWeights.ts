import type { TimeSceneType } from '../types/types';
import type { ActionPoolName } from './actionConfig';

/** 时间场景权重配置 */
export const SCENE_WEIGHTS: Record<TimeSceneType, Record<ActionPoolName, number>> = {
  /** 早晨 (6:00-11:00) */
  morning: {
    sleepy: 4,
    daily: 3,
    dreamy: 2,
    shy: 1,
    thinking: 1,
    happy: 1,
    surprised: 1,
    sad: 1,
    annoyed: 1,
    encourage: 1,
    smug: 1,
    dizzy: 1,
    playful: 1,
  },
  /** 中午 (11:00-14:00) */
  noon: {
    daily: 3,
    happy: 2,
    playful: 2,
    thinking: 1,
    sleepy: 1,
    shy: 1,
    surprised: 1,
    sad: 1,
    annoyed: 1,
    encourage: 1,
    smug: 1,
    dizzy: 1,
    dreamy: 1,
  },
  /** 下午 (14:00-18:00) */
  afternoon: {
    daily: 3,
    thinking: 2,
    happy: 1,
    dreamy: 1,
    playful: 1,
    encourage: 1,
    sleepy: 1,
    shy: 1,
    surprised: 1,
    sad: 1,
    annoyed: 1,
    smug: 1,
    dizzy: 1,
  },
  /** 傍晚 (18:00-22:00) */
  evening: {
    daily: 2,
    happy: 2,
    dreamy: 2,
    shy: 1,
    sleepy: 2,
    thinking: 1,
    surprised: 1,
    sad: 1,
    annoyed: 1,
    encourage: 1,
    smug: 1,
    dizzy: 1,
    playful: 1,
  },
  /** 深夜 (22:00-6:00) */
  latenight: {
    sleepy: 5,
    dreamy: 2,
    daily: 1,
    dizzy: 2,
    sad: 1,
    happy: 1,
    shy: 1,
    thinking: 1,
    surprised: 1,
    annoyed: 1,
    encourage: 1,
    smug: 1,
    playful: 1,
  },
};

/** 根据时间场景获取加权随机动作池名称 */
export const getWeightedActionPool = (scene: TimeSceneType): ActionPoolName => {
  const weights = SCENE_WEIGHTS[scene];
  const entries: ActionPoolName[] = [];

  for (const [poolName, weight] of Object.entries(weights)) {
    for (let i = 0; i < weight; i++) {
      entries.push(poolName as ActionPoolName);
    }
  }

  return entries[Math.floor(Math.random() * entries.length)];
};
