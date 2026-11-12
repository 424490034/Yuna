import Store from 'electron-store';
import type {
  PeakHoursSpec,
  PeakMode,
  PetModelPrice,
  PetSettings,
  PetSettingsSnapshot,
} from './petSettings';
import { DEFAULT_PEAK_HOURS } from './petSettings';
import {
  isPriceMarkupMode,
  normalizeModelKey,
  normalizePriceCurrency,
  normalizeProviderKey,
  normalizeUsdToCny,
} from '../../../shared/ide/petPricing';

/** 桌宠设置存储 schema */
interface PetSettingsStoreSchema {
  settings: PetSettings;
  /** 一次性迁移标记（key 存在即已执行） */
  migrations?: Record<string, boolean>;
}

/** 存量播报音源优先级迁移标记 key（cue → tts 一次性同步） */
const MIGRATION_VOICE_PRIORITY_TTS = 'voiceAnnounceSourcePriorityTts';

/** 默认设置 */
const DEFAULT_SETTINGS: PetSettings = {
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  voiceAnnounceEnabled: true,
  voiceAnnounceVolume: 80,
  voiceAnnounceSourcePriority: 'tts',
  voiceAnnounceApproval: true,
  voiceAnnounceWorkStart: true,
  voiceAnnounceWorkEnd: true,
  voiceAnnounceSubtask: true,
  voiceAnnounceLongWork: true,
  voiceAnnounceMilestone: true,
  voiceAnnounceInteraction: true,
  workOutputBubble: true,
  subagentBubble: true,
  bubbleNotice: true,
  downloadNotice: false,
  pomodoroEnabled: true,
  pomodoroMinutes: 25,
  nightCareEnabled: true,
  nightCareMinutes: 20,
  theaterEnabled: true,
  size: 260,
  posX: null,
  posY: null,
  clickToIde: true,
  launchWithIde: false,
  costEnabled: true,
  pricing: [],
  pricingCurrency: 'USD',
  usdToCny: 6.6693,
  peakMode: 'multiplier',
  peakMultiplier: 2,
  peakHours: DEFAULT_PEAK_HOURS,
  holidays: [],
  workdays: [],
};

/** 夹取整数到区间 */
const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, num));
};

/** 归一化非负数值（非法回 0） */
const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;

/** 归一化可选非负数值（非法剔除字段） */
const numOpt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

/** 归一化高峰时段（区间非法剔除；start>=end 剔除） */
const normalizePeakHours = (raw: unknown): PeakHoursSpec | undefined => {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  /** 有效区间集 */
  const spec: PeakHoursSpec = [];
  for (const item of raw) {
    const rec = item as Record<string, unknown>;
    const start = num(rec?.start);
    const end = num(rec?.end);
    if (start > 0 || end > 0) {
      if (end > start && start >= 0 && end <= 24) {
        spec.push({ start, end });
      }
    }
  }
  return spec.length > 0 ? spec : undefined;
};

/** 归一化日期表（YYYY-MM-DD 字符串去重） */
const normalizeDateList = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  /** 去重集 */
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item)) {
      seen.add(item);
    }
  }
  return [...seen];
};

/** 归一化峰谷模式 */
const normalizePeakMode = (raw: unknown): PeakMode => {
  return raw === 'off' || raw === 'explicit' ? raw : 'multiplier';
};

/** 归一化宠物形态 */
const normalizeSkin = (raw: unknown): PetSettings['skin'] => {
  return raw === 'orb' ? 'orb' : 'whale';
};

/** 归一化播报音源优先级 */
const normalizeVoiceAnnounceSourcePriority = (
  raw: unknown,
): PetSettings['voiceAnnounceSourcePriority'] => {
  return raw === 'cue' ? 'cue' : 'tts';
};

/** 归一化价目条目（非法字段剔除；非法条目跳过） */
const normalizePricing = (raw: unknown): PetModelPrice[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  /** 结果集 */
  const result: PetModelPrice[] = [];
  for (const item of raw) {
    const rec = item as Record<string, unknown>;
    // info 新口径必须带 providerId：旧版仅 modelId 的存量条目在读取时自然清空
    const providerId = typeof rec?.providerId === 'string' ? normalizeProviderKey(rec.providerId) : '';
    const modelId = typeof rec?.modelId === 'string' ? normalizeModelKey(rec.modelId) : '';
    if (!providerId || !modelId) {
      continue;
    }
    /** 条目（基础四桶 + provider/跨 provider/加价） */
    const entry: PetModelPrice = {
      currency: normalizePriceCurrency(rec.currency),
      providerId,
      modelId,
      crossProvider: rec.crossProvider !== false,
      markupMode: isPriceMarkupMode(rec.markupMode) ? rec.markupMode : 'none',
      markupValue: num(rec.markupValue),
      input: num(rec.input),
      output: num(rec.output),
      cacheRead: num(rec.cacheRead),
      cacheWrite: num(rec.cacheWrite),
    };
    // info 展示名可选字段（目录移除后仍可回显）
    if (typeof rec.providerLabel === 'string' && rec.providerLabel.trim()) {
      entry.providerLabel = rec.providerLabel.trim();
    }
    if (typeof rec.modelLabel === 'string' && rec.modelLabel.trim()) {
      entry.modelLabel = rec.modelLabel.trim();
    }
    // info 可选字段：双套价/独立倍数/独立时段（存在即写入）
    const peakInput = numOpt(rec.peakInput);
    if (peakInput !== undefined) {
      entry.peakInput = peakInput;
    }
    const peakOutput = numOpt(rec.peakOutput);
    if (peakOutput !== undefined) {
      entry.peakOutput = peakOutput;
    }
    const peakCacheRead = numOpt(rec.peakCacheRead);
    if (peakCacheRead !== undefined) {
      entry.peakCacheRead = peakCacheRead;
    }
    const peakCacheWrite = numOpt(rec.peakCacheWrite);
    if (peakCacheWrite !== undefined) {
      entry.peakCacheWrite = peakCacheWrite;
    }
    const peakMultiplier = numOpt(rec.peakMultiplier);
    if (peakMultiplier !== undefined && peakMultiplier > 0) {
      entry.peakMultiplier = peakMultiplier;
    }
    // info 模型级峰谷模式（缺省剔除字段=跟随全局）
    const recMode = rec.peakMode;
    if (recMode === 'off' || recMode === 'multiplier' || recMode === 'explicit') {
      entry.peakMode = recMode;
    }
    const peakHours = normalizePeakHours(rec.peakHours);
    if (peakHours) {
      entry.peakHours = peakHours;
    }
    result.push(entry);
  }
  return result;
};

/** 桌宠设置存储（主进程权威单例） */
class PetSettingsStore {
  private static instance: PetSettingsStore | null = null;

  private store: Store<PetSettingsStoreSchema>;

  private constructor() {
    this.store = new Store<PetSettingsStoreSchema>({
      name: 'pet-settings',
      defaults: { settings: DEFAULT_SETTINGS },
    });
    this.runMigrations();
  }

  /** 一次性迁移：存量预录优先设置同步为 TTS 优先（用户升级前显式选择过 tts 则跳过） */
  private runMigrations(): void {
    const migrations = this.store.get('migrations');
    if (migrations?.[MIGRATION_VOICE_PRIORITY_TTS]) {
      return;
    }
    const raw = this.store.get('settings') as PetSettings | undefined;
    if (raw?.voiceAnnounceSourcePriority !== 'tts') {
      const merged = this.getSettings();
      merged.voiceAnnounceSourcePriority = 'tts';
      this.store.set('settings', merged);
    }
    this.store.set('migrations', {
      ...(migrations ?? {}),
      [MIGRATION_VOICE_PRIORITY_TTS]: true,
    });
  }

  /** 获取单例 */
  static getInstance(): PetSettingsStore {
    if (!PetSettingsStore.instance) {
      PetSettingsStore.instance = new PetSettingsStore();
    }
    return PetSettingsStore.instance;
  }

  /** 读取设置（逐字段夹取防脏数据） */
  getSettings(): PetSettings {
    const raw = this.store.get('settings');
    const d = DEFAULT_SETTINGS;
    return {
      skin: normalizeSkin(raw?.skin),
      enabled: raw?.enabled !== false,
      soundEnabled: raw?.soundEnabled !== false,
      soundVolume: clampInt(raw?.soundVolume, 0, 100, d.soundVolume),
      soundDataUrl: typeof raw?.soundDataUrl === 'string' ? raw.soundDataUrl : '',
      voiceAnnounceEnabled: raw?.voiceAnnounceEnabled !== false,
      voiceAnnounceVolume: clampInt(raw?.voiceAnnounceVolume, 0, 100, d.voiceAnnounceVolume),
      voiceAnnounceSourcePriority: normalizeVoiceAnnounceSourcePriority(
        raw?.voiceAnnounceSourcePriority,
      ),
      voiceAnnounceApproval: raw?.voiceAnnounceApproval !== false,
      voiceAnnounceWorkStart: raw?.voiceAnnounceWorkStart !== false,
      voiceAnnounceWorkEnd: raw?.voiceAnnounceWorkEnd !== false,
      voiceAnnounceSubtask: raw?.voiceAnnounceSubtask !== false,
      voiceAnnounceLongWork: raw?.voiceAnnounceLongWork !== false,
      voiceAnnounceMilestone: raw?.voiceAnnounceMilestone !== false,
      voiceAnnounceInteraction: raw?.voiceAnnounceInteraction !== false,
      workOutputBubble: raw?.workOutputBubble !== false,
      subagentBubble: raw?.subagentBubble !== false,
      bubbleNotice: raw?.bubbleNotice !== false,
      downloadNotice: raw?.downloadNotice === true,
      pomodoroEnabled: raw?.pomodoroEnabled !== false,
      pomodoroMinutes: clampInt(raw?.pomodoroMinutes, 1, 120, d.pomodoroMinutes),
      nightCareEnabled: raw?.nightCareEnabled !== false,
      nightCareMinutes: clampInt(raw?.nightCareMinutes, 5, 60, d.nightCareMinutes),
      theaterEnabled: raw?.theaterEnabled !== false,
      size: clampInt(raw?.size, 40, 400, d.size),
      posX: typeof raw?.posX === 'number' && Number.isFinite(raw.posX) ? raw.posX : null,
      posY: typeof raw?.posY === 'number' && Number.isFinite(raw.posY) ? raw.posY : null,
      clickToIde: raw?.clickToIde !== false,
      launchWithIde: typeof raw?.launchWithIde === 'boolean' ? raw.launchWithIde : d.launchWithIde,
      costEnabled: raw?.costEnabled !== false,
      pricing: normalizePricing(raw?.pricing),
      pricingCurrency: normalizePriceCurrency(raw?.pricingCurrency),
      usdToCny: normalizeUsdToCny(raw?.usdToCny),
      peakMode: normalizePeakMode(raw?.peakMode),
      peakMultiplier:
        typeof raw?.peakMultiplier === 'number' &&
        Number.isFinite(raw.peakMultiplier) &&
        raw.peakMultiplier >= 1
          ? raw.peakMultiplier
          : d.peakMultiplier,
      peakHours: normalizePeakHours(raw?.peakHours) ?? d.peakHours,
      holidays: normalizeDateList(raw?.holidays),
      workdays: normalizeDateList(raw?.workdays),
    };
  }

  /** 更新设置（Partial 合并；undefined 字段保持原值） */
  updateSettings(patch: Partial<PetSettings>): PetSettings {
    const current = this.getSettings();
    const merged: PetSettings = {
      skin: patch.skin === 'whale' || patch.skin === 'orb' ? patch.skin : current.skin,
      enabled: patch.enabled ?? current.enabled,
      soundEnabled: patch.soundEnabled ?? current.soundEnabled,
      soundVolume: clampInt(patch.soundVolume ?? current.soundVolume, 0, 100, current.soundVolume),
      soundDataUrl: typeof patch.soundDataUrl === 'string' ? patch.soundDataUrl : current.soundDataUrl,
      voiceAnnounceEnabled: patch.voiceAnnounceEnabled ?? current.voiceAnnounceEnabled,
      voiceAnnounceVolume: clampInt(
        patch.voiceAnnounceVolume ?? current.voiceAnnounceVolume,
        0,
        100,
        current.voiceAnnounceVolume,
      ),
      voiceAnnounceSourcePriority:
        patch.voiceAnnounceSourcePriority === 'cue' || patch.voiceAnnounceSourcePriority === 'tts'
          ? patch.voiceAnnounceSourcePriority
          : current.voiceAnnounceSourcePriority,
      voiceAnnounceApproval: patch.voiceAnnounceApproval ?? current.voiceAnnounceApproval,
      voiceAnnounceWorkStart: patch.voiceAnnounceWorkStart ?? current.voiceAnnounceWorkStart,
      voiceAnnounceWorkEnd: patch.voiceAnnounceWorkEnd ?? current.voiceAnnounceWorkEnd,
      voiceAnnounceSubtask: patch.voiceAnnounceSubtask ?? current.voiceAnnounceSubtask,
      voiceAnnounceLongWork: patch.voiceAnnounceLongWork ?? current.voiceAnnounceLongWork,
      voiceAnnounceMilestone: patch.voiceAnnounceMilestone ?? current.voiceAnnounceMilestone,
      voiceAnnounceInteraction: patch.voiceAnnounceInteraction ?? current.voiceAnnounceInteraction,
      workOutputBubble: patch.workOutputBubble ?? current.workOutputBubble,
      subagentBubble: patch.subagentBubble ?? current.subagentBubble,
      bubbleNotice: patch.bubbleNotice ?? current.bubbleNotice,
      downloadNotice: patch.downloadNotice ?? current.downloadNotice,
      pomodoroEnabled: patch.pomodoroEnabled ?? current.pomodoroEnabled,
      pomodoroMinutes: clampInt(patch.pomodoroMinutes ?? current.pomodoroMinutes, 1, 120, current.pomodoroMinutes),
      nightCareEnabled: patch.nightCareEnabled ?? current.nightCareEnabled,
      nightCareMinutes: clampInt(patch.nightCareMinutes ?? current.nightCareMinutes, 5, 60, current.nightCareMinutes),
      theaterEnabled: patch.theaterEnabled ?? current.theaterEnabled,
      size: clampInt(patch.size ?? current.size, 40, 400, current.size),
      posX:
        patch.posX === null || (typeof patch.posX === 'number' && Number.isFinite(patch.posX))
          ? patch.posX
          : current.posX,
      posY:
        patch.posY === null || (typeof patch.posY === 'number' && Number.isFinite(patch.posY))
          ? patch.posY
          : current.posY,
      clickToIde: patch.clickToIde ?? current.clickToIde,
      launchWithIde: patch.launchWithIde ?? current.launchWithIde,
      costEnabled: patch.costEnabled ?? current.costEnabled,
      pricing: Array.isArray(patch.pricing) ? normalizePricing(patch.pricing) : current.pricing,
      pricingCurrency:
        patch.pricingCurrency !== undefined
          ? normalizePriceCurrency(patch.pricingCurrency)
          : current.pricingCurrency,
      usdToCny:
        patch.usdToCny !== undefined ? normalizeUsdToCny(patch.usdToCny) : current.usdToCny,
      peakMode: patch.peakMode !== undefined ? normalizePeakMode(patch.peakMode) : current.peakMode,
      peakMultiplier:
        patch.peakMultiplier !== undefined &&
        typeof patch.peakMultiplier === 'number' &&
        Number.isFinite(patch.peakMultiplier) &&
        patch.peakMultiplier >= 1
          ? patch.peakMultiplier
          : current.peakMultiplier,
      peakHours:
        patch.peakHours !== undefined
          ? normalizePeakHours(patch.peakHours) ?? current.peakHours
          : current.peakHours,
      holidays: patch.holidays !== undefined ? normalizeDateList(patch.holidays) : current.holidays,
      workdays: patch.workdays !== undefined ? normalizeDateList(patch.workdays) : current.workdays,
    };
    this.store.set('settings', merged);
    return merged;
  }

  /** 构建推送快照负载 */
  buildSnapshot(): PetSettingsSnapshot {
    return { settings: this.getSettings() };
  }
}

/** 获取桌宠设置存储单例 */
export function getPetSettingsStore(): PetSettingsStore {
  return PetSettingsStore.getInstance();
}

export type { PetSettings, PetSettingsSnapshot };
