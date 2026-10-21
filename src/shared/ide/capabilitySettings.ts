// info IDE 工具能力设置契约（通用面板持久化域：capabilities）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

/** 浏览器引擎：内置（IDE 自带浏览器窗口）/ 外置（独立 Chromium 实例） */
export type BrowserEngineMode = 'builtin' | 'external';

/** 工具能力设置（浏览器引擎 + 电脑操作开关） */
export type CapabilitySettings = {
  /** 浏览器引擎模式 */
  browserEngine: BrowserEngineMode;
  /** 电脑操作（桌面控制）是否开启 */
  computerEnabled: boolean;
};

/** 工具能力设置默认值 */
export const DEFAULT_CAPABILITY_SETTINGS: CapabilitySettings = {
  browserEngine: 'builtin',
  computerEnabled: false,
};

/** 浏览器引擎模式白名单 */
export const BROWSER_ENGINE_MODES: readonly BrowserEngineMode[] = ['builtin', 'external'];

/** 归一化浏览器引擎模式：非法值回落内置 */
export function normalizeBrowserEngineMode(raw: unknown): BrowserEngineMode {
  return raw === 'external' ? 'external' : 'builtin';
}

/** 归一化工具能力设置：非法字段回落默认值 */
export function normalizeCapabilitySettings(raw?: unknown): CapabilitySettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_CAPABILITY_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    browserEngine: normalizeBrowserEngineMode(obj.browserEngine),
    computerEnabled: obj.computerEnabled === true,
  };
}

/** 判定是否外置浏览器引擎 */
export function isExternalBrowserEngine(mode: BrowserEngineMode): boolean {
  return mode === 'external';
}
