// info Feature 设置 API handler
import {
  getFeatureSettings,
  setFeatureEnabled,
  setDisableAll,
  resetFeatureSettings,
} from '../../../../aiRuntime/core/featureSettings';
import { INTERNAL_FEATURES } from '../../../../aiHelper/ai/feature';
import { FEATURE_DESCRIPTIONS } from './descriptions';

// info 列出所有 Feature 及其配置
export async function listSettingsHandler(): Promise<{ data: unknown }> {
  const settings = getFeatureSettings();
  const features = INTERNAL_FEATURES.map((f) => {
    const desc = FEATURE_DESCRIPTIONS[f.name];
    return {
      name: f.name,
      displayName: desc?.name || f.name,
      description: desc?.description || '',
      enabled: settings.features[f.name]?.enabled !== false,
      defaultEnabled: desc?.defaultEnabled ?? true,
    };
  });
  return { data: { disableAll: settings.disableAll, features } };
}

// info 更新单个 Feature 启用状态
export async function updateSettingHandler({
  requestBody,
}: {
  requestBody: { body: { name: string; enabled: boolean } };
}): Promise<{ data: unknown }> {
  const { name, enabled } = requestBody.body;
  setFeatureEnabled(name, enabled);
  return { data: { ok: true } };
}

// info 设置全局禁用
export async function setDisableAllHandler({
  requestBody,
}: {
  requestBody: { body: { disableAll: boolean } };
}): Promise<{ data: unknown }> {
  setDisableAll(requestBody.body.disableAll);
  return { data: { ok: true } };
}

// info 重置为默认
export async function resetSettingsHandler(): Promise<{ data: unknown }> {
  resetFeatureSettings();
  return { data: { ok: true } };
}
