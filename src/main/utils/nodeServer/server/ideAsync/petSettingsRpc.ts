/**
 * petSettingsRpc — IDE 桌宠设置 RPC（/ide/pet-settings/rpc）
 *
 * 桌宠设置主进程权威（electron-store），ide 设置页经本通道读写：
 * - action=get：读取最新设置快照；
 * - action=update：校验补丁后写入存储，并把最新快照经 petIdeEventBridge 推送桌宠窗口。
 */
import type { LogicFuncProps } from '../../router';
import type {
  PetAiConfig,
  PetEventsRefreshConfig,
  PetInstanceConfig,
  PetPhysicsConfig,
  PeakHoursSpec,
  PetModelPrice,
  PetSettings,
  PetSettingsSnapshot,
} from '../../../petDesktop/petSettings';
import type { PetPackEntry } from '../../../petDesktop/petPackScanner';
import { getPetSettingsStore } from '../../../petDesktop/petSettingsStore';
import { pushPetSettingsSnapshot } from '../../../petDesktop/petIdeEventBridge';
import { collectPetPacks } from '../ai/petDesktop/petAssets';
import {
  isPriceCurrency,
  isPriceMarkupMode,
  normalizeModelKey,
  normalizePriceCurrency,
  normalizeProviderKey,
} from '../../../../../shared/ide/petPricing';

/** 桌宠设置布尔字段名集合（update 补丁白名单） */
const PET_SETTING_BOOL_KEYS = [
  'enabled',
  'soundEnabled',
  'clickSoundEnabled',
  'voiceAnnounceEnabled',
  'voiceAnnounceApproval',
  'voiceAnnounceWorkStart',
  'voiceAnnounceWorkEnd',
  'voiceAnnounceSubtask',
  'voiceAnnounceLongWork',
  'voiceAnnounceMilestone',
  'voiceAnnounceInteraction',
  'workOutputBubble',
  'subagentBubble',
  'bubbleNotice',
  'downloadNotice',
  'pomodoroEnabled',
  'nightCareEnabled',
  'clickToIde',
  'launchWithIde',
  'costEnabled',
  'notificationsEnabled',
  'notifyWhenFocused',
] as const;

/** 桌宠设置数值字段名集合（update 补丁白名单） */
const PET_SETTING_NUMBER_KEYS = [
  'soundVolume',
  'pomodoroMinutes',
  'nightCareMinutes',
  'size',
  'font',
] as const;

/** 桌宠设置数值字段边界（与 petSettingsStore clamp 边界一致） */
const PET_SETTING_NUMBER_BOUNDS = {
  soundVolume: { min: 0, max: 100 },
  pomodoroMinutes: { min: 1, max: 120 },
  nightCareMinutes: { min: 5, max: 60 },
  size: { min: 40, max: 400 },
  font: { min: 8, max: 64 },
} as const;

/** update 请求体形状（get / update 双 action） */
export type IdePetSettingsRpcReq =
  | { action?: 'get' }
  | { action?: 'update'; patch?: Partial<PetSettings> };

/** 桌宠设置 RPC 响应（ok + 最新快照 + 皮肤包列表；失败附 error） */
export interface IdePetSettingsRpcResp {
  ok: boolean;
  settings?: PetSettingsSnapshot;
  packs?: PetPackEntry[];
  error?: string;
}

type Props = LogicFuncProps<IdePetSettingsRpcReq, IdePetSettingsRpcResp>;

/** 从补丁中提取合法布尔字段（类型不符跳过） */
function pickBooleans(patch: Record<string, unknown>): Partial<PetSettings> {
  const out: Partial<PetSettings> = {};
  for (const key of PET_SETTING_BOOL_KEYS) {
    const value = patch[key];
    if (typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

/** 从补丁中提取合法数值字段（非法/越界跳过，交给存储层 clamp 兜底） */
function pickNumbers(patch: Record<string, unknown>): Partial<PetSettings> {
  const out: Partial<PetSettings> = {};
  for (const key of PET_SETTING_NUMBER_KEYS) {
    const value = patch[key];
    const bounds = PET_SETTING_NUMBER_BOUNDS[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= bounds.min && value <= bounds.max) {
      out[key] = Math.round(value);
    }
  }
  return out;
}

/** 对象形态判定（结构化字段透传前置校验） */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 从补丁中提取结构化配置字段（physics/ai/eventsRefreshSec/pets/environmentCity；对象整体透传，逐字段归一交由存储层兜底） */
function pickStructuredFields(patch: Record<string, unknown>): Partial<PetSettings> {
  const out: Partial<PetSettings> = {};
  if (isPlainObject(patch.physics)) {
    out.physics = patch.physics as unknown as PetPhysicsConfig;
  }
  if (isPlainObject(patch.ai)) {
    out.ai = patch.ai as unknown as PetAiConfig;
  }
  if (isPlainObject(patch.eventsRefreshSec)) {
    out.eventsRefreshSec = patch.eventsRefreshSec as unknown as PetEventsRefreshConfig;
  }
  if (Array.isArray(patch.pets)) {
    out.pets = patch.pets as unknown as PetInstanceConfig[];
  }
  if (typeof patch.environmentCity === 'string') {
    out.environmentCity = patch.environmentCity;
  }
  return out;
}

/** 从补丁中提取提示音自定义音频字段（仅接受 dataURL 字符串） */
function pickSoundDataUrl(patch: Record<string, unknown>): Partial<PetSettings> {
  const value = patch.soundDataUrl;
  if (typeof value !== 'string') {
    return {};
  }
  // info 仅允许 data: 音频 URI 与空串（空串=恢复内置默认音），拒绝任意文本写入
  if (value !== '' && !value.startsWith('data:audio/')) {
    return {};
  }
  return { soundDataUrl: value };
}

/** 非负数值提取（价目字段；非法为 0 交由存储层归一） */
const pickPriceNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;

/** 从补丁中提取价目表字段（逐条校验：modelId 非空字符串；含可选峰谷字段；存储层二次归一） */
function pickPricing(patch: Record<string, unknown>): Partial<PetSettings> {
  const value = patch.pricing;
  if (!Array.isArray(value)) {
    return {};
  }
  // info 每条收 provider/模型/跨 provider/加价 + 基础四桶 + 可选峰谷字段，未知字段剔除
  const pricing: PetModelPrice[] = [];
  for (const item of value) {
    const rec = item as Record<string, unknown>;
    const providerId =
      typeof rec?.providerId === 'string' ? normalizeProviderKey(rec.providerId) : '';
    const modelId = typeof rec?.modelId === 'string' ? normalizeModelKey(rec.modelId) : '';
    if (!providerId || !modelId) {
      continue;
    }
    /** 条目（基础四桶 + 新计价口径） */
    const entry: PetModelPrice = {
      currency: normalizePriceCurrency(rec.currency),
      providerId,
      modelId,
      crossProvider: rec.crossProvider !== false,
      markupMode: isPriceMarkupMode(rec.markupMode) ? rec.markupMode : 'none',
      markupValue: pickPriceNumber(rec.markupValue),
      input: pickPriceNumber(rec.input),
      output: pickPriceNumber(rec.output),
      cacheRead: pickPriceNumber(rec.cacheRead),
      cacheWrite: pickPriceNumber(rec.cacheWrite),
    };
    // info 展示名可选字段（目录移除后仍可回显）
    if (typeof rec.providerLabel === 'string' && rec.providerLabel.trim()) {
      entry.providerLabel = rec.providerLabel.trim();
    }
    if (typeof rec.modelLabel === 'string' && rec.modelLabel.trim()) {
      entry.modelLabel = rec.modelLabel.trim();
    }
    /** 可选数值字段提取（存在才写入） */
    const opt = (key: string): number | undefined => {
      const v = (rec as Record<string, unknown>)[key];
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
    };
    const peakInput = opt('peakInput');
    if (peakInput !== undefined) {
      entry.peakInput = peakInput;
    }
    const peakOutput = opt('peakOutput');
    if (peakOutput !== undefined) {
      entry.peakOutput = peakOutput;
    }
    const peakCacheRead = opt('peakCacheRead');
    if (peakCacheRead !== undefined) {
      entry.peakCacheRead = peakCacheRead;
    }
    const peakCacheWrite = opt('peakCacheWrite');
    if (peakCacheWrite !== undefined) {
      entry.peakCacheWrite = peakCacheWrite;
    }
    const peakMultiplier = opt('peakMultiplier');
    if (peakMultiplier !== undefined && peakMultiplier > 0) {
      entry.peakMultiplier = peakMultiplier;
    }
    // info 模型级峰谷模式（off/multiplier/explicit；设置后覆盖全局模式）
    const recMode = rec.peakMode;
    if (recMode === 'off' || recMode === 'multiplier' || recMode === 'explicit') {
      entry.peakMode = recMode;
    }
    /** 独立时段（数组才收） */
    if (Array.isArray(rec.peakHours)) {
      const spec: PeakHoursSpec = [];
      for (const seg of rec.peakHours) {
        const s = seg as Record<string, unknown>;
        const start = pickPriceNumber(s?.start);
        const end = pickPriceNumber(s?.end);
        if (end > start && end <= 24) {
          spec.push({ start, end });
        }
      }
      if (spec.length > 0) {
        entry.peakHours = spec;
      }
    }
    pricing.push(entry);
  }
  return { pricing };
}

/** 从补丁中提取全局币种与汇率（只落盘美元兑人民币；反向汇率按倒数折算） */
function pickPricingCurrency(patch: Record<string, unknown>): Partial<PetSettings> {
  const out: Partial<PetSettings> = {};
  if (isPriceCurrency(patch.pricingCurrency)) {
    out.pricingCurrency = patch.pricingCurrency;
  }
  const usdToCny = patch.usdToCny;
  if (typeof usdToCny === 'number' && Number.isFinite(usdToCny) && usdToCny >= 0) {
    out.usdToCny = usdToCny;
    return out;
  }
  const cnyToUsd = patch.cnyToUsd;
  if (typeof cnyToUsd === 'number' && Number.isFinite(cnyToUsd) && cnyToUsd > 0) {
    out.usdToCny = 1 / cnyToUsd;
  }
  return out;
}

/** 校验币种与汇率约束：使用 CNY 时必须先配置正向汇率 */
function validateCurrencyConfig(current: PetSettings, patch: Partial<PetSettings>): string | null {
  const nextCurrency = patch.pricingCurrency ?? current.pricingCurrency;
  const nextRate = patch.usdToCny ?? current.usdToCny;
  const nextPricing = patch.pricing ?? current.pricing;
  const needsRate =
    nextCurrency === 'CNY' || nextPricing.some((item) => item.currency === 'CNY');
  return needsRate && !(nextRate > 0) ? 'currency-rate-required' : null;
}

/** 从补丁中提取宠物形态（whale/orb） */
function pickSkin(patch: Record<string, unknown>): Partial<PetSettings> {
  const value = patch.skin;
  if (value === 'whale' || value === 'orb') {
    return { skin: value };
  }
  return {};
}

/** 从补丁中提取播报音源优先级（仅 cue/tts） */
function pickVoiceAnnounceSourcePriority(
  patch: Record<string, unknown>,
): Partial<PetSettings> {
  const value = patch.voiceAnnounceSourcePriority;
  return value === 'cue' || value === 'tts'
    ? { voiceAnnounceSourcePriority: value }
    : {};
}

/** 从补丁中提取峰谷全局字段（mode/multiplier/peakHours/holidays/workdays） */
function pickPeakConfig(patch: Record<string, unknown>): Partial<PetSettings> {
  const out: Partial<PetSettings> = {};
  const mode = patch.peakMode;
  if (mode === 'off' || mode === 'multiplier' || mode === 'explicit') {
    out.peakMode = mode;
  }
  const multiplier = patch.peakMultiplier;
  if (typeof multiplier === 'number' && Number.isFinite(multiplier) && multiplier >= 1) {
    out.peakMultiplier = multiplier;
  }
  if (Array.isArray(patch.peakHours)) {
    const spec: PeakHoursSpec = [];
    for (const seg of patch.peakHours) {
      const s = seg as Record<string, unknown>;
      const start = pickPriceNumber(s?.start);
      const end = pickPriceNumber(s?.end);
      if (end > start && end <= 24) {
        spec.push({ start, end });
      }
    }
    if (spec.length > 0) {
      out.peakHours = spec;
    }
  }
  /** 日期表提取（YYYY-MM-DD 字符串数组） */
  const dates = (raw: unknown): string[] | undefined => {
    if (!Array.isArray(raw)) {
      return undefined;
    }
    const list = raw.filter(
      (d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d),
    );
    return list;
  };
  const holidays = dates(patch.holidays);
  if (holidays !== undefined) {
    out.holidays = holidays;
  }
  const workdays = dates(patch.workdays);
  if (workdays !== undefined) {
    out.workdays = workdays;
  }
  return out;
}

/** /ide/pet-settings/rpc 入口：桌宠设置读取/更新（更新后推送桌宠窗口） */
export default async function idePetSettingsRpc(props: Props): Promise<IdePetSettingsRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : 'get';

  if (action === 'get') {
    // info 快照同时携带扫描出的皮肤包列表（内置 + userData 双轨，供设置页选择皮肤）
    return { ok: true, settings: getPetSettingsStore().buildSnapshot(), packs: collectPetPacks() };
  }

  if (action === 'update') {
    const patchRaw = body.patch;
    if (!patchRaw || typeof patchRaw !== 'object' || Array.isArray(patchRaw)) {
      return { ok: false, error: 'invalid-patch' };
    }
    // info 白名单收窄补丁：形态/布尔/数值/音频/价目/峰谷/结构化配置各组各取合法字段，未知字段静默丢弃
    const patch: Partial<PetSettings> = {
      ...pickSkin(patchRaw as Record<string, unknown>),
      ...pickVoiceAnnounceSourcePriority(patchRaw as Record<string, unknown>),
      ...pickBooleans(patchRaw as Record<string, unknown>),
      ...pickNumbers(patchRaw as Record<string, unknown>),
      ...pickSoundDataUrl(patchRaw as Record<string, unknown>),
      ...pickPricing(patchRaw as Record<string, unknown>),
      ...pickPricingCurrency(patchRaw as Record<string, unknown>),
      ...pickPeakConfig(patchRaw as Record<string, unknown>),
      ...pickStructuredFields(patchRaw as Record<string, unknown>),
    };
    if (Object.keys(patch).length === 0) {
      return { ok: false, error: 'no-valid-fields' };
    }
    const store = getPetSettingsStore();
    const configError = validateCurrencyConfig(store.getSettings(), patch);
    if (configError) {
      return { ok: false, error: configError };
    }
    store.updateSettings(patch);
    // info 写入成功后把最新快照推送桌宠窗口（即时生效：音量/气泡/尺寸/行为等）
    pushPetSettingsSnapshot();
    return { ok: true, settings: store.buildSnapshot() };
  }

  return { ok: false, error: 'invalid-action' };
}
