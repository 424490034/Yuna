/**
 * petSettingsDefaults — 桌宠设置完整默认值唯一来源。
 *
 * 主进程 store 默认值、测试工厂与渲染侧兜底均从本模块派生，
 * 避免多份字面量默认值各自维护产生漂移。
 */
import type { PeakHoursSpec, PetSettings } from './petSettings';
import {
  DEFAULT_EVENTS_REFRESH,
  DEFAULT_PET_AI,
  DEFAULT_PET_INSTANCE,
  DEFAULT_PET_PHYSICS,
} from './petSettingsSchema';

/** 全局默认高峰时段（9-12 / 14-18，与既有口径一致） */
export const DEFAULT_PEAK_HOURS: PeakHoursSpec = [
  { start: 9, end: 12 },
  { start: 14, end: 18 },
];

/** 桌宠设置完整默认值（store 默认值 / 测试工厂 / 渲染侧兜底的单一默认源） */
export const DEFAULT_PET_SETTINGS: PetSettings = {
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  clickSoundEnabled: true,
  voiceAnnounceEnabled: true,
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
  pets: [DEFAULT_PET_INSTANCE],
  physics: DEFAULT_PET_PHYSICS,
  ai: DEFAULT_PET_AI,
  eventsRefreshSec: DEFAULT_EVENTS_REFRESH,
  environmentCity: '',
  font: 13,
  notificationsEnabled: true,
  notifyWhenFocused: false,
};

/**
 * 完整桌宠设置工厂（测试与渲染侧兜底复用）。
 *
 * 以唯一默认源 DEFAULT_PET_SETTINGS 构造完整 PetSettings；overrides 覆盖任意字段。
 */
export const makeTestPetSettings = (overrides: Partial<PetSettings> = {}): PetSettings => ({
  ...DEFAULT_PET_SETTINGS,
  ...overrides,
});
