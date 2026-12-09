/**
 * petSettingsSchemaNormalize — 桌宠扩展配置的逐字段归一化与夹取。
 *
 * pets / physics / ai / eventsRefreshSec 等结构的非法字段回退默认值；
 * 依赖 petSettingsSchema 的类型与默认值常量，经 schema 模块 re-export 暴露。
 */
import type {
  PetAiConfig,
  PetDisplayCorner,
  PetDisplayMode,
  PetEventsRefreshConfig,
  PetInstanceConfig,
  PetInstanceSleepPhrases,
  PetModelRef,
  PetPhysicsConfig,
} from './petSettingsSchema';
import {
  DEFAULT_EVENTS_REFRESH,
  DEFAULT_PET_AI,
  DEFAULT_PET_INSTANCE,
  DEFAULT_PET_PHYSICS,
} from './petSettingsSchema';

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
  // info 用户拖拽保存的绝对屏幕坐标（有限数值才保留；缺失时回退贴角）
  const rawPosition = rec.position as Record<string, unknown> | undefined;
  const rawScreenX = rawPosition?.screenX;
  const rawScreenY = rawPosition?.screenY;
  if (
    typeof rawScreenX === 'number' &&
    Number.isFinite(rawScreenX) &&
    typeof rawScreenY === 'number' &&
    Number.isFinite(rawScreenY)
  ) {
    instance.position.screenX = Math.round(rawScreenX);
    instance.position.screenY = Math.round(rawScreenY);
  }
  // info 轻语自定义提示词（非空字符串才写入）
  if (typeof rec.whisperPrompt === 'string' && rec.whisperPrompt.trim()) {
    instance.whisperPrompt = rec.whisperPrompt;
  }
  // info 轻语周期覆盖（有限数值才写入并夹取到 5 秒—1 天；缺省沿用全局周期）
  if (typeof rec.whisperIntervalSec === 'number' && Number.isFinite(rec.whisperIntervalSec)) {
    instance.whisperIntervalSec = clampInt(rec.whisperIntervalSec, 5, 86400, 300);
  }
  // info 睡觉台词覆盖池（实例级三层文案来源；非法条目剔除，空池视同未覆盖）
  const phrases = normalizeSleepPhrases(rec.sleepPhrases);
  if (phrases) {
    instance.sleepPhrases = phrases;
  }
  return instance;
};

/** 归一化台词池条目（非字符串条目剔除；产出非空数组或 undefined） */
const normalizePhrasePool = (raw: unknown): string[] | undefined => {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  /** 有效词条（仅保留非空字符串） */
  const pool = raw.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0,
  );
  return pool.length > 0 ? pool : undefined;
};

/** 归一化实例睡觉台词覆盖池（三池均无效时整体剔除字段） */
const normalizeSleepPhrases = (raw: unknown): PetInstanceSleepPhrases | undefined => {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const rec = raw as Record<string, unknown>;
  /** 各池归一化结果 */
  const sleepTalk = normalizePhrasePool(rec.sleepTalk);
  const disturbed = normalizePhrasePool(rec.disturbed);
  const angryWake = normalizePhrasePool(rec.angryWake);
  if (!sleepTalk && !disturbed && !angryWake) {
    return undefined;
  }
  return {
    ...(sleepTalk ? { sleepTalk } : {}),
    ...(disturbed ? { disturbed } : {}),
    ...(angryWake ? { angryWake } : {}),
  };
};

/** 归一化宠物实例列表（非数组回退默认单实例） */
export const normalizePets = (raw: unknown): PetInstanceConfig[] => {
  if (!Array.isArray(raw)) {
    return [DEFAULT_PET_INSTANCE];
  }
  return raw.map((item) => normalizePetInstance(item));
};

/** 归一化模型引用（非法字段回退原值） */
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

/** 归一化环境城市（非字符串回退原值） */
export const normalizeEnvironmentCity = (raw: unknown, base = ''): string => {
  return typeof raw === 'string' ? raw.trim() : base;
};
