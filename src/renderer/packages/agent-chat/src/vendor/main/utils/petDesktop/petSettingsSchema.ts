/**
 * petSettingsSchema — 桌宠设置扩展结构定义与默认值。
 *
 * 多实例 pets / 物理引擎 physics / AI 双模型 ai / 事件刷新间隔等
 * 新一代配置的类型定义与默认值常量；归一化夹取逻辑拆分至
 * petSettingsSchemaNormalize.ts，并在此 re-export 保持既有导入路径不变。
 */

/** 宠物实例贴角位置 */
export type PetDisplayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** 宠物实例展示面（web=IDE 内; desktop=系统桌面; both=双端; none=隐藏） */
export type PetDisplayMode = 'web' | 'desktop' | 'both' | 'none';

/** 单个宠物实例配置 */
export interface PetInstanceConfig {
  /** 实例唯一 id */
  id: string;
  /** 实例展示名 */
  name: string;
  /** 素材包根目录 */
  packRoot: string;
  /** 尺寸（px） */
  size: number;
  /** 收支余额展示开关 */
  balanceEnabled: boolean;
  /** 轻语（whisper）开关 */
  whisperEnabled: boolean;
  /** 轻语周期（秒，可选；缺省回落全局 eventsRefreshSec.whisper） */
  whisperIntervalSec?: number;
  /** 工作状态展示开关 */
  workStatusEnabled: boolean;
  /** 固定位置开关 */
  fixedEnabled: boolean;
  /** 展示面 */
  display: PetDisplayMode;
  /** 贴角与边距；screenX/screenY 为用户拖拽后的绝对屏幕坐标（可选，优先于贴角） */
  position: {
    corner: PetDisplayCorner;
    marginX: number;
    marginY: number;
    screenX?: number;
    screenY?: number;
  };
  /** 轻语自定义提示词（可选；空=用默认提示词） */
  whisperPrompt?: string;
  /** 睡觉台词覆盖池（三层文案的实例级来源，优先级最高；缺省回落 pack 层/默认层） */
  sleepPhrases?: PetInstanceSleepPhrases;
}

/** 单实例睡觉台词覆盖池（梦话/被扰拒绝/愤怒唤醒；空数组视同未覆盖） */
export interface PetInstanceSleepPhrases {
  /** 梦话台词池覆盖 */
  sleepTalk?: string[];
  /** 被扰拒绝台词池覆盖（按打扰次数三层递进切片消费） */
  disturbed?: string[];
  /** 愤怒唤醒台词池覆盖 */
  angryWake?: string[];
}

/** 模型引用（provider 运行时 key + 模型 id） */
export interface PetModelRef {
  /** 提供商运行时 key */
  provider: string;
  /** 模型 id */
  model: string;
}

/** 物理引擎配置 */
export interface PetPhysicsConfig {
  /** 重力加速度（0-5000） */
  gravity: number;
  /** 反弹系数（0-1） */
  restitution: number;
  /** 地面摩擦 */
  groundFriction: number;
  /** 触顶反弹 */
  ceilingBounce: boolean;
  /** 抛掷力度系数 */
  throwPower: number;
  /** 多实例间碰撞 */
  petCollision: boolean;
  /** 拖拽弹簧跟随 */
  dragSpring: boolean;
}

/** AI 双模型与对话配置 */
export interface PetAiConfig {
  /** 轻语模型 */
  whisperModel: PetModelRef;
  /** 闲聊模型 */
  chatModel: PetModelRef;
  /** 轻语默认提示词 */
  whisperPromptDefault: string;
  /** 闲聊记忆轮数（0-200） */
  chatMemoryRounds: number;
  /** 闲聊允许发图 */
  chatImageEnabled: boolean;
  /** 轻语允许发图 */
  whisperImageEnabled: boolean;
  /** 闲聊驱动动画 */
  chatAnimationEnabled: boolean;
  /** 闲聊单轮图片上限（0=不限） */
  chatImageLimit: number;
}

/** 事件刷新间隔（秒） */
export interface PetEventsRefreshConfig {
  /** 余额刷新间隔 */
  balance: number;
  /** 轻语刷新间隔 */
  whisper: number;
  /** 梦话刷新间隔 */
  sleepTalk: number;
}

/** 默认首只宠物实例 */
export const DEFAULT_PET_INSTANCE: PetInstanceConfig = {
  id: 'main',
  name: '宠物',
  packRoot: 'main',
  size: 260,
  balanceEnabled: true,
  whisperEnabled: true,
  workStatusEnabled: true,
  fixedEnabled: true,
  display: 'both',
  position: { corner: 'top-right', marginX: 24, marginY: 100 },
};

/** 默认物理引擎参数 */
export const DEFAULT_PET_PHYSICS: PetPhysicsConfig = {
  gravity: 1400,
  restitution: 0.78,
  groundFriction: 2.5,
  ceilingBounce: true,
  throwPower: 1,
  petCollision: true,
  dragSpring: true,
};

/** 默认 AI 双模型配置 */
export const DEFAULT_PET_AI: PetAiConfig = {
  whisperModel: { provider: '', model: '' },
  chatModel: { provider: '', model: '' },
  whisperPromptDefault: '',
  chatMemoryRounds: 10,
  chatImageEnabled: true,
  whisperImageEnabled: true,
  chatAnimationEnabled: true,
  chatImageLimit: 20,
};

/** 默认事件刷新间隔（秒） */
export const DEFAULT_EVENTS_REFRESH: PetEventsRefreshConfig = {
  balance: 1800,
  whisper: 300,
  sleepTalk: 60,
};

// info 归一化夹取函数拆分至独立文件（单一职责）；re-export 保持既有导入路径不变
export * from './petSettingsSchemaNormalize';
