import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MenuProps } from 'antd';
import { useProviderStore } from '../stores/providers';
import { useProviderSnapshot } from './useProviderSnapshot';
import { getModelIconPath } from '../lib/model-icons';

// info useModelSelection 返回值
export interface ModelSelectionResult {
  // info 模型菜单项列表（兼容 antd Dropdown menu.items）
  modelMenuItems: NonNullable<MenuProps['items']>;
  // info 当前选中模型 ID
  selectedModelId: string;
  // info 当前选中模型显示名称
  selectedModelLabel: string;
  // info 当前选中模型是否支持视觉/多模态（控制输入框附件显隐）
  isVisionModel: boolean;
  // info 模型切换回调（兼容 antd Menu onClick 签名）
  handleModelChange: NonNullable<MenuProps['onClick']>;
}

// info 从 modelRef 中提取纯模型名（如 "zai/glm-5-turbo" -> "glm-5-turbo"）
function extractModelName(modelRef: string): string {
  const idx = modelRef.lastIndexOf('/');
  return idx >= 0 ? modelRef.slice(idx + 1) : modelRef;
}

// info 构建唯一模型标识（accountId/modelId 格式，确保不同 provider 的同名模型可区分）
function buildModelKey(accountId: string, modelId: string): string {
  return `${accountId}/${modelId}`;
}

// info 从模型 key 中提取 accountId（如 "account-xxx/glm-5-turbo" -> "account-xxx"）
function extractAccountId(modelKey: string): string {
  const idx = modelKey.indexOf('/');
  return idx > 0 ? modelKey.slice(0, idx) : '';
}

// info 通用模型选择管理 Hook
// info 管理 Provider 快照加载、模型列表构建、选中状态
// info 适用于 Edge AiSidebar、TerminalAiDrawer 等需要模型选择的场景
export function useModelSelection(): ModelSelectionResult {
  // info 加载 Provider 快照数据到 store
  const { refreshSnapshot } = useProviderSnapshot();

  useEffect(() => {
    void refreshSnapshot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // info 读取已配置账户和默认账户 ID
  const accounts = useProviderStore((s) => s.accounts);
  const defaultAccountId = useProviderStore((s) => s.defaultAccountId);

  // info 计算默认模型 key（优先 defaultAccountId 对应的账户）
  // info 使用 accountId/modelId 格式，确保不同 provider 的同名模型可区分
  const defaultModel = useMemo(() => {
    const da =
      defaultAccountId &&
      accounts.find((a) => a.id === defaultAccountId && a.enabled && a.model);
    if (da) return buildModelKey(da.id, extractModelName(da.model!));
    const fe = accounts.find((a) => a.enabled && a.model);
    return fe ? buildModelKey(fe.id, extractModelName(fe.model!)) : '';
  }, [accounts, defaultAccountId]);

  // info 当前选中模型（初始值从默认账户获取）
  const [selectedModelId, setSelectedModelId] = useState(() => defaultModel);

  // info 当 accounts 异步加载完成后同步默认选中
  useEffect(() => {
    if (!selectedModelId && defaultModel) {
      setSelectedModelId(defaultModel);
    }
  }, [selectedModelId, defaultModel]);

  // info 模型下拉菜单项（仅已启用的账户，展开 customModels 中的所有模型）
  // info 菜单项 key 使用 accountId/modelId 格式，确保不同 provider 的同名模型可区分
  // info 后端 resolveRuntimeConfigForAccount 优先级 5（parseModelRef）可解析此格式
  const modelMenuItems = useMemo(
    () =>
      accounts
        .filter((a) => a.enabled && (a.model || a.metadata?.customModels?.length))
        .flatMap((a) => {
          // info 根据账户 vendorId 获取对应模型图标
          const iconPath = getModelIconPath(a.vendorId);
          // info 优先展开 customModels，没有时回退到单个 model
          // info customModels 和 account.model 在 store 中已剥离 provider 前缀
          const modelIds = a.metadata?.customModels?.length
            ? a.metadata.customModels
            : a.model
              ? [a.model]
              : [];
          return modelIds.map((modelId) => ({
            key: buildModelKey(a.id, modelId),
            icon: (
              <img
                src={iconPath}
                alt=""
                className="dark:invert"
                style={{ width: 18, height: 18 }}
              />
            ),
            label: modelId,
          }));
        }),
    [accounts],
  );

  // info 模型切换回调（兼容 antd Menu onClick 签名）
  const handleModelChange = useCallback(
    (info: Parameters<NonNullable<MenuProps['onClick']>>[0]) => {
      setSelectedModelId(info.key);
    },
    [],
  );

  // info 当前选中模型显示名称（从 accountId/modelId 中提取纯模型名用于显示）
  const selectedModelLabel = selectedModelId
    ? extractModelName(selectedModelId)
    : '未选择模型';

  // info 判断当前选中模型是否支持视觉/多模态（控制附件显隐）
  // info 以账户「多模态」开关（metadata.enableVision）为唯一依据，默认关闭
  // info 避免按 vendor 默认值误判（如 glm-5.1 被误判为视觉，导致 image_url 触发 400）
  // info 从 selectedModelId（accountId/modelId 格式）中解析 accountId，直接定位账户
  const isVisionModel = useMemo(() => {
    if (!selectedModelId) return false;
    const accountId = extractAccountId(selectedModelId);
    if (!accountId) return false;
    const account = accounts.find((a) => a.id === accountId && a.enabled);
    return account?.metadata?.enableVision === true;
  }, [accounts, selectedModelId]);

  return {
    modelMenuItems,
    selectedModelId,
    selectedModelLabel,
    isVisionModel,
    handleModelChange,
  };
}
