import type { EyeState, EyeSpeedType } from '../types/types';

/** 眼睛过渡速度配置 */
export const EYE_SPEED: Record<EyeSpeedType, string> = {
  /** 瞬切（用于眨眼闭合瞬间） */
  snap: '0s',
  /** 快速（眨眼睁开） */
  fast: '0.08s',
  /** 常规 */
  normal: '0.18s',
  /** 平滑（情绪过渡） */
  smooth: '0.3s',
  /** 慢（白日梦、发呆） */
  slow: '0.45s',
  /** 极慢（眼神缓慢飘移） */
  drift: '0.6s',
};

/** 默认眼睛状态 */
export const DEFAULT_EYE_STATE: EyeState = {
  w: 11,
  h: 19,
  br: '6px',
  tx: 0,
  ty: 0,
  sx: 1,
  sy: 1,
  rot: 0,
};

/** 表情配置类型 */
export interface ExpressionConfig {
  /** 左眼状态 */
  left: Partial<EyeState>;
  /** 右眼状态（可选，默认与左眼相同） */
  right?: Partial<EyeState>;
  /** 过渡速度 */
  speed?: EyeSpeedType;
}

/** 38种表情配置 */
export const EXPRESSION_CONFIG: Record<string, ExpressionConfig> = {
  // --- normal 速度 (0.18s, 默认) ---
  normal: { left: { w: 11, h: 19, br: '6px' } },
  lookLeft: { left: { w: 11, h: 19, br: '6px', tx: -4 } },
  lookRight: { left: { w: 11, h: 19, br: '6px', tx: 4 } },
  lookUp: { left: { w: 11, h: 19, br: '6px', ty: -5 } },
  lookDown: { left: { w: 11, h: 15, br: '6px', ty: 4 } },
  squint: { left: { w: 12, h: 6, br: '4px', ty: 1 } },
  talking: { left: { w: 10, h: 17, br: '5px' } },
  talkBig: { left: { w: 12, h: 20, br: '6px' } },

  // --- snap 速度 (0s, 瞬间) ---
  blink: { left: { w: 12, h: 3, br: '3px' }, speed: 'snap' },

  // --- fast 速度 (0.08s, 快速反应) ---
  halfBlink: { left: { w: 11, h: 10, br: '5px' }, speed: 'fast' },
  surprised: { left: { w: 13, h: 21, br: '7px' }, speed: 'fast' },
  wow: { left: { w: 16, h: 16, br: '8px' }, speed: 'fast' },
  sparkle: { left: { w: 12, h: 12, br: '3px', rot: 45 }, speed: 'fast' },
  wink: {
    left: { w: 13, h: 7, br: '7px 7px 3px 3px', ty: 1 },
    right: { w: 11, h: 19, br: '6px' },
    speed: 'fast',
  },
  winkR: {
    left: { w: 11, h: 19, br: '6px' },
    right: { w: 13, h: 7, br: '7px 7px 3px 3px', ty: 1 },
    speed: 'fast',
  },
  dizzy: {
    left: { w: 10, h: 10, br: '5px', rot: 25, tx: -2 },
    right: { w: 10, h: 10, br: '5px', rot: -25, tx: 2 },
    speed: 'fast',
  },
  cross: {
    left: { w: 10, h: 3, br: '2px', rot: 30 },
    right: { w: 10, h: 3, br: '2px', rot: -30 },
    speed: 'fast',
  },
  flattered: { left: { w: 14, h: 20, br: '7px', sy: 1.05 }, speed: 'fast' },
  nervous: { left: { w: 9, h: 14, br: '5px', ty: 1, sx: 0.9 }, speed: 'fast' },

  // --- smooth 速度 (0.3s, 情绪过渡) ---
  happy: { left: { w: 13, h: 7, br: '7px 7px 3px 3px', ty: 1 }, speed: 'smooth' },
  superHappy: { left: { w: 15, h: 5, br: '8px 8px 3px 3px', ty: 1, sx: 1.1 }, speed: 'smooth' },
  giggle: {
    left: { w: 13, h: 7, br: '7px 7px 3px 3px', ty: 1, rot: -8 },
    right: { w: 13, h: 7, br: '7px 7px 3px 3px', ty: 1, rot: 8 },
    speed: 'smooth',
  },
  curious: {
    left: { w: 9, h: 16, br: '5px', ty: -1 },
    right: { w: 13, h: 21, br: '7px', ty: -1 },
    speed: 'smooth',
  },
  thinking: { left: { w: 10, h: 17, br: '5px', ty: -3 }, speed: 'smooth' },
  hmm: {
    left: { w: 11, h: 16, br: '5px', ty: -1, rot: 8 },
    right: { w: 9, h: 13, br: '5px', ty: 0, rot: -8 },
    speed: 'smooth',
  },
  sad: { left: { w: 10, h: 16, br: '5px', ty: 3, sy: 0.9 }, speed: 'smooth' },
  angry: {
    left: { w: 12, h: 14, br: '3px 6px 6px 3px', ty: -2, rot: -12 },
    right: { w: 12, h: 14, br: '6px 3px 3px 6px', ty: -2, rot: 12 },
    speed: 'smooth',
  },
  love: { left: { w: 14, h: 13, br: '7px 1px 7px 1px', rot: 45, sx: 1.1 }, speed: 'smooth' },
  smug: {
    left: { w: 11, h: 7, br: '6px 6px 3px 3px', ty: 1 },
    right: { w: 9, h: 15, br: '5px', tx: 3 },
    speed: 'smooth',
  },
  confused: {
    left: { w: 11, h: 19, br: '6px', ty: -2 },
    right: { w: 9, h: 12, br: '5px', ty: 2, rot: 15 },
    speed: 'smooth',
  },
  softSmile: { left: { w: 12, h: 9, br: '6px 6px 3px 3px', ty: 1 }, speed: 'smooth' },
  focus: { left: { w: 9, h: 18, br: '4px', ty: -1 }, speed: 'smooth' },
  pout: { left: { w: 10, h: 11, br: '5px', ty: 2, sy: 0.85 }, speed: 'smooth' },
  peekL: {
    left: { w: 11, h: 6, br: '4px', ty: 1 },
    right: { w: 10, h: 17, br: '5px', tx: -3 },
    speed: 'smooth',
  },
  peekR: {
    left: { w: 10, h: 17, br: '5px', tx: 3 },
    right: { w: 11, h: 6, br: '4px', ty: 1 },
    speed: 'smooth',
  },
  mischief: {
    left: { w: 13, h: 14, br: '7px', rot: -5, ty: -1 },
    right: { w: 9, h: 10, br: '5px', rot: 10, ty: 1 },
    speed: 'smooth',
  },
  worried: {
    left: { w: 11, h: 16, br: '5px', ty: 1, rot: 5 },
    right: { w: 11, h: 16, br: '5px', ty: 1, rot: -5 },
    speed: 'smooth',
  },
  sly: {
    left: { w: 10, h: 14, br: '5px', tx: 3, rot: -6 },
    right: { w: 12, h: 8, br: '6px 6px 3px 3px', tx: 3, ty: 1 },
    speed: 'smooth',
  },

  // --- slow 速度 (0.45s, 慵懒渐变) ---
  sleepy: { left: { w: 12, h: 4, br: '4px', ty: 2 }, speed: 'slow' },
  drowsy: { left: { w: 11, h: 10, br: '5px', ty: 1 }, speed: 'slow' },
  dead: { left: { w: 10, h: 3, br: '2px', ty: 3 }, speed: 'slow' },
  content: { left: { w: 13, h: 8, br: '7px 7px 4px 4px', ty: 0, sx: 1.05 }, speed: 'slow' },
  bliss: { left: { w: 14, h: 5, br: '7px 7px 2px 2px', ty: 1, sx: 1.1 }, speed: 'slow' },

  // --- drift 速度 (0.6s, 缓慢失焦) ---
  daydream: { left: { w: 13, h: 20, br: '7px', ty: -3, sx: 0.95 }, speed: 'drift' },
  blank: { left: { w: 8, h: 15, br: '4px' }, speed: 'drift' },
};

/** 获取表情配置 */
export const getExpressionConfig = (name: string): ExpressionConfig => {
  return EXPRESSION_CONFIG[name] || EXPRESSION_CONFIG.normal;
};

/** 获取眼睛状态 */
export const getEyeState = (config: ExpressionConfig): { left: EyeState; right: EyeState } => {
  const left: EyeState = { ...DEFAULT_EYE_STATE, ...config.left };
  const right: EyeState = { ...DEFAULT_EYE_STATE, ...(config.right || config.left) };
  return { left, right };
};

/** 获取过渡速度 */
export const getTransitionSpeed = (speed?: EyeSpeedType): string => {
  return speed ? EYE_SPEED[speed] : EYE_SPEED.normal;
};

/** 获取过渡缓动函数 */
export const getTransitionEasing = (speed?: EyeSpeedType): string => {
  if (speed === 'snap' || speed === 'fast') {
    return 'linear';
  }
  if (speed === 'slow' || speed === 'drift') {
    return 'cubic-bezier(0.4, 0, 0.2, 1)';
  }
  return 'cubic-bezier(0.25, 1, 0.5, 1)';
};

/** 构建眼睛过渡样式 */
export const buildEyeTransition = (speed?: EyeSpeedType): string => {
  const dur = getTransitionSpeed(speed);
  const ease = getTransitionEasing(speed);
  return `width ${dur} ${ease}, height ${dur} ${ease}, border-radius ${dur} ${ease}, transform ${dur} ${ease}`;
};
