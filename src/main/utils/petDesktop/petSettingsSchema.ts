/**
 * petSettingsSchema — 桌宠设置扩展结构定义与归一化。
 *
 * 多实例 pets / 物理引擎 physics / AI 双模型 ai / 事件刷新间隔 / 界面字体等
 * 新一代配置的类型、默认值与逐字段夹取逻辑；供 petSettingsStore 读写时复用。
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
  /** 工作状态展示开关 */
  workStatusEnabled: boolean;
  /** 固定位置开关 */
  fixedEnabled: boolean;
  /** 展示面 */
  display: PetDisplayMode;
  /** 贴角与边距 */
  position: { corner: PetDisplayCorner; marginX: number; marginY: number };
  /** 轻语自定义提示词（可选；空=用默认提示词） */
  whisperPrompt?: string;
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
  chatImageEnabled: false,
  whisperImageEnabled: false,
  chatAnimationEnabled: true,
  chatImageLimit: 20,
};

/** 默认事件刷新间隔（秒） */
export const DEFAULT_EVENTS_REFRESH: PetEventsRefreshConfig = {
  balance: 1800,
  whisper: 300,
  sleepTalk: 60,
};

/** 夹取数值到区间（非法回退默认值） */
const clampNum = (value: unknown, min: number, max: number, fallback: number): number => {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, num));
};

/** 夹取整数到区间（非法回退默认值） */
const clampInt = (value: unknown, min: number, max: number, fallback: number): number =>
  Math.round(clampNum(value, min, max, fallback));

/** 归一化贴角（非法回退默认） */
const normalizeCorner = (value: unknown, fallback: PetDisplayCorner): PetDisplayCorner => {
  return value === 'top-left' || value === 'top-right' || value === 'bottom-left' || value === 'bottom-right'
    ? value
    : fallback;
};

/** 归一化展示面（非法回退 both） */
const normalizeDisplay = (value: unknown): PetDisplayMode => {
  return value === 'web' || value === 'desktop' || value === 'none' ? value : 'both';
};

/** 归一化宠物实例（非法字段回默认值） */
export const normalizePetInstance = (raw: unknown): PetInstanceConfig => {
  const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_PET_INSTANCE;
  /** 实例（逐字段夹取） */
  const instance: PetInstanceConfig = {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : d.id,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name : d.name,
    packRoot: typeof rec.packRoot === 'string' ? rec.packRoot : d.packRoot,
    size: clampInt(rec.size, 40, 400, d.size),
    balanceEnabled: rec.balanceEnabled !== false,
    whisperEnabled: rec.whisperEnabled !== false,
    workStatusEnabled: rec.workStatusEnabled !== false,
    fixedEnabled: rec.fixedEnabled !== false,
    display: normalizeDisplay(rec.display),
    position: {
      corner: normalizeCorner(
        (rec.position as Record<string, unknown> | undefined)?.corner,
        d.position.corner,
      ),
      marginX: clampInt(
        (rec.position as Record<string, unknown> | undefined)?.marginX,
        0,
        2000,
        d.position.marginX,
      ),
      marginY: clampInt(
        (rec.position as Record<string, unknown> | undefined)?.marginY,
        0,
        2000,
        d.position.marginY,
      ),
    },
  };
  // info 轻语自定义提示词（非空字符串才写入）
  if (typeof rec.whisperPrompt === 'string' && rec.whisperPrompt.trim()) {
    instance.whisperPrompt = rec.whisperPrompt;
  }
  return instance;
};

/** 归一化宠物实例列表（非数组回退默认单实例） */
export const normalizePets = (raw: unknown): PetInstanceConfig[] => {
  if (!Array.isArray(raw)) {
    return [DEFAULT_PET_INSTANCE];
  }
  return raw.map((item) => normalizePetInstance(item));
};

/** 归一化模型引用（非法字段回退基准值） */
const normalizeModelRef = (raw: unknown, base: PetModelRef): PetModelRef => {
  const rec = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    provider: typeof rec.provider === 'string' ? rec.provider : base.provider,
    model: typeof rec.model === 'string' ? rec.model : base.model,
  };
};

/** 读取对象字段（raw 非对象时返回空对象） */
const readRec = (raw: unknown, base: Record<string, unknown>): Record<string, unknown> => ({
  ...base,
  ...(typeof raw === 'object' && raw !== null ? raw : {}),
});

/** 归一化物理引擎配置（base 为当前值，未提交字段保持 base） */
export const normalizePhysics = (raw: unknown, base: PetPhysicsConfig = DEFAULT_PET_PHYSICS): PetPhysicsConfig => {
  const rec = readRec(raw, base as unknown as Record<string, unknown>);
  return {
    gravity: clampNum(rec.gravity, 0, 5000, DEFAULT_PET_PHYSICS.gravity),
    restitution: clampNum(rec.restitution, 0, 1, DEFAULT_PET_PHYSICS.restitution),
    groundFriction: clampNum(rec.groundFriction, 0, 100, DEFAULT_PET_PHYSICS.groundFriction),
    ceilingBounce: rec.ceilingBounce !== false,
    throwPower: clampNum(rec.throwPower, 0, 10, DEFAULT_PET_PHYSICS.throwPower),
    petCollision: rec.petCollision !== false,
    dragSpring: rec.dragSpring !== false,
  };
};

/** 归一化 AI 双模型配置（base 为当前值，未提交字段保持 base） */
export const normalizeAi = (raw: unknown, base: PetAiConfig = DEFAULT_PET_AI): PetAiConfig => {
  const rec = readRec(raw, base as unknown as Record<string, unknown>);
  return {
    whisperModel: normalizeModelRef(rec.whisperModel, base.whisperModel),
    chatModel: normalizeModelRef(rec.chatModel, base.chatModel),
    whisperPromptDefault: typeof rec.whisperPromptDefault === 'string' ? rec.whisperPromptDefault : base.whisperPromptDefault,
    chatMemoryRounds: clampInt(rec.chatMemoryRounds, 0, 200, DEFAULT_PET_AI.chatMemoryRounds),
    chatImageEnabled: rec.chatImageEnabled === true,
    whisperImageEnabled: rec.whisperImageEnabled === true,
    chatAnimationEnabled: rec.chatAnimationEnabled !== false,
    chatImageLimit: clampInt(rec.chatImageLimit, 0, 999, DEFAULT_PET_AI.chatImageLimit),
  };
};

/** 归一化事件刷新间隔（5-86400 秒） */
export const normalizeEventsRefreshSec = (
  raw: unknown,
  base: PetEventsRefreshConfig = DEFAULT_EVENTS_REFRESH,
): PetEventsRefreshConfig => {
  const rec = readRec(raw, base as unknown as Record<string, unknown>);
  /** 区间（5 秒到 1 天） */
  const min = 5;
  const max = 86400;
  return {
    balance: clampInt(rec.balance, min, max, DEFAULT_EVENTS_REFRESH.balance),
    whisper: clampInt(rec.whisper, min, max, DEFAULT_EVENTS_REFRESH.whisper),
    sleepTalk: clampInt(rec.sleepTalk, min, max, DEFAULT_EVENTS_REFRESH.sleepTalk),
  };
};

/** 归一化环境城市（非字符串回退基准值） */
export const normalizeEnvironmentCity = (raw: unknown, base = ''): string => {
  return typeof raw === 'string' ? raw.trim() : base;
};
