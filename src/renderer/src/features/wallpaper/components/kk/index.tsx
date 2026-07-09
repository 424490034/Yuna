/** 流体玻璃球组件导出 */
export { FluidOrb } from './components/FluidOrb';
export { KKOrb } from './components/KKOrb';
export { LyricsOverlay } from './components/LyricsOverlay';
export type { KKOrbProps } from './components/KKOrb';
export type {
  LyricsOverlayProps,
  LyricsOverlayRef,
  LyricsMessage,
  LyricsMessageType,
} from './components/LyricsOverlay';

/** aiKK Hooks 导出 */
export {
  useAikkListener,
  useAikkState,
  AIKK_IPC_CHANNELS,
  type AikkMessage,
  type AikkMoodChangeEvent,
  type AikkStatusChangeEvent,
  type AikkListenerCallbacks,
} from './hooks';

/** 类型导出 */
export type {
  FluidOrbProps,
  MoodType,
  TimeSceneType,
  ToneType,
  EyeState,
  EyeSpeedType,
  MoodConfig,
  AnimationState,
  InteractionState,
} from './types/types';

/** 配置导出 */
export {
  MOOD_CONFIG,
  getMoodConfig,
  normalizeMood,
  MOOD_ALIAS_MAP,
} from './consts/moodConfig';

export {
  EXPRESSION_CONFIG,
  getExpressionConfig,
  getEyeState,
  buildEyeTransition,
  EYE_SPEED,
  DEFAULT_EYE_STATE,
} from './consts/expressionConfig';

export {
  ACTION_POOLS,
  getRandomAction,
  getActionPoolByTone,
} from './consts/actionConfig';

export type { ActionPoolName, ActionSequence, ActionStep } from './consts/actionConfig';

export {
  SCENE_WEIGHTS,
  getWeightedActionPool,
} from './consts/sceneWeights';

/** 工具函数导出 */
export {
  getTimeScene,
  getTimeSceneName,
  TIME_SCENE_NAMES,
} from './utils/timeScene';

export {
  detectTone,
  getToneName,
  TONE_NAMES,
} from './utils/toneDetection';

export {
  calculateFloatPosition,
  calculateBreathScale,
  calculateFidget,
  calculateBounce,
  updateAnimationState,
  buildTransform,
  generateParticles,
  DEFAULT_PARTICLE_COLORS,
  calculateMouseTrackingOffset,
  getBoredomTime,
} from './utils/animationUtils';
