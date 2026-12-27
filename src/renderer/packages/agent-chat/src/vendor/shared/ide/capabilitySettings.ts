// info IDE 工具能力设置契约（通用面板持久化域：capabilities）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  type Phase7CapabilitySettings,
} from './capabilityPhase7Settings';
import { normalizePhase7CapabilitySettings } from './capabilityPhase7Normalize';

/** 浏览器引擎：内置（IDE 自带浏览器窗口）/ 外置（独立浏览器实例） */
export type BrowserEngineMode = 'builtin' | 'external';

/** 外置浏览器登录态兼容字段：由专用资料目录开关派生 */
export type ExternalBrowserMode = 'auto' | 'dedicated';

/** 中继目标浏览器标识（对应 browser.relayBrowser 的命名浏览器） */
export type RelayBrowserId = 'chrome' | 'chromium' | 'edge' | 'brave' | 'helium';

/** 中继目标浏览器偏好：auto 自动识别 / 指定某个已安装浏览器 */
export type RelayBrowserPreference = 'auto' | RelayBrowserId;

/** 工具能力设置（浏览器引擎 + 外置登录态偏好） */
export type CapabilitySettings = {
  /** 浏览器引擎模式（决定注册外置浏览器工具还是使用内置浏览器工具） */
  browserEngine: BrowserEngineMode;
  /** 外置浏览器登录态兼容字段：由专用资料目录开关派生 */
  externalBrowserMode: ExternalBrowserMode;
  /** 用户主动启用 Yuna 专用资料目录 */
  useDedicatedProfile: boolean;
  /** 中继目标浏览器偏好（可选；旧设置缺省按 auto 处理） */
  relayBrowser?: RelayBrowserPreference;
  /** 七期能力设置（可选；旧设置文件缺省时读取安全默认） */
  phase7?: Phase7CapabilitySettings;
};

/** 工具能力设置默认值 */
export const DEFAULT_CAPABILITY_SETTINGS: CapabilitySettings = {
  browserEngine: 'builtin',
  externalBrowserMode: 'auto',
  useDedicatedProfile: false,
  relayBrowser: 'auto',
  phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
};

/** 外置浏览器登录态模式白名单 */
export const EXTERNAL_BROWSER_MODES: readonly ExternalBrowserMode[] = ['auto', 'dedicated'];

/** 浏览器引擎模式白名单 */
export const BROWSER_ENGINE_MODES: readonly BrowserEngineMode[] = ['builtin', 'external'];

/** 中继目标浏览器白名单（不含 auto） */
export const RELAY_BROWSER_IDS: readonly RelayBrowserId[] = [
  'chrome',
  'chromium',
  'edge',
  'brave',
  'helium',
];

/** 中继目标浏览器偏好白名单（含 auto） */
export const RELAY_BROWSER_PREFERENCES: readonly RelayBrowserPreference[] = [
  'auto',
  ...RELAY_BROWSER_IDS,
];

/** 归一化中继目标浏览器偏好：非法值回落 auto */
export function normalizeRelayBrowserPreference(raw: unknown): RelayBrowserPreference {
  if (
    typeof raw === 'string' &&
    (raw === 'auto' || RELAY_BROWSER_IDS.includes(raw as RelayBrowserId))
  ) {
    return raw as RelayBrowserPreference;
  }
  return 'auto';
}

/** 归一化浏览器引擎模式：非法值回落内置 */
export function normalizeBrowserEngineMode(raw: unknown): BrowserEngineMode {
  return raw === 'external' ? 'external' : 'builtin';
}

/** 归一化外置浏览器登录态模式：非法值回落 auto */
export function normalizeExternalBrowserMode(raw: unknown): ExternalBrowserMode {
  return raw === 'dedicated' ? 'dedicated' : 'auto';
}

/** 归一化专用资料目录开关：新字段优先，缺省读取旧登录态字段 */
function normalizeUseDedicatedProfile(obj: Record<string, unknown>): boolean {
  if (typeof obj.useDedicatedProfile === 'boolean') {
    return obj.useDedicatedProfile;
  }
  return normalizeExternalBrowserMode(obj.externalBrowserMode) === 'dedicated';
}

/** 归一化工具能力设置：保留用户选择的浏览器引擎，旧登录态字段迁到专用资料目录开关 */
export function normalizeCapabilitySettings(raw?: unknown): CapabilitySettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_CAPABILITY_SETTINGS,
      phase7: normalizePhase7CapabilitySettings(undefined),
    };
  }
  const obj = raw as Record<string, unknown>;
  const useDedicatedProfile = normalizeUseDedicatedProfile(obj);
  return {
    browserEngine: normalizeBrowserEngineMode(obj.browserEngine),
    externalBrowserMode: useDedicatedProfile ? 'dedicated' : 'auto',
    useDedicatedProfile,
    relayBrowser: normalizeRelayBrowserPreference(obj.relayBrowser),
    phase7: normalizePhase7CapabilitySettings(obj.phase7),
  };
}

/** 判定是否外置浏览器引擎 */
export function isExternalBrowserEngine(mode: BrowserEngineMode): boolean {
  return mode === 'external';
}

/** 单次浏览器调用使用的实时偏好快照 */
export interface BrowserInvocationPreferences {
  /** 用户选择的外置浏览器；auto 表示系统默认 Chromium */
  relayBrowser: RelayBrowserPreference;
  /** 本次调用是否只使用 Yuna 专用资料目录 */
  useDedicatedProfile: boolean;
}
