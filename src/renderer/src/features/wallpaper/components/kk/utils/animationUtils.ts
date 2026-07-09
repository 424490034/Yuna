import type { AnimationState } from '../types/types';

/** 默认动画状态 */
export const DEFAULT_ANIMATION_STATE: AnimationState = {
  t: 0,
  curScale: 1,
  targetScale: 1,
  breathExtra: 0,
  deepBreathPhase: 0,
  fidgetSeed: Math.random() * 100,
  squishing: false,
};

/** 计算浮动位置 */
export const calculateFloatPosition = (t: number): { floatY: number; floatR: number } => {
  const floatY = Math.sin(t * 1.3) * 3.5 + Math.sin(t * 0.67) * 2 + Math.sin(t * 2.3) * 0.6;
  const floatR = Math.sin(t * 0.9) * 0.3 + Math.sin(t * 0.37) * 0.2;
  return { floatY, floatR };
};

/** 计算呼吸缩放 */
export const calculateBreathScale = (t: number, deepBreathPhase: number): number => {
  let breathScale = 1 + Math.sin(t * 2) * 0.01 + Math.sin(t * 0.8) * 0.005;

  if (deepBreathPhase > 0) {
    breathScale += Math.sin(deepBreathPhase) * 0.025;
  }

  return breathScale;
};

/** 计算微动作偏移 */
export const calculateFidget = (t: number, fidgetSeed: number): { fidgetX: number; fidgetR: number } => {
  const fidgetX = Math.sin(t * 0.23 + fidgetSeed) * 0.6;
  const fidgetR = Math.sin(t * 0.17 + fidgetSeed * 2) * 0.12;
  return { fidgetX, fidgetR };
};

/** 计算弹跳 */
export const calculateBounce = (t: number, breathExtra: number): number => {
  return breathExtra > 0 ? Math.sin(t * 12) * breathExtra : 0;
};

/** 更新动画状态 */
export const updateAnimationState = (state: AnimationState): AnimationState => {
  const newState = { ...state };
  newState.t += 0.016;
  newState.curScale += (newState.targetScale - newState.curScale) * 0.08;

  if (newState.deepBreathPhase > 0) {
    newState.deepBreathPhase += 0.04;
    if (newState.deepBreathPhase > Math.PI) {
      newState.deepBreathPhase = 0;
    }
  }

  return newState;
};

/** 构建变换字符串 */
export const buildTransform = (
  fidgetX: number,
  floatY: number,
  floatR: number,
  fidgetR: number,
  scale: number,
  bounce: number
): string => {
  return `translateX(${fidgetX}px) translateY(${floatY + bounce}px) rotate(${floatR + fidgetR}deg) scale(${scale})`;
};

/** 生成随机粒子 */
export const generateParticles = (
  count: number,
  colors: string[]
): Array<{ x: number; y: number; size: number; color: string; angle: number; distance: number }> => {
  const particles = [];

  for (let i = 0; i < count; i++) {
    const size = 2 + Math.random() * 3;
    const angle = (Math.PI * 2 / count) * i + Math.random() * 0.4;
    const distance = 15 + Math.random() * 25;
    const color = colors[Math.floor(Math.random() * colors.length)];

    particles.push({
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      size,
      color,
      angle,
      distance,
    });
  }

  return particles;
};

/** 默认粒子颜色 */
export const DEFAULT_PARTICLE_COLORS = [
  '#ff6b6b',
  '#ffa07a',
  '#ffb347',
  '#ff69b4',
  '#fff',
  '#ffd700',
];

/** 计算鼠标跟踪偏移 */
export const calculateMouseTrackingOffset = (
  mouseX: number,
  mouseY: number,
  petCenterX: number,
  petCenterY: number,
  windowWidth: number,
  windowHeight: number
): { dx: number; dy: number } => {
  const dx = Math.max(-2, Math.min(2, (mouseX - petCenterX) / windowWidth * 6));
  const dy = Math.max(-2, Math.min(2, (mouseY - petCenterY) / windowHeight * 6));
  return { dx, dy };
};

/** 检查是否应该触发深呼吸 */
export const shouldTriggerDeepBreath = (currentMood: string): boolean => {
  if (currentMood === 'talking' || currentMood === 'thinking') {
    return false;
  }
  return Math.random() < 0.5;
};

/** 计算眨眼间隔 */
export const calculateBlinkInterval = (): number => {
  const base = Math.random() < 0.2 ? 800 + Math.random() * 1500 : 2500 + Math.random() * 5000;
  return base;
};

/** 计算待机微表情间隔 */
export const calculateIdleExpressionInterval = (): number => {
  return 4000;
};

/** 计算眼神游走间隔 */
export const calculateEyeWanderInterval = (): number => {
  return 5000;
};

/** 计算无聊触发时间 */
export const getBoredomTime = (idleTimeSeconds: number): 'none' | 'mild' | 'severe' => {
  if (idleTimeSeconds > 180) {
    return 'severe';
  }
  if (idleTimeSeconds > 60) {
    return 'mild';
  }
  return 'none';
};
