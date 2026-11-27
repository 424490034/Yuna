/**
 * useSleepEnhance — 睡觉增强纯逻辑（多套睡姿挑整套 / 梦话台词 / 被扰拒绝三层）。
 *
 * 不依赖 React：供 usePetInteractions 睡眠链路与 useSleepSystem 梦话周期消费；
 * 睡姿数据源为 T2 animations.sleep 套数组（只读消费）。
 */
import type { SleepAnimationSet } from '../consts/animationConfig';
import { pickRandomAvoidRepeat } from '../utils/schedule';

/** 睡觉套选中结果（各段池内随机取一） */
export interface PickedSleepSet {
  /** 入睡段动画名 */
  start: string;
  /** 睡眠循环段动画名 */
  loop: string;
  /** 醒来段动画名 */
  end: string;
}

/** 梦话台词池（睡中 60s 周期冒泡） */
export const SLEEP_TALK_PHRASES: string[] = [
  '（梦中）小鱼干……别走……',
  '（翻身）唔……token 还够吗……',
  '（咂嘴）梦见需求评审全过了……',
  '（嘟囔）这段代码没有 bug……',
  '（含糊）再睡五分钟就好……',
];

/** 被扰拒绝台词（三层递进：抱怨 → 拒绝 → 反抗） */
export const DISTURB_REJECT_PHRASES: string[] = [
  '（迷迷糊糊）唔……还在睡……',
  '别吵……让我再睡会儿……',
  '（翻身背对）唔哇……谁在吵我……',
  '（睡眼惺忪瞪眼）再吵我要生气了……',
  '（炸毛坐起）说了别吵我！！',
  '（气鼓鼓）再打扰就不理你了！',
];

/** 三层分界：第 1 次打扰取浅睡层，第 2 次取拒绝层，第 3 次起取反抗层 */
const DISTURB_TIER_SIZE = 2;

/** 愤怒唤醒台词（第 3 层反抗后醒来） */
export const ANGRY_WAKE_PHRASES: string[] = [
  '哼！觉都被你吵没了！',
  '真是的……我都睡不好！',
  '气鼓鼓！要赔小鱼干才行！',
];

/** 多套睡姿随机挑整套（空套数组回退 null 表示不支持睡觉） */
export const pickSleepSet = (sets: readonly SleepAnimationSet[]): PickedSleepSet | null => {
  if (sets.length === 0) {
    return null;
  }
  /** 随机命中一套 */
  const set = sets[Math.floor(Math.random() * sets.length)];
  return {
    start: set.start[Math.floor(Math.random() * set.start.length)] ?? '',
    loop: set.loop[Math.floor(Math.random() * set.loop.length)] ?? '',
    end: set.end[Math.floor(Math.random() * set.end.length)] ?? '',
  };
};

/** 取一条梦话台词（池内轮换避免连说同一句） */
export const nextSleepTalkLine = (): string => {
  return pickRandomAvoidRepeat(SLEEP_TALK_PHRASES, null);
};

/**
 * 取被扰拒绝台词（按本睡眠段累计打扰次数三层递进；
 * 未传次数时全池随机兜底）。
 */
export const nextDisturbedLine = (disturbCount?: number): string => {
  if (disturbCount === undefined) {
    return pickRandomAvoidRepeat(DISTURB_REJECT_PHRASES, null);
  }
  /** 层级下标（1 次打扰=浅睡层 0，2 次=拒绝层 1，3 次及以上=反抗层 2） */
  const tier = Math.min(2, Math.max(0, disturbCount - 1));
  /** 层内词条切片 */
  const pool = DISTURB_REJECT_PHRASES.slice(
    tier * DISTURB_TIER_SIZE,
    (tier + 1) * DISTURB_TIER_SIZE,
  );
  return pool.length > 0 ? pickRandomAvoidRepeat(pool, null) : pickRandomAvoidRepeat(DISTURB_REJECT_PHRASES, null);
};

/** 取愤怒唤醒台词（反抗层唤醒时回应） */
export const nextAngryWakeLine = (): string => {
  return pickRandomAvoidRepeat(ANGRY_WAKE_PHRASES, null);
};
