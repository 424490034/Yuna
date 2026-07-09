import type { CSSProperties } from 'react';

/** 心情类型 */
export type MoodType =
  | 'offline'
  | 'idle'
  | 'happy'
  | 'talking'
  | 'thinking'
  | 'sleepy'
  | 'surprised'
  | 'sad'
  | 'angry'
  | 'fearful'
  | 'calm'
  | 'excited'
  | 'love'
  | 'focused';

/** 时间场景类型 */
export type TimeSceneType = 'morning' | 'noon' | 'afternoon' | 'evening' | 'latenight';

/** 语气类型 */
export type ToneType =
  | 'neutral'
  | 'cheerful'
  | 'shy'
  | 'annoyed'
  | 'sad'
  | 'curious'
  | 'encourage'
  | 'tired'
  | 'surprised'
  | 'calm';

/** 眼睛过渡速度类型 */
export type EyeSpeedType = 'snap' | 'fast' | 'normal' | 'smooth' | 'slow' | 'drift';

/** 眼睛状态 */
export interface EyeState {
  /** 宽度 */
  w: number;
  /** 高度 */
  h: number;
  /** 边框圆角 */
  br: string;
  /** X轴偏移 */
  tx: number;
  /** Y轴偏移 */
  ty: number;
  /** X轴缩放 */
  sx: number;
  /** Y轴缩放 */
  sy: number;
  /** 旋转角度 */
  rot: number;
}

/** 心情配置 */
export interface MoodConfig {
  /** 流体背景渐变 */
  fluid: string;
  /** 流体层1背景 */
  b1: string;
  /** 流体层2背景 */
  b2: string;
  /** 光晕效果 */
  glow: string;
  /** 眼睛表情名称 */
  eyes: string;
  /** 缩放比例 */
  scale: number;
  /** 弹跳强度 */
  bounce: number;
  /** 动画速度 */
  speed: string;
}

/** 表情函数类型 */
export type ExpressionFunction = () => void;

/** 表情配置映射 */
export type ExpressionMap = Record<string, ExpressionFunction>;

/** 动作池类型 */
export type ActionPool = (() => void)[];

/** 动作池映射 */
export type ActionPoolMap = Record<string, ActionPool>;

/** 时间场景权重映射 */
export type SceneWeightsMap = Record<TimeSceneType, Record<string, number>>;

/** 语气到动作池映射 */
export type ToneMapType = Record<ToneType, string | null>;

/** 流体球组件属性 */
export interface FluidOrbProps {
  /** 当前心情 */
  mood?: MoodType;
  /** 是否启用鼠标跟踪 */
  mouseTracking?: boolean;
  /** 是否启用深呼吸 */
  enableDeepBreath?: boolean;
  /** 是否显示气泡装饰 */
  showBubbles?: boolean;
  /** 是否启用待机微表情 */
  enableIdleExpression?: boolean;
  /** 点击回调 */
  onClick?: () => void;
  /** 双击回调 */
  onDoubleClick?: () => void;
  /** 三击回调 */
  onTripleClick?: () => void;
  /** 心情变化回调 */
  onMoodChange?: (mood: MoodType) => void;
  /** 鼠标进入回调 */
  onMouseEnter?: () => void;
  /** 鼠标离开回调 */
  onMouseLeave?: () => void;
  /** 拖动开始回调 */
  onDragStart?: (position: { x: number; y: number }) => void;
  /** 拖动中回调 */
  onDrag?: (position: { x: number; y: number }) => void;
  /** 拖动结束回调 */
  onDragEnd?: (position: { x: number; y: number }) => void;
  /** 语气检测回调 */
  onToneDetected?: (tone: ToneType) => void;
  /** 外部传入的语气状态 - 用于语气优先动作选择 */
  detectedTone?: ToneType;
  /** 庆祝动画触发器 - 值变化时触发 squish + 双倍粒子 */
  celebrateTrigger?: number;
  /** 自定义类名 */
  className?: string;
  /** 自定义样式 */
  style?: CSSProperties;
}

/** 眼睛组件属性 */
export interface EyesProps {
  /** 当前表情名称 */
  expression: string;
  /** 过渡速度 */
  speed?: EyeSpeedType;
  /** 鼠标跟踪偏移 */
  mouseOffset?: { dx: number; dy: number };
}

/** 腮红组件属性 */
export interface BlushProps {
  /** 是否显示 */
  visible: boolean;
  /** 颜色强度 */
  intensity?: 'light' | 'medium' | 'strong';
  /** 自定义颜色 */
  color?: string;
}

/** 气泡组件属性 */
export interface BubblesProps {
  /** 是否显示 */
  visible: boolean;
}

/** 粒子组件属性 */
export interface ParticlesProps {
  /** 是否显示 */
  visible: boolean;
  /** 粒子数量 */
  count?: number;
  /** 粒子颜色列表 */
  colors?: string[];
}

/** 流体内层组件属性 */
export interface FluidInnerProps {
  /** 流体背景 */
  background: string;
  /** 流体层1背景 */
  blob1Background: string;
  /** 流体层2背景 */
  blob2Background: string;
  /** 动画速度 */
  animationSpeed: string;
  /** 透明度 */
  opacity: number;
}

/** 玻璃外壳组件属性 */
export interface GlassShellProps {
  /** 光晕效果 */
  glow: string;
}

/** 动画状态 */
export interface AnimationState {
  /** 时间计数器 */
  t: number;
  /** 当前缩放 */
  curScale: number;
  /** 目标缩放 */
  targetScale: number;
  /** 弹跳强度 */
  breathExtra: number;
  /** 深呼吸相位 */
  deepBreathPhase: number;
  /** 微动作种子 */
  fidgetSeed: number;
  /** 是否正在弹跳 */
  squishing: boolean;
}

/** 互动状态 */
export interface InteractionState {
  /** 上次互动时间 */
  lastInteraction: number;
  /** 是否正在拖动 */
  isDragging: boolean;
  /** 点击计数 */
  clickCount: number;
  /** 是否启用鼠标跟踪 */
  mouseTracking: boolean;
}

/** 工具栏按钮类型 */
export type ToolbarButtonType = 'chat' | 'voice';

/** 模型信息（前端使用） */
export interface KKModelInfo {
  /** 模型ID */
  id: string;
  /** 模型短名 */
  shortName: string;
  /** 模型图标（2字母缩写） */
  icon: string;
  /** 模型颜色 */
  color: string;
  /** 服务商 */
  provider: string;
}

/** 模型切换结果（前端使用） */
export interface KKModelSwitchResult {
  /** 是否成功 */
  success: boolean;
  /** 模型信息 */
  model: KKModelInfo | null;
  /** 错误信息 */
  error: string | null;
}

/** 截图结果（前端使用） */
export interface KKScreenshotResult {
  /** 是否成功 */
  success: boolean;
  /** 文件路径 */
  filepath: string | null;
  /** 错误信息 */
  error: string | null;
}
