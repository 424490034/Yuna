import type { MoodConfig, MoodType } from '../types/types';

/** 14种心情配色配置 */
export const MOOD_CONFIG: Record<MoodType, MoodConfig> = {
  /** 离线状态 - 灰色 */
  offline: {
    fluid: 'linear-gradient(135deg,#ccc,#ddd)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(160,160,160,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(180,180,180,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(200,200,200,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(140,140,140,0.3),transparent 35%)',
    glow: '0 0 20px rgba(160,160,160,0.15), 0 0 40px rgba(160,160,160,0.05)',
    eyes: 'sleepy',
    scale: 0.93,
    bounce: 0,
    speed: '20s',
  },
  /** 待机状态 - 粉红色 */
  idle: {
    fluid: 'linear-gradient(135deg,#ffb3b3,#fed6e3)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(235,87,87,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(255,154,108,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(255,200,150,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(220,60,60,0.3),transparent 35%)',
    glow: '0 0 40px rgba(255,107,74,0.25), 0 0 80px rgba(255,107,74,0.1)',
    eyes: 'normal',
    scale: 1,
    bounce: 0,
    speed: '8s',
  },
  /** 开心 - 暖橙色 */
  happy: {
    fluid: 'linear-gradient(135deg,#ffe0b2,#fff3e0)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(255,193,7,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(255,152,0,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(255,235,59,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(255,183,77,0.3),transparent 35%)',
    glow: '0 0 40px rgba(255,193,7,0.3), 0 0 80px rgba(255,152,0,0.15)',
    eyes: 'happy',
    scale: 1.05,
    bounce: 0.02,
    speed: '5s',
  },
  /** 说话中 - 粉红色 */
  talking: {
    fluid: 'linear-gradient(135deg,#f8bbd0,#fce4ec)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(233,30,99,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(255,105,180,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(255,182,193,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(219,68,85,0.3),transparent 35%)',
    glow: '0 0 40px rgba(255,105,180,0.3), 0 0 80px rgba(233,30,99,0.15)',
    eyes: 'talking',
    scale: 1,
    bounce: 0.015,
    speed: '4s',
  },
  /** 思考中 - 紫色 */
  thinking: {
    fluid: 'linear-gradient(135deg,#d1c4e9,#ede7f6)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(103,58,183,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(123,104,238,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(179,157,219,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(94,53,177,0.3),transparent 35%)',
    glow: '0 0 40px rgba(123,104,238,0.3), 0 0 80px rgba(103,58,183,0.15)',
    eyes: 'thinking',
    scale: 1,
    bounce: 0,
    speed: '12s',
  },
  /** 困倦 - 淡紫色 */
  sleepy: {
    fluid: 'linear-gradient(135deg,#e8d5e0,#f0e6ef)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(186,147,170,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(200,170,190,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(220,200,215,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(170,130,160,0.3),transparent 35%)',
    glow: '0 0 30px rgba(186,147,170,0.2), 0 0 60px rgba(186,147,170,0.08)',
    eyes: 'sleepy',
    scale: 0.97,
    bounce: 0,
    speed: '16s',
  },
  /** 惊讶 - 金黄色 */
  surprised: {
    fluid: 'linear-gradient(135deg,#fff9c4,#fff3e0)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(255,215,0,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(255,165,0,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(255,235,59,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(255,87,34,0.3),transparent 35%)',
    glow: '0 0 50px rgba(255,215,0,0.35), 0 0 100px rgba(255,165,0,0.15)',
    eyes: 'surprised',
    scale: 1.06,
    bounce: 0,
    speed: '6s',
  },
  /** 伤心 - 天蓝色 */
  sad: {
    fluid: 'linear-gradient(135deg,#90caf9,#bbdefb)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(30,136,229,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(66,165,245,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(144,202,249,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(21,101,192,0.3),transparent 35%)',
    glow: '0 0 40px rgba(66,165,245,0.3), 0 0 80px rgba(30,136,229,0.15)',
    eyes: 'sad',
    scale: 0.96,
    bounce: 0,
    speed: '14s',
  },
  /** 生气 - 火红色 */
  angry: {
    fluid: 'linear-gradient(135deg,#ef5350,#e53935)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(211,47,47,0.9),transparent 40%),radial-gradient(circle at 70% 65%,rgba(244,67,54,0.85),transparent 40%)',
    b2: 'radial-gradient(circle at 50% 50%,rgba(255,82,82,0.45),transparent 35%),radial-gradient(circle at 35% 70%,rgba(183,28,28,0.35),transparent 35%)',
    glow: '0 0 50px rgba(244,67,54,0.4), 0 0 100px rgba(211,47,47,0.2)',
    eyes: 'angry',
    scale: 1.04,
    bounce: 0.01,
    speed: '3s',
  },
  /** 恐惧 - 紫色 */
  fearful: {
    fluid: 'linear-gradient(135deg,#ce93d8,#e1bee7)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(156,39,176,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(186,104,200,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(206,147,216,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(123,31,162,0.3),transparent 35%)',
    glow: '0 0 40px rgba(156,39,176,0.3), 0 0 80px rgba(123,31,162,0.15)',
    eyes: 'nervous',
    scale: 0.97,
    bounce: 0,
    speed: '5s',
  },
  /** 平静 - 青绿色 */
  calm: {
    fluid: 'linear-gradient(135deg,#b2dfdb,#e0f2f1)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(77,182,172,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(128,203,196,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(178,223,219,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(0,137,123,0.3),transparent 35%)',
    glow: '0 0 40px rgba(77,182,172,0.25), 0 0 80px rgba(0,137,123,0.1)',
    eyes: 'softSmile',
    scale: 1,
    bounce: 0,
    speed: '10s',
  },
  /** 兴奋 - 粉红色 */
  excited: {
    fluid: 'linear-gradient(135deg,#f48fb1,#f8bbd0)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(233,30,99,0.9),transparent 40%),radial-gradient(circle at 70% 65%,rgba(255,64,129,0.85),transparent 40%)',
    b2: 'radial-gradient(circle at 50% 50%,rgba(248,187,208,0.45),transparent 35%),radial-gradient(circle at 35% 70%,rgba(194,24,91,0.35),transparent 35%)',
    glow: '0 0 55px rgba(233,30,99,0.4), 0 0 110px rgba(255,64,129,0.2)',
    eyes: 'superHappy',
    scale: 1.08,
    bounce: 0.025,
    speed: '3s',
  },
  /** 爱心 - 红色 */
  love: {
    fluid: 'linear-gradient(135deg,#ff8a80,#ffcdd2)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(229,57,53,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(255,82,82,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 50% 50%,rgba(255,138,128,0.45),transparent 35%),radial-gradient(circle at 35% 70%,rgba(198,40,40,0.3),transparent 35%)',
    glow: '0 0 45px rgba(229,57,53,0.35), 0 0 90px rgba(255,82,82,0.15)',
    eyes: 'love',
    scale: 1.05,
    bounce: 0.015,
    speed: '6s',
  },
  /** 专注 - 青色 */
  focused: {
    fluid: 'linear-gradient(135deg,#80deea,#b2ebf2)',
    b1: 'radial-gradient(circle at 30% 30%,rgba(0,151,167,0.85),transparent 40%),radial-gradient(circle at 70% 65%,rgba(38,166,154,0.8),transparent 40%)',
    b2: 'radial-gradient(circle at 60% 30%,rgba(128,222,234,0.4),transparent 35%),radial-gradient(circle at 35% 70%,rgba(0,131,143,0.3),transparent 35%)',
    glow: '0 0 40px rgba(0,151,167,0.3), 0 0 80px rgba(38,166,154,0.15)',
    eyes: 'focus',
    scale: 1.02,
    bounce: 0,
    speed: '10s',
  },
};

/** 心情名称映射 */
export const MOOD_ALIAS_MAP: Record<string, MoodType> = {
  normal: 'idle',
  busy: 'talking',
  excited: 'happy',
};

/** 获取心情配置 */
export const getMoodConfig = (mood: MoodType): MoodConfig => {
  return MOOD_CONFIG[mood] || MOOD_CONFIG.idle;
};

/** 规范化心情名称 */
export const normalizeMood = (mood: string): MoodType => {
  const normalized = MOOD_ALIAS_MAP[mood] || mood;
  return normalized in MOOD_CONFIG ? (normalized as MoodType) : 'idle';
};
