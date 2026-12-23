// info IDE 语音合成设置契约（通用面板持久化域：voice）
// info 主进程朗读调度与渲染层设置面板共用本文件，避免两侧形状漂移

import {
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from './localVoiceModels';
import { normalizeTtsRate, type TtsSettings } from './ttsSettings';

/** 语音合成引擎：system=系统语音，edge=Edge 在线神经语音，local=本地模型 */
export type VoiceTtsEngine = 'system' | 'edge' | 'local';

/** 可选的语音合成引擎 */
export const VOICE_TTS_ENGINES: readonly VoiceTtsEngine[] = ['system', 'edge', 'local'];

/** 默认语音合成引擎 */
export const DEFAULT_VOICE_TTS_ENGINE: VoiceTtsEngine = 'system';

/** 默认 Edge 在线音色 */
export const DEFAULT_EDGE_VOICE = 'zh-CN-XiaoxiaoNeural';

/** 默认 TTS 音量（0-100） */
export const DEFAULT_TTS_VOLUME = 100;

/** 默认避让音量（用户说话时保留的原音量百分比） */
export const DEFAULT_TTS_DUCK_GAIN = 25;

/** TTS 音量下限 */
export const TTS_VOLUME_MIN = 0;

/** TTS 音量上限 */
export const TTS_VOLUME_MAX = 100;

/** TTS 合成缓存默认开关（缺省关闭） */
export const DEFAULT_TTS_CACHE_ENABLED = false;

/** TTS 合成缓存默认容量（MB） */
export const DEFAULT_TTS_CACHE_LIMIT_MB = 200;

/** TTS 合成缓存容量下限（MB） */
export const TTS_CACHE_LIMIT_MIN_MB = 16;

/** TTS 合成缓存容量上限（MB） */
export const TTS_CACHE_LIMIT_MAX_MB = 4096;

/** Edge 内置音色选项 */
export const EDGE_TTS_VOICES: readonly { value: string; label: string }[] = [
  { value: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · zh-CN' },
  { value: 'zh-CN-YunxiNeural', label: '云希 · zh-CN' },
  { value: 'zh-CN-XiaoyiNeural', label: '晓伊 · zh-CN' },
  { value: 'en-US-AriaNeural', label: 'Aria · en-US' },
  { value: 'en-US-GuyNeural', label: 'Guy · en-US' },
];

/** 可定制的 TTS 调用入口 */
export type TtsEntryId = 'readAloud' | 'pet' | 'onebot';

/** 全部 TTS 调用入口（覆盖配置与就绪自检共用） */
export const TTS_ENTRY_IDS: readonly TtsEntryId[] = ['readAloud', 'pet', 'onebot'];

/** 判断是否为合法 TTS 调用入口 */
export function isTtsEntryId(raw: unknown): raw is TtsEntryId {
  return raw === 'readAloud' || raw === 'pet' || raw === 'onebot';
}

/** 音色档案引擎：edge=Edge 在线音色，gptsovits=GPT-SoVITS 注册音色 */
export type VoiceProfileEngine = 'edge' | 'gptsovits';

/** 音色档案：一个可复用的声音人设（供入口绑定，绑定后完全按档案发声） */
export interface VoiceProfile {
  /** 档案 id（vp- 前缀随机串，创建时生成） */
  id: string;
  /** 展示名 */
  label: string;
  /** 档案引擎 */
  engine: VoiceProfileEngine;
  /** Edge 音色（engine=edge 必填） */
  edgeVoice?: string;
  /** GPT-SoVITS 音色 id（engine=gptsovits 必填） */
  gptsovitsVoiceId?: string;
  /** 语速（undefined 跟随调用入口；null 显式重置引擎默认） */
  rate?: number | null;
  /** 音量 0-100（undefined 跟随调用入口） */
  volume?: number;
}

/** Edge 自定义音色名合法格式（xx-XX-XxxNeural） */
const EDGE_VOICE_PATTERN = /^[a-z]{2}-[A-Z]{2}-\w+Neural$/;

/** 判断未知值是否为普通对象 */
function isPlainObjectRecord(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw);
}

/** 归一化档案展示名：非空白字符串才保留 */
function normalizeVoiceProfileLabel(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 归一化档案引擎：仅接受 edge / gptsovits */
function normalizeVoiceProfileEngine(raw: unknown): VoiceProfileEngine | null {
  return raw === 'edge' || raw === 'gptsovits' ? raw : null;
}

/** 归一化档案 Edge 音色：空白或格式非法回空串 */
function normalizeVoiceProfileEdgeVoice(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value && EDGE_VOICE_PATTERN.test(value) ? value : '';
}

/** 归一化档案 GPT-SoVITS 音色 id：非空白回空串 */
function normalizeVoiceProfileSovitsVoiceId(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 归一化档案语速：undefined 保持跟随（返回 undefined）；null 保留显式重置；数字走既有语速归一化 */
function normalizeVoiceProfileRate(raw: unknown): number | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return null;
  }
  return typeof raw === 'number' && Number.isFinite(raw) ? normalizeTtsRate(raw) : null;
}

/** 归一化档案音量：undefined 保持跟随；数字夹取 0-100 */
function normalizeVoiceProfileVolume(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) ? normalizeTtsVolume(raw) : undefined;
}

/** 归一化单条音色档案：任一必填字段非法即剔除（返回 null） */
function normalizeVoiceProfile(raw: unknown): VoiceProfile | null {
  if (!isPlainObjectRecord(raw)) {
    return null;
  }
  const id = normalizeVoiceProfileLabel(raw.id);
  const label = normalizeVoiceProfileLabel(raw.label);
  const engine = normalizeVoiceProfileEngine(raw.engine);
  if (!id || !label || !engine) {
    return null;
  }
  if (engine === 'edge') {
    const edgeVoice = normalizeVoiceProfileEdgeVoice(raw.edgeVoice);
    if (!edgeVoice) {
      return null;
    }
    return {
      id,
      label,
      engine,
      edgeVoice,
      rate: normalizeVoiceProfileRate(raw.rate),
      volume: normalizeVoiceProfileVolume(raw.volume),
    };
  }
  const gptsovitsVoiceId = normalizeVoiceProfileSovitsVoiceId(raw.gptsovitsVoiceId);
  if (!gptsovitsVoiceId) {
    return null;
  }
  return {
    id,
    label,
    engine,
    gptsovitsVoiceId,
    rate: normalizeVoiceProfileRate(raw.rate),
    volume: normalizeVoiceProfileVolume(raw.volume),
  };
}

/** 归一化音色档案列表：逐条校验，非法档案剔除 */
export function normalizeVoiceProfiles(raw: unknown): VoiceProfile[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const profiles: VoiceProfile[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const profile = normalizeVoiceProfile(item);
    // info 同 id 重复档案只保留首条（后到剔除，避免绑定解析歧义）
    if (profile && !seen.has(profile.id)) {
      seen.add(profile.id);
      profiles.push(profile);
    }
  }
  return profiles;
}

/** 归一化入口绑定表：剔除非法入口键与指向不存在档案的悬空绑定 */
export function normalizeVoiceBindings(
  raw: unknown,
  profiles: VoiceProfile[],
): Partial<Record<TtsEntryId, string>> {
  if (!isPlainObjectRecord(raw)) {
    return {};
  }
  const validIds = new Set(profiles.map((profile) => profile.id));
  const bindings: Partial<Record<TtsEntryId, string>> = {};
  for (const entry of TTS_ENTRY_IDS) {
    const value = raw[entry];
    if (typeof value === 'string' && value && validIds.has(value)) {
      bindings[entry] = value;
    }
  }
  return bindings;
}

/**
 * 把音色档案合并进 TTS 播放参数（档案 > overrides）：引擎与音色字段全量按档案覆盖；
 * 语速/音量仅档案显式提供时覆盖（undefined 跟随 base）；gptsovits 档案写入 gptsovitsVoiceId
 *
 * @param base 入口 overrides 合并后的基础参数
 * @param profile 音色档案
 * @returns 合并后的播放参数
 */
export function mergeVoiceProfile(base: TtsVoiceParams, profile: VoiceProfile): TtsVoiceParams {
  const next: TtsVoiceParams = {
    ...base,
    engine: profile.engine === 'edge' ? 'edge' : base.engine === 'local' ? 'local' : 'local',
    gptsovitsVoiceId: undefined,
  };
  if (profile.engine === 'edge') {
    // info 归一化保证 edge 档案必有 edgeVoice（剔除缺音色字段的档案），此处收窄 undefined
    next.edgeVoice = profile.edgeVoice ?? base.edgeVoice;
  } else {
    next.localTtsModel = 'gptsovits';
    next.gptsovitsVoiceId = profile.gptsovitsVoiceId;
  }
  if (profile.rate !== undefined) {
    next.rate = profile.rate;
  }
  if (profile.volume !== undefined) {
    next.volume = profile.volume;
  }
  return next;
}

/**
 * 解析入口最终 TTS 参数并叠加音色档案：explicitProfileId 优先于入口绑定；
 * 档案缺失或悬空时静默回落既有 profile（行为与未引入档案一致）
 *
 * @param settings 语音合成设置
 * @param entry 调用入口
 * @param explicitProfileId 显式指定的档案 id（上游按需透传）
 * @returns 合并后的播放参数
 */
export function resolveTtsProfileWithVoiceProfile(
  settings: VoiceTtsSettings,
  entry?: TtsEntryId,
  explicitProfileId?: string,
): TtsVoiceParams {
  const base = resolveTtsProfile(settings, entry);
  const profileId = explicitProfileId || (entry ? settings.voiceBindings[entry] : undefined);
  if (!profileId) {
    return base;
  }
  const profile = settings.voiceProfiles.find((item) => item.id === profileId);
  return profile ? mergeVoiceProfile(base, profile) : base;
}

/** TTS 播放参数（全局与入口覆盖共用形状） */
export interface TtsVoiceParams {
  /** 合成引擎 */
  engine: VoiceTtsEngine;
  /** Edge 在线音色 */
  edgeVoice: string;
  /** 本地合成模型 */
  localTtsModel: LocalTtsModelId;
  /** 本地模型音色（空串使用模型默认） */
  localTtsVoice: string;
  /** 系统语音音色（空串使用系统默认） */
  systemVoice: string;
  /** 语速（-10~10；null=未设置，走引擎默认） */
  rate: number | null;
  /** 播放音量（0-100） */
  volume: number;
  /** GPT-SoVITS 音色 id（音色档案解析层写入；undefined 未使用档案） */
  gptsovitsVoiceId?: string;
}

/** 单个入口的定制化配置（缺省字段跟随全局） */
export type TtsOverride = Partial<TtsVoiceParams>;

/** 入口覆盖配置表（未配置的入口跟随全局） */
export interface TtsOverrides {
  /** 语音朗读（消息朗读 + /speak） */
  readAloud?: TtsOverride;
  /** 桌宠播报 */
  pet?: TtsOverride;
  /** QQ 语音回复 */
  onebot?: TtsOverride;
}

/** 语音合成设置（settings 自由域 voice；全局默认值） */
export interface VoiceTtsSettings
  extends Omit<TtsVoiceParams, 'engine'> {
  /** 合成引擎（持久化键沿用 ttsEngine） */
  ttsEngine: VoiceTtsEngine;
  /** 避让音量（用户说话时保留的原音量百分比，0-100） */
  duckGain: number;
  /** 助手回复边生成边朗读（默认关闭，不影响手动朗读） */
  streamReadAloud: boolean;
  /** 入口级定制化配置 */
  overrides: TtsOverrides;
  /** 是否启用合成缓存（Edge/本地模型/GPT-SoVITS） */
  ttsCacheEnabled: boolean;
  /** 合成缓存容量上限（MB） */
  ttsCacheLimitMb: number;
  /** 音色档案列表（多音色人设，供入口绑定） */
  voiceProfiles: VoiceProfile[];
  /** 入口 → 音色档案 id 绑定（缺省/空串=跟随全局默认） */
  voiceBindings: Partial<Record<TtsEntryId, string>>;
}

/** 语音合成设置默认值 */
export const DEFAULT_VOICE_TTS_SETTINGS: VoiceTtsSettings = {
  ttsEngine: DEFAULT_VOICE_TTS_ENGINE,
  edgeVoice: DEFAULT_EDGE_VOICE,
  localTtsModel: DEFAULT_LOCAL_TTS_MODEL,
  localTtsVoice: '',
  systemVoice: '',
  rate: null,
  volume: DEFAULT_TTS_VOLUME,
  duckGain: DEFAULT_TTS_DUCK_GAIN,
  streamReadAloud: false,
  overrides: {},
  ttsCacheEnabled: DEFAULT_TTS_CACHE_ENABLED,
  ttsCacheLimitMb: DEFAULT_TTS_CACHE_LIMIT_MB,
  voiceProfiles: [],
  voiceBindings: {},
};

/** 归一化合成引擎：非法值回落系统语音 */
export function normalizeVoiceTtsEngine(raw: unknown): VoiceTtsEngine {
  return raw === 'edge' || raw === 'local' ? raw : DEFAULT_VOICE_TTS_ENGINE;
}

/** 归一化缓存开关：仅显式 true 开启 */
export function normalizeTtsCacheEnabled(raw: unknown): boolean {
  return raw === true;
}

/** 归一化缓存容量：非法值回落默认，超界夹取 */
export function normalizeTtsCacheLimitMb(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_TTS_CACHE_LIMIT_MB;
  }
  return Math.min(
    TTS_CACHE_LIMIT_MAX_MB,
    Math.max(TTS_CACHE_LIMIT_MIN_MB, Math.round(raw)),
  );
}

/** 归一化 Edge 音色：非字符串或空白回落默认音色 */
export function normalizeEdgeVoice(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value || DEFAULT_EDGE_VOICE;
}

/** 归一化本地合成模型：非法值回落默认模型 */
export function normalizeLocalTtsModel(raw: unknown): LocalTtsModelId {
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(LOCAL_TTS_MODELS, raw)) {
    return raw as LocalTtsModelId;
  }
  return DEFAULT_LOCAL_TTS_MODEL;
}

/** 归一化本地音色：非字符串回落空串（表示使用模型默认） */
export function normalizeLocalTtsVoice(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 归一化系统语音音色：非字符串回落空串（表示使用系统默认） */
export function normalizeSystemVoice(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 归一化 TTS 音量：非法值回落默认，区间外夹取为整数 */
export function normalizeTtsVolume(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_TTS_VOLUME;
  }
  return Math.min(TTS_VOLUME_MAX, Math.max(TTS_VOLUME_MIN, Math.round(raw)));
}

/** 归一化避让音量：非法或未设置回落默认，区间外夹取为整数 */
export function normalizeTtsDuckGain(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_TTS_DUCK_GAIN;
  }
  return Math.min(TTS_VOLUME_MAX, Math.max(TTS_VOLUME_MIN, Math.round(raw)));
}

/** 归一化语速：非法或未设置回落 null */
export function normalizeTtsProfileRate(raw: unknown): number | null {
  return raw === null || raw === undefined ? null : normalizeTtsRate(raw);
}

/** 归一化单个入口覆盖：只保留显式给出的合法字段（缺省字段表示跟随全局） */
export function normalizeTtsOverride(raw: unknown): TtsOverride {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  /** 归一化结果 */
  const next: TtsOverride = {};
  if (obj.engine === 'system' || obj.engine === 'edge' || obj.engine === 'local') {
    next.engine = obj.engine;
  }
  if (typeof obj.edgeVoice === 'string' && obj.edgeVoice.trim()) {
    next.edgeVoice = obj.edgeVoice.trim();
  }
  if (
    typeof obj.localTtsModel === 'string' &&
    Object.prototype.hasOwnProperty.call(LOCAL_TTS_MODELS, obj.localTtsModel)
  ) {
    next.localTtsModel = obj.localTtsModel as LocalTtsModelId;
  }
  if (typeof obj.localTtsVoice === 'string') {
    next.localTtsVoice = obj.localTtsVoice.trim();
  }
  if (typeof obj.systemVoice === 'string') {
    next.systemVoice = obj.systemVoice.trim();
  }
  if (typeof obj.rate === 'number' && Number.isFinite(obj.rate)) {
    next.rate = normalizeTtsRate(obj.rate);
  }
  if (typeof obj.volume === 'number' && Number.isFinite(obj.volume)) {
    next.volume = normalizeTtsVolume(obj.volume);
  }
  return next;
}

/** 归一化入口覆盖表：非法入口与空覆盖直接剔除 */
export function normalizeTtsOverrides(raw: unknown): TtsOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  /** 归一化结果 */
  const next: TtsOverrides = {};
  for (const entry of TTS_ENTRY_IDS) {
    const override = normalizeTtsOverride(obj[entry]);
    if (Object.keys(override).length > 0) {
      next[entry] = override;
    }
  }
  return next;
}

/**
 * 归一化语音合成设置：非法字段逐项回落默认值
 *
 * @param raw settings voice 域原始值
 * @param legacyTts settings tts 域原始值（旧朗读音色/语速，仅作只读兜底）
 * @returns 归一化后的语音合成设置
 */
export function normalizeVoiceTtsSettings(raw?: unknown, legacyTts?: unknown): VoiceTtsSettings {
  /** 旧朗读参数（仅 voice 域未提供系统音色/语速时兜底） */
  const legacy = normalizeLegacyTts(legacyTts);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_VOICE_TTS_SETTINGS,
      systemVoice: legacy.voice,
      rate: legacy.rate,
    };
  }
  const obj = raw as Record<string, unknown>;
  const voiceProfiles = normalizeVoiceProfiles(obj.voiceProfiles);
  return {
    ttsEngine: normalizeVoiceTtsEngine(obj.ttsEngine),
    edgeVoice: normalizeEdgeVoice(obj.edgeVoice),
    localTtsModel: normalizeLocalTtsModel(obj.localTtsModel),
    localTtsVoice: normalizeLocalTtsVoice(obj.localTtsVoice),
    systemVoice:
      obj.systemVoice === undefined ? legacy.voice : normalizeSystemVoice(obj.systemVoice),
    rate:
      obj.ttsRate === undefined
        ? legacy.rate
        : normalizeTtsProfileRate(obj.ttsRate),
    volume: normalizeTtsVolume(obj.ttsVolume),
    duckGain: normalizeTtsDuckGain(obj.duckGain),
    streamReadAloud: obj.streamReadAloud === true,
    overrides: normalizeTtsOverrides(obj.ttsOverrides),
    ttsCacheEnabled: normalizeTtsCacheEnabled(obj.ttsCacheEnabled),
    ttsCacheLimitMb: normalizeTtsCacheLimitMb(obj.ttsCacheLimitMb),
    voiceProfiles,
    voiceBindings: normalizeVoiceBindings(obj.voiceBindings, voiceProfiles),
  };
}

/** 归一化旧 tts 域（语音/语速），非法值回落未设置 */
function normalizeLegacyTts(raw: unknown): Pick<TtsSettings, 'voice' | 'rate'> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { voice: '', rate: null };
  }
  const obj = raw as Record<string, unknown>;
  return {
    voice: normalizeSystemVoice(obj.voice),
    rate: normalizeTtsProfileRate(obj.rate),
  };
}

/**
 * 解析指定入口的最终 TTS 参数（入口覆盖 > 全局）
 *
 * @param settings 语音合成设置
 * @param entry 调用入口（缺省使用全局）
 * @returns 合并后的完整参数
 */
export function resolveTtsProfile(
  settings: VoiceTtsSettings,
  entry?: TtsEntryId,
): TtsVoiceParams {
  const override = entry ? settings.overrides[entry] : undefined;
  return {
    engine: override?.engine ?? settings.ttsEngine,
    edgeVoice: override?.edgeVoice ?? settings.edgeVoice,
    localTtsModel: override?.localTtsModel ?? settings.localTtsModel,
    localTtsVoice: override?.localTtsVoice ?? settings.localTtsVoice,
    systemVoice: override?.systemVoice ?? settings.systemVoice,
    rate: override?.rate !== undefined ? override.rate : settings.rate,
    volume: override?.volume ?? settings.volume,
  };
}

/** 判断入口是否存在定制化配置 */
export function hasTtsOverride(settings: VoiceTtsSettings, entry: TtsEntryId): boolean {
  return Object.keys(settings.overrides[entry] ?? {}).length > 0;
}
