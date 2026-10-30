// info 模型编辑设置：思考档位与模型布尔开关的读写（失败回滚由设置服务保证）
import type { ThinkingLevel } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { THINKING_EFFORT_IDS } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { getBridgeState, refreshYunaSettings } from './modelBridgeCore';
import { postSettingsRpc } from './modelBridgeRpc';

// info 模型开关表键名
export type ModelSwitchMapKey = 'maxContextByModelId' | 'multimodalByModelId';

// info 读取思考档位：未配置或缺省时与 IDE 一致回落 high
export function readYunaModelThinkingLevel(modelId: string): ThinkingLevel {
  const raw = getBridgeState().snapshot?.models?.thinkingByModelId?.[modelId];
  if (raw === 'off') {
    return 'off';
  }
  return THINKING_EFFORT_IDS.includes(raw as Exclude<ThinkingLevel, 'off'>)
    ? (raw as ThinkingLevel)
    : 'high';
}

// info 读取模型布尔开关（缺省关闭）
export function readYunaModelSwitch(modelId: string, key: ModelSwitchMapKey): boolean {
  return getBridgeState().snapshot?.models?.[key]?.[modelId] === true;
}

// info 写入模型设置：整表合并写入成功后重取设置，保证面板与落盘一致
async function persistModelSettings(settings: {
  models: Record<string, unknown>;
}): Promise<boolean> {
  const response = await postSettingsRpc({ action: 'set', settings });
  if (!response || !response.ok) {
    return false;
  }
  await refreshYunaSettings();
  return true;
}

// info 写入某模型的思考档位（整表合并，避免覆盖其他模型配置）
export function setYunaModelThinkingLevel(
  modelId: string,
  level: ThinkingLevel,
): Promise<boolean> {
  const current = getBridgeState().snapshot?.models?.thinkingByModelId ?? {};
  return persistModelSettings({
    models: { thinkingByModelId: { ...current, [modelId]: level } },
  });
}

// info 写入某模型的布尔开关（更大上下文 / 多模态）
export function setYunaModelSwitch(
  modelId: string,
  key: ModelSwitchMapKey,
  on: boolean,
): Promise<boolean> {
  const current = getBridgeState().snapshot?.models?.[key] ?? {};
  return persistModelSettings({ models: { [key]: { ...current, [modelId]: on } } });
}
