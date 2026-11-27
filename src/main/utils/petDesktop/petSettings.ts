import type { PriceCurrency, PriceMarkupMode } from '../../../shared/ide/petPricing';
import {
  DEFAULT_EVENTS_REFRESH,
  DEFAULT_PET_AI,
  DEFAULT_PET_INSTANCE,
  DEFAULT_PET_PHYSICS,
} from './petSettingsSchema';
import type {
  PetAiConfig,
  PetEventsRefreshConfig,
  PetInstanceConfig,
  PetPhysicsConfig,
} from './petSettingsSchema';

export type {
  PetAiConfig,
  PetDisplayCorner,
  PetDisplayMode,
  PetEventsRefreshConfig,
  PetInstanceConfig,
  PetModelRef,
  PetPhysicsConfig,
} from './petSettingsSchema';

export type { PriceCurrency };

/** 峰谷计价模式 */
export type PeakMode = 'off' | 'multiplier' | 'explicit';

/** 北京高峰时段定义（小时区间列表；区间含头不含尾） */
export type PeakHoursSpec = Array<{ start: number; end: number }>;

/** 模型价目（价目自身币种 / 百万 token；缓存读与写单价分离） */
export interface PetModelPrice {
  /** 价目录入币种（默认 USD；统计时按全局币种换算） */
  currency: PriceCurrency;
  /** 提供商运行时 key（平台目录去 ocp- 前缀；与 usage 事件 providerId 同源） */
  providerId: string;
  /** 提供商展示名（目录移除后回显用） */
  providerLabel?: string;
  /** 归一化模型 id（复合 id 的最后一段；与其他 provider 同名模型可匹配） */
  modelId: string;
  /** 模型展示名（目录移除后回显用） */
  modelLabel?: string;
  /** 是否允许同模型 id 跨 provider 共用该计价 */
  crossProvider: boolean;
  /** 加价模式（none=不加价） */
  markupMode: PriceMarkupMode;
  /** 加价数值（percent=百分比；multiplier=倍率；fixed=价目币种/百万 token） */
  markupValue: number;
  /** 输入（缓存未命中）单价 */
  input: number;
  /** 输出单价 */
  output: number;
  /** 缓存读取单价 */
  cacheRead: number;
  /** 缓存写入单价 */
  cacheWrite: number;
  /** 高峰输入单价（双套价目模式；四桶任一 > 0 即启用该模型独立双套价） */
  peakInput?: number;
  /** 高峰输出单价 */
  peakOutput?: number;
  /** 高峰缓存读取单价 */
  peakCacheRead?: number;
  /** 高峰缓存写入单价 */
  peakCacheWrite?: number;
  /** 该模型峰谷模式（设置后完全覆盖全局模式；缺省跟随全局） */
  peakMode?: PeakMode;
  /** 该模型独立高峰倍数（multiplier 模式下生效；缺省用全局倍数） */
  peakMultiplier?: number;
  /** 该模型独立高峰时段（缺省用全局时段） */
  peakHours?: PeakHoursSpec;
}

/** 全局默认高峰时段（9-12 / 14-18，与既有口径一致） */
export const DEFAULT_PEAK_HOURS: PeakHoursSpec = [
  { start: 9, end: 12 },
  { start: 14, end: 18 },
];

/** 内置中国法定节假日表（北京日期；2025-2027，依据国务院办公厅通知；逐年扩表） */
export const CN_STATUTORY_HOLIDAYS: string[] = [
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31',
  '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04',
  '2025-04-04', '2025-04-05', '2025-04-06',
  '2025-05-01', '2025-05-02', '2025-05-03', '2025-05-04', '2025-05-05',
  '2025-05-31', '2025-06-01', '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-04',
  '2025-10-05', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18',
  '2026-02-19', '2026-02-20', '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
  '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027（依据国务院历年发布规律预估，发布后核正）
  '2027-01-01', '2027-01-02', '2027-01-03',
  '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08',
  '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12',
  '2027-04-05', '2027-04-06', '2027-04-07',
  '2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09', '2027-06-10', '2027-06-11',
  '2027-09-15', '2027-09-16', '2027-09-17',
  '2027-10-01', '2027-10-02', '2027-10-03', '2027-10-04',
  '2027-10-05', '2027-10-06', '2027-10-07',
];

/** 内置调休补班日表（周末补班日；当天按工作日计峰谷） */
export const CN_STATUTORY_WORKDAYS: string[] = [
  // 2025
  '2025-01-26', '2025-02-08',
  '2025-04-27',
  '2025-09-28', '2025-10-11',
  // 2026
  '2026-02-14', '2026-02-28',
  '2026-04-07',
  '2026-05-09',
  '2026-09-20', '2026-10-10',
  // 2027（预估，发布后核正）
  '2027-01-31', '2027-02-14',
  '2027-04-10',
  '2027-05-08',
  '2027-09-12', '2027-10-09',
];

/** 宠物形态（whale=鲸鱼娘；orb=精灵球） */
export type PetSkin = 'whale' | 'orb';

/** 桌宠设置（主进程权威，electron-store 持久化；ide 设置页与桌宠共享读写） */
export interface PetSettings {
  /** 宠物形态（whale=鲸鱼娘；orb=精灵球） */
  skin: PetSkin;
  /** 总开关（false=禁用全部行为，窗口仍可手动开） */
  enabled: boolean;
  /** 提示音开关 */
  soundEnabled: boolean;
  /** 提示音音量（0-100） */
  soundVolume: number;
  /** 提示音自定义音频（dataURL；空=内置合成音） */
  soundDataUrl: string;
  /** 语音播报开关（审批/完成/失败等固定短句） */
  voiceAnnounceEnabled: boolean;
  /** 播报音源优先级（cue=预录短句优先；tts=当前朗读音色优先；音量跟随 TTS 设置） */
  voiceAnnounceSourcePriority: 'cue' | 'tts';
  /** 播报审批与等待输入 */
  voiceAnnounceApproval: boolean;
  /** 播报任务开工 */
  voiceAnnounceWorkStart: boolean;
  /** 播报任务完成与失败 */
  voiceAnnounceWorkEnd: boolean;
  /** 播报子任务终态 */
  voiceAnnounceSubtask: boolean;
  /** 播报长任务与休息提醒 */
  voiceAnnounceLongWork: boolean;
  /** 播报里程碑（提交/测试） */
  voiceAnnounceMilestone: boolean;
  /** 播报桌宠交互与小剧场 */
  voiceAnnounceInteraction: boolean;
  /** 工作输出气泡（打字机逐字打出当前动作） */
  workOutputBubble: boolean;
  /** 子代理/后台任务气泡 */
  subagentBubble: boolean;
  /** 提醒气泡总开关（番茄钟/深夜关怀/小剧场等） */
  bubbleNotice: boolean;
  /** 下载通知开关（完成/失败/操作结果/引擎异常） */
  downloadNotice: boolean;
  /** 番茄钟提醒开关 */
  pomodoroEnabled: boolean;
  /** 番茄钟间隔（分钟） */
  pomodoroMinutes: number;
  /** 深夜关怀开关（23:00-05:00） */
  nightCareEnabled: boolean;
  /** 深夜关怀间隔（分钟） */
  nightCareMinutes: number;
  /** 随机小剧场开关 */
  theaterEnabled: boolean;
  /** 尺寸（px） */
  size: number;
  /** 固定位置（两项均有值才生效；空=跟随角落） */
  posX: number | null;
  /** 固定位置 Y */
  posY: number | null;
  /** 点击通知后自动聚焦 ide 窗口并跳会话 */
  clickToIde: boolean;
  /** 联动启动（IDE 后端就绪后自动拉起桌宠窗口） */
  launchWithIde: boolean;
  /** 费用展示开关（完成气泡花费/看板） */
  costEnabled: boolean;
  /** 模型价目表（modelId → 三桶单价；费用计算唯一数据源） */
  pricing: PetModelPrice[];
  /** 全局统计币种（所有费用展示与统计统一按该币种） */
  pricingCurrency: PriceCurrency;
  /** 1 USD = ? CNY（默认 6.6693；<=0 表示未配置，CNY 选项不可用） */
  usdToCny: number;
  /** 峰谷计价模式（off=全按空闲价；multiplier=空闲价×倍数；explicit=按模型 peak* 双套价） */
  peakMode: PeakMode;
  /** 全局高峰倍数（multiplier 模式生效；>1 才有意义） */
  peakMultiplier: number;
  /** 全局高峰时段 */
  peakHours: PeakHoursSpec;
  /** 法定节假日表（北京日期 YYYY-MM-DD；当天整天空闲价；合并内置表） */
  holidays: string[];
  /** 调休补班日表（北京日期；周末补班日按工作日计峰谷；合并内置表） */
  workdays: string[];
  /** 宠物实例配置列表（多实例；存量单实例数据迁移时注入首只默认实例） */
  pets: PetInstanceConfig[];
  /** 物理引擎参数 */
  physics: PetPhysicsConfig;
  /** AI 双模型与对话配置 */
  ai: PetAiConfig;
  /** 事件刷新间隔（秒） */
  eventsRefreshSec: PetEventsRefreshConfig;
  /** 环境城市（天气/环境播报；空=自动定位） */
  environmentCity: string;
  /** 界面字体大小（px） */
  font: number;
  /** 系统通知开关 */
  notificationsEnabled: boolean;
  /** 窗口聚焦时仍发系统通知 */
  notifyWhenFocused: boolean;
}

/** 桌宠设置快照负载（设置变更经 pet-desktop:event 频道推送） */
export type PetSettingsSnapshot = {
  /** 全量设置（含多实例与物理/AI 配置） */
  settings: PetSettings;
  /** 宠物实例配置列表（注入默认实例后回传） */
  pets: PetInstanceConfig[];
  /** 已执行的一次性迁移标记 */
  migrations: Record<string, boolean>;
};

/**
 * 完整桌宠设置工厂（测试与渲染侧兜底复用）。
 *
 * 以主进程权威默认值为基准构造完整 PetSettings；overrides 覆盖任意字段。
 */
export const makeTestPetSettings = (overrides: Partial<PetSettings> = {}): PetSettings => ({
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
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
  pets: [DEFAULT_PET_INSTANCE],
  physics: DEFAULT_PET_PHYSICS,
  ai: DEFAULT_PET_AI,
  eventsRefreshSec: DEFAULT_EVENTS_REFRESH,
  environmentCity: '',
  font: 13,
  notificationsEnabled: true,
  notifyWhenFocused: false,
  ...overrides,
});
