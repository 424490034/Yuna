// info Feature 用户级开关
// info 通过 electron-store 持久化，支持全局禁用和逐 Feature 开关

import { store } from '../../nodeServer/store/basicsModel';
import { StoreStorageKey } from '../../../consts';

// info 单个 Feature 的配置
export interface FeatureSetting {
  name: string;
  enabled: boolean;
}

// info Feature 全局配置
export interface FeatureSettings {
  disableAll: boolean;
  features: Record<string, { enabled?: boolean }>;
}

// info 默认配置（全部启用）
function defaultSettings(): FeatureSettings {
  return { disableAll: false, features: {} };
}

// info 获取 Feature 配置
export function getFeatureSettings(): FeatureSettings {
  try {
    const saved = store.get<Record<string, unknown>>(StoreStorageKey.FeatureSettingsStore);
    if (saved && typeof saved === 'object') {
      return {
        disableAll: (saved as Record<string, unknown>).disableAll === true,
        features: ((saved as Record<string, unknown>).features as Record<string, { enabled?: boolean }>) || {},
      };
    }
  } catch {
    // 读取失败使用默认值
  }
  return defaultSettings();
}

// info 保存 Feature 配置
function saveFeatureSettings(settings: FeatureSettings): void {
  store.set(StoreStorageKey.FeatureSettingsStore, settings);
}

// info 更新 Feature 配置
export function updateFeatureSettings(patch: Partial<FeatureSettings>): void {
  const current = getFeatureSettings();
  Object.assign(current, patch);
  saveFeatureSettings(current);
}

// info 更新单个 Feature 启用状态
export function setFeatureEnabled(name: string, enabled: boolean): void {
  const current = getFeatureSettings();
  if (!current.features[name]) {
    current.features[name] = {};
  }
  current.features[name].enabled = enabled;
  saveFeatureSettings(current);
}

// info 设置全局禁用
export function setDisableAll(disable: boolean): void {
  const current = getFeatureSettings();
  current.disableAll = disable;
  saveFeatureSettings(current);
}

// info 重置为默认
export function resetFeatureSettings(): void {
  saveFeatureSettings(defaultSettings());
}

// info 检查 Feature 是否启用
export function isFeatureEnabled(name: string): boolean {
  const settings = getFeatureSettings();
  if (settings.disableAll) return false;
  const feature = settings.features[name];
  return feature?.enabled !== false;
}
