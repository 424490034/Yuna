/**
 * Persistent Storage
 * Electron-store wrapper for application settings
 */

import { randomBytes } from 'crypto';

// Lazy-load electron-store (ESM module)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let settingsStoreInstance: any = null;

/**
 * Generate a random token for gateway authentication
 */
function generateToken(): string {
  return `yuanx-${randomBytes(16).toString('hex')}`;
}

/**
 * Application settings schema
 */
export interface AppSettings {
  // info 主题设置
  theme: 'light' | 'dark' | 'system';

  // info Gateway 配置
  gatewayAutoStart: boolean;
  gatewayPort: number;
  gatewayToken: string;
  proxyEnabled: boolean;
  proxyServer: string;
  proxyHttpServer: string;
  proxyHttpsServer: string;
  proxyAllServer: string;
  proxyBypassRules: string;
  // info 内存搜索 FTS 迁移版本号
  memorySearchFtsMigrationVersion: number;

  // info UI 状态
  sidebarCollapsed: boolean;
  devModeUnlocked: boolean;

  // info 工作区标签（按工作区路径存储用户自定义标签）
  workspaceLabels: Record<string, string>;

  // info 引导设置完成标记
  setupComplete: boolean;

  // info 预设
  selectedBundles: string[];
  enabledSkills: string[];
  disabledSkills: string[];
}

/** 获取 Gateway 端口（统一使用 18789） */
function getDefaultGatewayPort(): number {
  return 18789;
}

function createDefaultSettings(): AppSettings {
  return {
    // info 主题设置
    theme: 'system',

    // info Gateway 配置
    gatewayAutoStart: false,
    gatewayPort: getDefaultGatewayPort(),
    gatewayToken: generateToken(),
    proxyEnabled: false,
    proxyServer: '',
    proxyHttpServer: '',
    proxyHttpsServer: '',
    proxyAllServer: '',
    proxyBypassRules: '<local>;localhost;127.0.0.1;::1',
    // info 内存搜索 FTS 迁移版本号
    memorySearchFtsMigrationVersion: 0,

    // info UI 状态
    sidebarCollapsed: false,
    devModeUnlocked: false,

    // info 工作区标签
    workspaceLabels: {},

    // info 引导设置完成标记
    setupComplete: false,

    // info 预设
    selectedBundles: ['productivity', 'developer'],
    enabledSkills: [],
    disabledSkills: [],
  };
}

/**
 * Get the settings store instance (lazy initialization)
 */
async function getSettingsStore() {
  if (!settingsStoreInstance) {
    const Store = (await import('electron-store')).default;
    settingsStoreInstance = new Store<AppSettings>({
      name: 'settings',
      defaults: createDefaultSettings(),
    });

    // 迁移：将旧的端口值（如 15789）统一更新为 18789
    const currentPort = settingsStoreInstance.get('gatewayPort');
    if (currentPort !== 18789) {
      settingsStoreInstance.set('gatewayPort', 18789);
    }
  }
  return settingsStoreInstance;
}

/**
 * Get a setting value
 */
export async function getSetting<K extends keyof AppSettings>(
  key: K,
): Promise<AppSettings[K]> {
  const store = await getSettingsStore();
  return store.get(key);
}

/**
 * Set a setting value
 */
export async function setSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K],
): Promise<void> {
  const store = await getSettingsStore();
  store.set(key, value);
}

/**
 * Get all settings
 */
export async function getAllSettings(): Promise<AppSettings> {
  const store = await getSettingsStore();
  return store.store;
}

/**
 * Reset settings to defaults
 */
export async function resetSettings(): Promise<void> {
  const store = await getSettingsStore();
  store.clear();
}

/**
 * Export settings to JSON
 */
export async function exportSettings(): Promise<string> {
  const store = await getSettingsStore();
  return JSON.stringify(store.store, null, 2);
}

/**
 * Import settings from JSON
 */
export async function importSettings(json: string): Promise<void> {
  try {
    const settings = JSON.parse(json);
    const store = await getSettingsStore();
    store.set(settings);
  } catch {
    throw new Error('Invalid settings JSON');
  }
}
