// info yuna 模型桥：把设置快照注入面板模型 props，并在发送时同步旧内核 modelId
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { message } from 'antd';
import type {
  LoadedSettingsSnapshot,
  ModelPickerItem,
  ModelPickerOptionsCapability,
  UserModelEntry,
} from '../panelEntry';
import {
  canUseYunaSettingsTransport,
  ensureYunaSettingsLoaded,
  getBridgeState,
  setYunaDefaultModel,
  subscribeBridgeState,
} from './modelBridgeCore';
import type { YunaModelBridgeStatus } from './modelBridgeCore';
import {
  readYunaModelSwitch,
  readYunaModelThinkingLevel,
  setYunaModelSwitch,
  setYunaModelThinkingLevel,
} from './modelBridgeOptions';
import { buildModelPickerItems } from './modelBridgeCatalog';
import type { Translate } from './modelBridgeCatalog';
import { stripPlatformModelsFromSnapshot } from './modelBridgePlatform';
import { subscribeYunaModelRefresh } from './modelBridgeRefresh';
import type { YunaPanelProps } from './types';

// info 模型桥对外返回
export interface YunaModelBridgeResult {
  // info 面板模型选择项（与 yuna 设置页同一派生口径）
  modelPickerItems: ModelPickerItem[];
  // info 当前默认模型 id（空表示尚未选择）
  defaultModel: string;
  // info 当前默认模型展示名
  selectedModelLabel: string;
  // info 是否存在已选中的有效模型（无模型仍可发送，由旧内核取默认账户）
  hasUsableModel: boolean;
  // info 设置加载状态
  status: YunaModelBridgeStatus;
  // info 加载/保存失败原因
  error: string | null;
  // info 模型保存进行中（用于胶囊/选择器 loading 与防重复触发）
  saving: boolean;
  // info 选择模型：写 yuna 设置并同步旧内核发送字段，失败抛错供调用方提示
  onModelChange: (modelId: string) => Promise<void>;
}

// info 从设置快照解析模型视觉能力（与 IDE 设置页同一判定口径）
function resolveModelVision(
  snapshot: LoadedSettingsSnapshot | null,
  modelId: string,
): boolean {
  const id = modelId.trim();
  if (!id || !snapshot) {
    return false;
  }
  const entries = Array.isArray(snapshot.models?.entries) ? snapshot.models.entries : [];
  if (entries.find((entry) => entry.id === id)?.supportsVision === true) {
    return true;
  }
  return snapshot.models?.multimodalByModelId?.[id] === true;
}

// info 组装模型桥 hook
export function useYunaModelBridge(params: {
  // info 面板翻译函数
  t: Translate;
  // info 当前线程模型覆盖（空=回落全局默认；不影响全局设置读写）
  threadModelId?: string;
}): YunaModelBridgeResult {
  const { t, threadModelId = '' } = params;
  const state = useSyncExternalStore(subscribeBridgeState, getBridgeState, getBridgeState);
  // info 全局模型保存中：写入期间禁用胶囊并展示 loading
  const [saving, setSaving] = useState(false);

  // info 首次挂载触发真实设置加载（无设置通道时不发请求）
  useEffect(() => {
    if (canUseYunaSettingsTransport()) {
      void ensureYunaSettingsLoaded();
    }
  }, []);

  // info 订阅设置/模型变更广播，卸载时取消（多组件共享一份壳订阅）
  useEffect(() => subscribeYunaModelRefresh(), []);

  // info 派生模型选择项
  const modelPickerItems = useMemo(
    () => buildModelPickerItems(state.snapshot, t),
    [state.snapshot, t],
  );

  // info 面板有效模型：线程覆盖优先，其次全局默认
  const effectiveModelId = useMemo(
    () => threadModelId.trim() || state.defaultModel,
    [state.defaultModel, threadModelId],
  );

  // info 派生当前模型展示名：选择项未命中时回落全量目录（停用提供商的已选模型仍回显名称，不裸显 id）
  const selectedModelLabel = useMemo(() => {
    const current = effectiveModelId.trim();
    if (!current) {
      return '';
    }
    const itemsHit = modelPickerItems.find((item) => item.id === current)?.label;
    if (itemsHit) {
      return itemsHit;
    }
    const entries: UserModelEntry[] = Array.isArray(state.snapshot?.models?.entries)
      ? state.snapshot.models.entries
      : [];
    const entry = entries.find((item) => item.id === current);
    if (!entry) {
      return current;
    }
    return (entry.displayName ?? '').trim() || entry.requestName || current;
  }, [effectiveModelId, modelPickerItems, state.snapshot]);

  // info 选择模型：写 yuna 设置（旧内核发送字段由发送包装同步读取）；失败抛错由调用方提示
  const onModelChange = useCallback(async (modelId: string): Promise<void> => {
    setSaving(true);
    try {
      const ok = await setYunaDefaultModel(modelId);
      if (!ok) {
        throw new Error('settings-save-failed');
      }
    } finally {
      setSaving(false);
    }
  }, []);

  return {
    modelPickerItems,
    defaultModel: effectiveModelId,
    selectedModelLabel,
    hasUsableModel:
      state.status === 'ready' &&
      modelPickerItems.length > 0 &&
      effectiveModelId.trim().length > 0,
    status: state.status,
    error: state.error,
    saving,
    onModelChange,
  };
}

// info 模型编辑能力：思考档位/更大上下文/多模态，直接读写共享设置快照
export function useYunaModelOptions(t: Translate): ModelPickerOptionsCapability {
  // info 订阅设置快照变化：编辑开关写入后驱动面板重新读取最新值
  useSyncExternalStore(subscribeBridgeState, getBridgeState, getBridgeState);
  return useMemo<ModelPickerOptionsCapability>(
    () => ({
      getThinkingLevel: (modelId) => readYunaModelThinkingLevel(modelId),
      onThinkingLevelChange: (modelId, level) => {
        void setYunaModelThinkingLevel(modelId, level).then((ok) => {
          if (!ok) {
            message.error(t('modelPicker.saveFailed'));
          }
        });
      },
      getMaxContext: (modelId) => readYunaModelSwitch(modelId, 'maxContextByModelId'),
      onMaxContextChange: (modelId, on) => {
        void setYunaModelSwitch(modelId, 'maxContextByModelId', on).then((ok) => {
          if (!ok) {
            message.error(t('modelPicker.saveFailed'));
          }
        });
      },
      getMultimodal: (modelId) => readYunaModelSwitch(modelId, 'multimodalByModelId'),
      onMultimodalChange: (modelId, on) => {
        void setYunaModelSwitch(modelId, 'multimodalByModelId', on).then((ok) => {
          if (!ok) {
            message.error(t('modelPicker.saveFailed'));
          }
        });
      },
    }),
    [t],
  );
}

// info 读取当前生效模型的图片输入能力（入口组件在 Provider 外传给面板）
// info 生效模型口径与面板胶囊/发送一致：线程模型覆盖优先，空则回落全局默认
export function useYunaModelVision(threadModelId = ''): boolean {
  const state = useSyncExternalStore(subscribeBridgeState, getBridgeState, getBridgeState);
  return useMemo(
    () => resolveModelVision(state.snapshot, threadModelId.trim() || state.defaultModel),
    [state.defaultModel, state.snapshot, threadModelId],
  );
}

// info 把加载到的设置快照注入宿主 yuna settings（补齐 applyLoadedSettings 降级链路）
export function useYunaSettingsBootstrap(params: {
  // info useSettings 提供的快照应用函数
  applyLoadedSettings?: (snapshot: LoadedSettingsSnapshot | undefined) => void;
}): void {
  const { applyLoadedSettings } = params;
  const state = useSyncExternalStore(subscribeBridgeState, getBridgeState, getBridgeState);

  // info 首次挂载触发真实设置加载（无设置通道时不发请求）
  useEffect(() => {
    if (canUseYunaSettingsTransport()) {
      void ensureYunaSettingsLoaded();
    }
  }, []);

  // info 订阅设置/模型变更广播，卸载时取消（多组件共享一份壳订阅）
  useEffect(() => subscribeYunaModelRefresh(), []);

  // info 快照就绪后注入 yuna settings（模型/Agent/外观等域全部生效）；平台派生条目剥离，避免回灌落盘
  useEffect(() => {
    if (state.snapshot) {
      applyLoadedSettings?.(stripPlatformModelsFromSnapshot(state.snapshot));
    }
  }, [state.snapshot, applyLoadedSettings]);
}

// info 面板模型 props 子集（供宿主显式装配模型选择 UI）
export type YunaPanelModelProps = Pick<
  YunaPanelProps,
  'defaultModel' | 'modelPickerItems' | 'onModelChange'
>;

// info 模型桥核心能力门面（设置壳、发送包装与纯派生）
export {
  createYunaSettingsShell,
  ensureYunaSettingsLoaded,
  readSelectedModelId,
  refreshYunaSettings,
  sendWithSelectedModel,
  setYunaDefaultModel,
} from './modelBridgeCore';
export { subscribeYunaModelRefresh } from './modelBridgeRefresh';
export { buildModelPickerItems, resolveDefaultModel } from './modelBridgeCatalog';
