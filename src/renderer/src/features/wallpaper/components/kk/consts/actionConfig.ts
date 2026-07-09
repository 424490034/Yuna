import type { ToneType } from '../types/types';

/** 动作类型 */
export type ActionType = 'setEyes' | 'setScale' | 'setBlush' | 'setDeepBreath' | 'delay';

/** 动作参数 */
export interface ActionStep {
  /** 动作类型 */
  type: ActionType;
  /** 延迟执行时间（毫秒） */
  delay?: number;
  /** 表情名称 */
  expression?: string;
  /** 缩放值 */
  scale?: number;
  /** 腮红颜色 */
  blushColor?: string;
  /** 是否清除腮红 */
  clearBlush?: boolean;
  /** 是否触发深呼吸 */
  deepBreath?: boolean;
}

/** 动作序列 */
export type ActionSequence = ActionStep[];

/** 动作池名称类型 */
export type ActionPoolName =
  | 'daily'
  | 'happy'
  | 'shy'
  | 'thinking'
  | 'surprised'
  | 'sleepy'
  | 'sad'
  | 'annoyed'
  | 'encourage'
  | 'smug'
  | 'dizzy'
  | 'playful'
  | 'dreamy';

/** 语气到动作池映射 */
export const TONE_TO_ACTION_POOL: Record<ToneType, ActionPoolName | null> = {
  cheerful: 'happy',
  shy: 'shy',
  annoyed: 'annoyed',
  sad: 'sad',
  curious: 'thinking',
  encourage: 'encourage',
  tired: 'sleepy',
  surprised: 'surprised',
  calm: 'dreamy',
  neutral: null,
};

/** 日常动作序列 */
export const DAILY_ACTIONS: ActionSequence[] = [
  // 左右张望
  [
    { type: 'setEyes', expression: 'lookLeft' },
    { type: 'setEyes', expression: 'lookRight', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
  ],
  // 好奇歪头
  [
    { type: 'setEyes', expression: 'curious' },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 左眼眨
  [
    { type: 'setEyes', expression: 'wink' },
    { type: 'setEyes', expression: 'normal', delay: 700 },
  ],
  // 右眼眨
  [
    { type: 'setEyes', expression: 'winkR' },
    { type: 'setEyes', expression: 'normal', delay: 700 },
  ],
  // 若有所思
  [
    { type: 'setEyes', expression: 'hmm' },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 星星眼
  [
    { type: 'setEyes', expression: 'sparkle' },
    { type: 'setEyes', expression: 'normal', delay: 500 },
  ],
  // 连续眨眼
  [
    { type: 'setEyes', expression: 'blink' },
    { type: 'setEyes', expression: 'normal', delay: 80 },
    { type: 'setEyes', expression: 'blink', delay: 250 },
    { type: 'setEyes', expression: 'normal', delay: 330 },
  ],
  // 左右快速看
  [
    { type: 'setEyes', expression: 'lookLeft' },
    { type: 'setEyes', expression: 'lookRight', delay: 200 },
    { type: 'setEyes', expression: 'lookLeft', delay: 400 },
    { type: 'setEyes', expression: 'lookRight', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 双眨确认
  [
    { type: 'setEyes', expression: 'blink' },
    { type: 'setEyes', expression: 'normal', delay: 80 },
    { type: 'setEyes', expression: 'blink', delay: 400 },
    { type: 'setEyes', expression: 'normal', delay: 480 },
  ],
  // 环顾四周
  [
    { type: 'setEyes', expression: 'lookLeft' },
    { type: 'setEyes', expression: 'lookUp', delay: 350 },
    { type: 'setEyes', expression: 'lookRight', delay: 700 },
    { type: 'setEyes', expression: 'lookDown', delay: 1050 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
  // 眯眼偷看
  [
    { type: 'setEyes', expression: 'squint' },
    { type: 'setEyes', expression: 'lookLeft', delay: 500 },
    { type: 'setEyes', expression: 'squint', delay: 900 },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
  ],
  // 抖一抖
  [
    { type: 'setScale', scale: 0.92 },
    { type: 'setScale', scale: 1.06, delay: 150 },
    { type: 'setScale', scale: 1, delay: 300 },
  ],
  // 偷瞄左边 → 假装没事
  [
    { type: 'setEyes', expression: 'peekL' },
    { type: 'setEyes', expression: 'blink', delay: 700 },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 偷瞄右边 → 心虚
  [
    { type: 'setEyes', expression: 'peekR' },
    { type: 'setEyes', expression: 'nervous', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
  ],
  // 发呆 → 回神
  [
    { type: 'setEyes', expression: 'blank' },
    { type: 'setEyes', expression: 'blink', delay: 1200 },
    { type: 'setEyes', expression: 'surprised', delay: 1300 },
    { type: 'setEyes', expression: 'normal', delay: 1600 },
  ],
  // 温柔微笑
  [
    { type: 'setEyes', expression: 'softSmile' },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
  ],
  // 专注看什么 → 好奇
  [
    { type: 'setEyes', expression: 'focus' },
    { type: 'setEyes', expression: 'curious', delay: 800 },
    { type: 'setEyes', expression: 'normal', delay: 1300 },
  ],
];

/** 开心动作序列 */
export const HAPPY_ACTIONS: ActionSequence[] = [
  // 开心弯眼
  [
    { type: 'setEyes', expression: 'happy' },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
  ],
  // 开心蹦跶
  [
    { type: 'setEyes', expression: 'superHappy' },
    { type: 'setScale', scale: 1.1 },
    { type: 'setScale', scale: 0.93, delay: 200 },
    { type: 'setEyes', expression: 'giggle' },
    { type: 'setScale', scale: 1.08, delay: 400 },
    { type: 'setScale', scale: 0.95, delay: 600 },
    { type: 'setEyes', expression: 'happy' },
    { type: 'setScale', scale: 1, delay: 800 },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
  ],
  // 咯咯笑
  [
    { type: 'setEyes', expression: 'giggle' },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 弹跳
  [
    { type: 'setEyes', expression: 'happy' },
    { type: 'setScale', scale: 0.9 },
    { type: 'setScale', scale: 1.12, delay: 150 },
    { type: 'setScale', scale: 0.93, delay: 350 },
    { type: 'setEyes', expression: 'giggle' },
    { type: 'setScale', scale: 1.05, delay: 500 },
    { type: 'setEyes', expression: 'normal' },
    { type: 'setScale', scale: 1, delay: 700 },
  ],
  // 得意脸
  [
    { type: 'setEyes', expression: 'smug' },
    { type: 'setEyes', expression: 'giggle', delay: 700 },
    { type: 'setEyes', expression: 'normal', delay: 1300 },
  ],
  // 爱心眼
  [
    { type: 'setEyes', expression: 'love' },
    { type: 'setBlush', blushColor: 'rgba(255,80,120,0.5)' },
    { type: 'setEyes', expression: 'superHappy', delay: 1000 },
    { type: 'setBlush', clearBlush: true },
    { type: 'setEyes', expression: 'normal', delay: 1500 },
  ],
  // 满足叹气
  [
    { type: 'setEyes', expression: 'content' },
    { type: 'setDeepBreath', deepBreath: true },
    { type: 'setEyes', expression: 'softSmile', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
  // 陶醉
  [
    { type: 'setEyes', expression: 'bliss' },
    { type: 'setBlush', blushColor: 'rgba(255,100,120,0.3)' },
    { type: 'setEyes', expression: 'content', delay: 1200 },
    { type: 'setBlush', clearBlush: true },
    { type: 'setEyes', expression: 'normal', delay: 1800 },
  ],
  // 受宠若惊 → 开心
  [
    { type: 'setEyes', expression: 'flattered' },
    { type: 'setEyes', expression: 'happy', delay: 500 },
    { type: 'setBlush', blushColor: 'rgba(255,90,110,0.35)' },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
    { type: 'setBlush', clearBlush: true },
  ],
];

/** 害羞动作序列 */
export const SHY_ACTIONS: ActionSequence[] = [
  // 害羞脸红
  [
    { type: 'setEyes', expression: 'happy' },
    { type: 'setBlush', blushColor: 'rgba(255,100,100,0.5)' },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
    { type: 'setBlush', clearBlush: true },
  ],
  // 眯眼害羞
  [
    { type: 'setEyes', expression: 'squint' },
    { type: 'setBlush', blushColor: 'rgba(255,100,100,0.4)' },
    { type: 'setEyes', expression: 'lookDown', delay: 400 },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
    { type: 'setBlush', clearBlush: true },
  ],
  // 半眨低头
  [
    { type: 'setEyes', expression: 'halfBlink' },
    { type: 'setEyes', expression: 'lookDown', delay: 300 },
    { type: 'setBlush', blushColor: 'rgba(255,120,100,0.35)' },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
    { type: 'setBlush', clearBlush: true },
  ],
  // 心虚偷看 → 脸红
  [
    { type: 'setEyes', expression: 'nervous' },
    { type: 'setEyes', expression: 'peekR', delay: 400 },
    { type: 'setBlush', blushColor: 'rgba(255,110,100,0.4)' },
    { type: 'setEyes', expression: 'blink', delay: 900 },
    { type: 'setEyes', expression: 'softSmile', delay: 1100 },
    { type: 'setBlush', clearBlush: true },
    { type: 'setEyes', expression: 'normal', delay: 1600 },
  ],
  // 受宠若惊 → 害羞低头
  [
    { type: 'setEyes', expression: 'flattered' },
    { type: 'setBlush', blushColor: 'rgba(255,90,100,0.5)' },
    { type: 'setEyes', expression: 'lookDown', delay: 500 },
    { type: 'setEyes', expression: 'softSmile', delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1600 },
    { type: 'setBlush', clearBlush: true },
  ],
];

/** 思考动作序列 */
export const THINKING_ACTIONS: ActionSequence[] = [
  // 若有所思
  [
    { type: 'setEyes', expression: 'thinking' },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 沉思链
  [
    { type: 'setEyes', expression: 'hmm' },
    { type: 'setEyes', expression: 'thinking', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 1100 },
  ],
  // 好奇歪头
  [
    { type: 'setEyes', expression: 'curious' },
    { type: 'setEyes', expression: 'hmm', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 1100 },
  ],
  // 仰望思考
  [
    { type: 'setEyes', expression: 'lookUp' },
    { type: 'setEyes', expression: 'thinking', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
  ],
  // 困惑灵感
  [
    { type: 'setEyes', expression: 'confused' },
    { type: 'setEyes', expression: 'thinking', delay: 600 },
    { type: 'setEyes', expression: 'sparkle', delay: 1100 },
    { type: 'setEyes', expression: 'normal', delay: 1500 },
  ],
  // 思考顿悟
  [
    { type: 'setEyes', expression: 'thinking' },
    { type: 'setEyes', expression: 'sparkle', delay: 800 },
    { type: 'setEyes', expression: 'giggle', delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 1700 },
  ],
  // 专注 → 困惑 → 顿悟
  [
    { type: 'setEyes', expression: 'focus' },
    { type: 'setEyes', expression: 'confused', delay: 800 },
    { type: 'setEyes', expression: 'sparkle', delay: 1300 },
    { type: 'setEyes', expression: 'happy', delay: 1700 },
    { type: 'setEyes', expression: 'normal', delay: 2100 },
  ],
  // 发呆白日梦 → 被拉回来
  [
    { type: 'setEyes', expression: 'daydream' },
    { type: 'setEyes', expression: 'blink', delay: 1500 },
    { type: 'setEyes', expression: 'surprised', delay: 1600 },
    { type: 'setEyes', expression: 'normal', delay: 1900 },
  ],
  // 担忧 → 思考 → 释然
  [
    { type: 'setEyes', expression: 'worried' },
    { type: 'setEyes', expression: 'thinking', delay: 600 },
    { type: 'setEyes', expression: 'softSmile', delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 1800 },
  ],
];

/** 惊讶动作序列 */
export const SURPRISED_ACTIONS: ActionSequence[] = [
  // 大惊
  [
    { type: 'setEyes', expression: 'surprised' },
    { type: 'setEyes', expression: 'normal', delay: 600 },
  ],
  // 大惊好奇
  [
    { type: 'setEyes', expression: 'wow' },
    { type: 'setEyes', expression: 'curious', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 1100 },
  ],
  // 看到好吃的
  [
    { type: 'setEyes', expression: 'wow' },
    { type: 'setEyes', expression: 'love', delay: 400 },
    { type: 'setEyes', expression: 'superHappy', delay: 800 },
    { type: 'setBlush', blushColor: 'rgba(255,100,100,0.4)' },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
    { type: 'setBlush', clearBlush: true },
  ],
  // 受宠若惊 → 陶醉
  [
    { type: 'setEyes', expression: 'flattered' },
    { type: 'setScale', scale: 1.05 },
    { type: 'setEyes', expression: 'bliss', delay: 600 },
    { type: 'setScale', scale: 1 },
    { type: 'setEyes', expression: 'happy', delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 1700 },
  ],
  // 惊讶 → 担忧 → 释然
  [
    { type: 'setEyes', expression: 'surprised' },
    { type: 'setEyes', expression: 'worried', delay: 400 },
    { type: 'setEyes', expression: 'softSmile', delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1500 },
  ],
];

/** 困倦动作序列 */
export const SLEEPY_ACTIONS: ActionSequence[] = [
  // 打盹惊醒
  [
    { type: 'setEyes', expression: 'drowsy' },
    { type: 'setEyes', expression: 'sleepy', delay: 400 },
    { type: 'setEyes', expression: 'surprised', delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1300 },
  ],
  // 懒洋洋慢眨
  [
    { type: 'setEyes', expression: 'halfBlink' },
    { type: 'setEyes', expression: 'sleepy', delay: 500 },
    { type: 'setEyes', expression: 'halfBlink', delay: 1200 },
    { type: 'setEyes', expression: 'drowsy', delay: 1700 },
    { type: 'setEyes', expression: 'normal', delay: 2200 },
  ],
  // 伸懒腰
  [
    { type: 'setEyes', expression: 'sleepy' },
    { type: 'setScale', scale: 1.08 },
    { type: 'setScale', scale: 1, delay: 1000 },
    { type: 'setEyes', expression: 'drowsy' },
    { type: 'setEyes', expression: 'surprised', delay: 1400 },
    { type: 'setEyes', expression: 'normal', delay: 1700 },
  ],
  // 犯困眨眼
  [
    { type: 'setEyes', expression: 'sleepy' },
    { type: 'setEyes', expression: 'blink', delay: 800 },
    { type: 'setEyes', expression: 'sleepy', delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 2000 },
  ],
  // 犯困白日梦
  [
    { type: 'setEyes', expression: 'drowsy' },
    { type: 'setEyes', expression: 'daydream', delay: 600 },
    { type: 'setEyes', expression: 'sleepy', delay: 1600 },
    { type: 'setEyes', expression: 'blink', delay: 2400 },
    { type: 'setEyes', expression: 'normal', delay: 2500 },
  ],
  // 瞌睡点头
  [
    { type: 'setEyes', expression: 'sleepy' },
    { type: 'setScale', scale: 0.95 },
    { type: 'setEyes', expression: 'blink', delay: 600 },
    { type: 'setScale', scale: 1.02 },
    { type: 'setEyes', expression: 'sleepy', delay: 1000 },
    { type: 'setScale', scale: 0.93 },
    { type: 'setEyes', expression: 'drowsy', delay: 1500 },
    { type: 'setScale', scale: 1 },
    { type: 'setEyes', expression: 'normal', delay: 2000 },
  ],
];

/** 伤心动作序列 */
export const SAD_ACTIONS: ActionSequence[] = [
  // 难过振作
  [
    { type: 'setEyes', expression: 'sad' },
    { type: 'setEyes', expression: 'drowsy', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
    { type: 'setEyes', expression: 'happy', delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 1900 },
  ],
  // 低头沉思
  [
    { type: 'setEyes', expression: 'sad' },
    { type: 'setEyes', expression: 'lookDown', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 1100 },
  ],
  // 困惑难过
  [
    { type: 'setEyes', expression: 'confused' },
    { type: 'setEyes', expression: 'sad', delay: 400 },
    { type: 'setEyes', expression: 'normal', delay: 1100 },
  ],
  // 担忧 → 叹气 → 振作
  [
    { type: 'setEyes', expression: 'worried' },
    { type: 'setDeepBreath', deepBreath: true },
    { type: 'setEyes', expression: 'sad', delay: 800 },
    { type: 'setEyes', expression: 'blink', delay: 1500 },
    { type: 'setEyes', expression: 'softSmile', delay: 1600 },
    { type: 'setEyes', expression: 'normal', delay: 2100 },
  ],
  // 嘟嘴 → 叹气
  [
    { type: 'setEyes', expression: 'pout' },
    { type: 'setDeepBreath', deepBreath: true },
    { type: 'setEyes', expression: 'lookDown', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
];

/** 生气动作序列 */
export const ANNOYED_ACTIONS: ActionSequence[] = [
  // 生气跺脚
  [
    { type: 'setEyes', expression: 'angry' },
    { type: 'setScale', scale: 1.05 },
    { type: 'setScale', scale: 0.95, delay: 200 },
    { type: 'setScale', scale: 1.05, delay: 400 },
    { type: 'setEyes', expression: 'hmm' },
    { type: 'setScale', scale: 1, delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 1000 },
  ],
  // 怒忍深呼吸
  [
    { type: 'setEyes', expression: 'angry' },
    { type: 'setEyes', expression: 'squint', delay: 500 },
    { type: 'setEyes', expression: 'blink', delay: 800 },
    { type: 'setScale', scale: 1.06 },
    { type: 'setScale', scale: 1, delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
  // 翻白眼
  [
    { type: 'setEyes', expression: 'lookUp' },
    { type: 'setEyes', expression: 'lookDown', delay: 300 },
    { type: 'setEyes', expression: 'blink', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 800 },
  ],
  // 摇头
  [
    { type: 'setEyes', expression: 'squint' },
    { type: 'setEyes', expression: 'lookLeft' },
    { type: 'setEyes', expression: 'lookRight', delay: 250 },
    { type: 'setEyes', expression: 'lookLeft', delay: 500 },
    { type: 'setEyes', expression: 'normal', delay: 750 },
  ],
  // 嘟嘴不满 → 摇头
  [
    { type: 'setEyes', expression: 'pout' },
    { type: 'setEyes', expression: 'lookLeft', delay: 500 },
    { type: 'setEyes', expression: 'lookRight', delay: 750 },
    { type: 'setEyes', expression: 'pout', delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
  // 狡黠侧目 → 生气
  [
    { type: 'setEyes', expression: 'sly' },
    { type: 'setEyes', expression: 'angry', delay: 600 },
    { type: 'setScale', scale: 1.04 },
    { type: 'setEyes', expression: 'squint' },
    { type: 'setScale', scale: 1, delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
];

/** 鼓励动作序列 */
export const ENCOURAGE_ACTIONS: ActionSequence[] = [
  // 闪亮放大
  [
    { type: 'setEyes', expression: 'sparkle' },
    { type: 'setScale', scale: 1.08 },
    { type: 'setEyes', expression: 'superHappy' },
    { type: 'setScale', scale: 1, delay: 400 },
    { type: 'setEyes', expression: 'normal', delay: 900 },
  ],
  // 开心递进
  [
    { type: 'setEyes', expression: 'happy' },
    { type: 'setEyes', expression: 'superHappy', delay: 300 },
    { type: 'setEyes', expression: 'giggle', delay: 700 },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
  ],
  // 专注 → 星星眼 → 满足
  [
    { type: 'setEyes', expression: 'focus' },
    { type: 'setEyes', expression: 'sparkle', delay: 500 },
    { type: 'setScale', scale: 1.06 },
    { type: 'setEyes', expression: 'content' },
    { type: 'setScale', scale: 1, delay: 900 },
    { type: 'setEyes', expression: 'normal', delay: 1400 },
  ],
];

/** 得意动作序列 */
export const SMUG_ACTIONS: ActionSequence[] = [
  // 傲娇闭眼
  [
    { type: 'setEyes', expression: 'blink' },
    { type: 'setEyes', expression: 'hmm', delay: 300 },
    { type: 'setEyes', expression: 'normal', delay: 900 },
  ],
  // 坏笑脸红
  [
    { type: 'setEyes', expression: 'smug' },
    { type: 'setBlush', blushColor: 'rgba(255,120,80,0.3)' },
    { type: 'setEyes', expression: 'giggle', delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 1200 },
    { type: 'setBlush', clearBlush: true },
  ],
  // 调皮 → 狡黠 → 得意
  [
    { type: 'setEyes', expression: 'mischief' },
    { type: 'setEyes', expression: 'sly', delay: 500 },
    { type: 'setEyes', expression: 'smug', delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1500 },
  ],
];

/** 头晕动作序列 */
export const DIZZY_ACTIONS: ActionSequence[] = [
  // 头晕
  [
    { type: 'setEyes', expression: 'dizzy' },
    { type: 'setScale', scale: 0.95 },
    { type: 'setScale', scale: 1.03, delay: 200 },
    { type: 'setScale', scale: 0.97, delay: 400 },
    { type: 'setEyes', expression: 'halfBlink' },
    { type: 'setScale', scale: 1, delay: 600 },
    { type: 'setEyes', expression: 'normal', delay: 900 },
  ],
  // 装死复活
  [
    { type: 'setEyes', expression: 'dead' },
    { type: 'setScale', scale: 0.85 },
    { type: 'setEyes', expression: 'blink', delay: 1500 },
    { type: 'setScale', scale: 0.9 },
    { type: 'setEyes', expression: 'surprised', delay: 1800 },
    { type: 'setScale', scale: 1 },
    { type: 'setEyes', expression: 'normal', delay: 2200 },
  ],
  // 交叉眼晕
  [
    { type: 'setEyes', expression: 'cross' },
    { type: 'setEyes', expression: 'dizzy', delay: 400 },
    { type: 'setEyes', expression: 'halfBlink', delay: 900 },
    { type: 'setEyes', expression: 'normal', delay: 1300 },
  ],
  // 呆滞 → 晕 → 恢复
  [
    { type: 'setEyes', expression: 'blank' },
    { type: 'setEyes', expression: 'dizzy', delay: 800 },
    { type: 'setScale', scale: 0.96 },
    { type: 'setEyes', expression: 'blink', delay: 1300 },
    { type: 'setScale', scale: 1 },
    { type: 'setEyes', expression: 'confused', delay: 1400 },
    { type: 'setEyes', expression: 'normal', delay: 1800 },
  ],
];

/** 调皮动作序列 */
export const PLAYFUL_ACTIONS: ActionSequence[] = [
  // 调皮挤眉弄眼
  [
    { type: 'setEyes', expression: 'mischief' },
    { type: 'setEyes', expression: 'wink', delay: 600 },
    { type: 'setEyes', expression: 'giggle', delay: 1000 },
    { type: 'setEyes', expression: 'normal', delay: 1500 },
  ],
  // 偷瞄 → 被发现 → 假装没事
  [
    { type: 'setEyes', expression: 'peekL' },
    { type: 'setEyes', expression: 'surprised', delay: 800 },
    { type: 'setEyes', expression: 'nervous', delay: 1100 },
    { type: 'setEyes', expression: 'blink', delay: 1400 },
    { type: 'setEyes', expression: 'normal', delay: 1500 },
  ],
  // 狡黠 → 调皮弹跳
  [
    { type: 'setEyes', expression: 'sly' },
    { type: 'setEyes', expression: 'mischief', delay: 500 },
    { type: 'setScale', scale: 1.08 },
    { type: 'setScale', scale: 0.94, delay: 700 },
    { type: 'setEyes', expression: 'giggle' },
    { type: 'setScale', scale: 1, delay: 900 },
    { type: 'setEyes', expression: 'normal', delay: 1300 },
  ],
  // 做鬼脸
  [
    { type: 'setEyes', expression: 'cross' },
    { type: 'setScale', scale: 0.9 },
    { type: 'setEyes', expression: 'mischief' },
    { type: 'setScale', scale: 1.05, delay: 400 },
    { type: 'setEyes', expression: 'giggle' },
    { type: 'setScale', scale: 1, delay: 700 },
    { type: 'setEyes', expression: 'normal', delay: 1100 },
  ],
];

/** 梦幻动作序列 */
export const DREAMY_ACTIONS: ActionSequence[] = [
  // 白日梦 → 微笑
  [
    { type: 'setEyes', expression: 'daydream' },
    { type: 'setEyes', expression: 'softSmile', delay: 1200 },
    { type: 'setEyes', expression: 'normal', delay: 2000 },
  ],
  // 发呆 → 深呼吸 → 惬意
  [
    { type: 'setEyes', expression: 'blank' },
    { type: 'setDeepBreath', deepBreath: true },
    { type: 'setEyes', expression: 'daydream', delay: 800 },
    { type: 'setEyes', expression: 'content', delay: 1800 },
    { type: 'setEyes', expression: 'normal', delay: 2400 },
  ],
  // 陶醉 → 满足
  [
    { type: 'setEyes', expression: 'bliss' },
    { type: 'setBlush', blushColor: 'rgba(255,120,130,0.25)' },
    { type: 'setEyes', expression: 'content', delay: 1500 },
    { type: 'setBlush', clearBlush: true },
    { type: 'setEyes', expression: 'normal', delay: 2200 },
  ],
  // 仰望 → 白日梦 → 温柔微笑
  [
    { type: 'setEyes', expression: 'lookUp' },
    { type: 'setEyes', expression: 'daydream', delay: 500 },
    { type: 'setEyes', expression: 'softSmile', delay: 1700 },
    { type: 'setEyes', expression: 'normal', delay: 2400 },
  ],
];

/** 动作池映射 */
export const ACTION_POOLS: Record<ActionPoolName, ActionSequence[]> = {
  daily: DAILY_ACTIONS,
  happy: HAPPY_ACTIONS,
  shy: SHY_ACTIONS,
  thinking: THINKING_ACTIONS,
  surprised: SURPRISED_ACTIONS,
  sleepy: SLEEPY_ACTIONS,
  sad: SAD_ACTIONS,
  annoyed: ANNOYED_ACTIONS,
  encourage: ENCOURAGE_ACTIONS,
  smug: SMUG_ACTIONS,
  dizzy: DIZZY_ACTIONS,
  playful: PLAYFUL_ACTIONS,
  dreamy: DREAMY_ACTIONS,
};

/** 获取随机动作序列 */
export const getRandomAction = (poolName: ActionPoolName): ActionSequence => {
  const pool = ACTION_POOLS[poolName];
  return pool[Math.floor(Math.random() * pool.length)];
};

/** 获取语气对应的动作池名称 */
export const getActionPoolByTone = (tone: ToneType): ActionPoolName | null => {
  return TONE_TO_ACTION_POOL[tone];
};
