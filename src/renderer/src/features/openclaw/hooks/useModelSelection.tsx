import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MenuProps } from 'antd';
import styled from 'styled-components';
import { useProviderStore } from '../stores/providers';
import { useProviderSnapshot } from './useProviderSnapshot';
import { useIdeLocalProviders } from './useIdeLocalProviders';
import { getModelIconPath } from '../lib/model-icons';

// info 模型图标（固定尺寸，避免各调用处内联样式）
const ModelIconImg = styled.img`
  width: 18px;
  height: 18px;
`;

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

  // info 读取 Yuna IDE 本地提供商与模型条目（路由不可达时为空列表，不影响 OpenClaw 账户）
  const { providers: localProviders, entries: localEntries } = useIdeLocalProviders();

  // info 计算默认模型 key（优先 defaultAccountId 对应的账户）
  // info 使用 accountId/modelId 格式，确保不同 provider 的同名模型可区分
  // info 无 OpenClaw 账户默认时回退到首个本地模型条目（key = UserModelEntry.id）
  const defaultModel = useMemo(() => {
    const da =
      defaultAccountId &&
      accounts.find((a) => a.id === defaultAccountId && a.enabled && a.model);
    if (da) return buildModelKey(da.id, extractModelName(da.model!));
    const fe = accounts.find((a) => a.enabled && a.model);
    if (fe) return buildModelKey(fe.id, extractModelName(fe.model!));
    if (localEntries.length > 0) return localEntries[0].id;
    return '';
  }, [accounts, defaultAccountId, localEntries]);

  // info 当前选中模型（初始值从默认账户获取）
  const [selectedModelId, setSelectedModelId] = useState(() => defaultModel);

  // info 当 accounts 异步加载完成后同步默认选中
  useEffect(() => {
    if (!selectedModelId && defaultModel) {
      setSelectedModelId(defaultModel);
    }
  }, [selectedModelId, defaultModel]);

  // info 模型下拉菜单项：OpenClaw 账户在前，Yuna 本地模型以分组追加在后
  // info OpenClaw 菜单项 key 使用 accountId/modelId 格式，后端 parseModelRef 可解析此格式
  // info 本地模型菜单项 key 使用 UserModelEntry.id（冻结契约），后端经本地回退解析
  // info 合并后按 key 去重，保证两种来源不冲突
  const modelMenuItems = useMemo(() => {
    // info 构建 OpenClaw 账户模型项（仅已启用账户，展开 customModels 中的所有模型）
    const accountItems = accounts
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
          icon: <ModelIconImg src={iconPath} alt="" className="dark:invert" />,
          label: modelId,
        }));
      });

    // info 构建 Yuna 本地模型项（冻结契约：key = UserModelEntry.id）
    // info 图标按归属提供商范式匹配，未匹配时回退 custom 默认图标
    const localItems = localEntries.map((entry) => {
      const provider = localProviders.find((p) => p.id === entry.providerId);
      return {
        key: entry.id,
        icon: (
          <ModelIconImg
            src={getModelIconPath(provider?.paradigm)}
            alt=""
            className="dark:invert"
          />
        ),
        label: entry.displayName || entry.requestName,
      };
    });

    // info 合并并按 key 去重（先账户后本地，保持稳定顺序）
    const merged: NonNullable<MenuProps['items']> = [];
    const seenKeys = new Set<string>();
    for (const item of accountItems) {
      if (!item) continue;
      const key = (item as { key?: unknown }).key;
      if (typeof key !== 'string' || !key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push(item);
    }
    // info 有本地模型时以「分隔线 + 分组」追加（空分组不渲染）
    if (localItems.length > 0) {
      const dedupedLocal: NonNullable<MenuProps['items']> = [];
      for (const item of localItems) {
        if (!item) continue;
        const key = (item as { key?: unknown }).key;
        if (typeof key !== 'string' || !key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        dedupedLocal.push(item);
      }
      if (dedupedLocal.length > 0) {
        merged.push({ type: 'divider' });
        merged.push({ type: 'group', label: 'Yuna 本地模型', children: dedupedLocal });
      }
    }
    return merged;
  }, [accounts, localProviders, localEntries]);

  // info 模型切换回调（兼容 antd Menu onClick 签名）
  const handleModelChange = useCallback(
    (info: Parameters<NonNullable<MenuProps['onClick']>>[0]) => {
      setSelectedModelId(info.key);
    },
    [],
  );

  // info 当前选中模型显示名称
  // info OpenClaw 模型从 accountId/modelId 中提取纯模型名；本地模型直接展示 displayName/requestName
  const selectedModelLabel = useMemo(() => {
    if (!selectedModelId) return '未选择模型';
    // info 本地模型 key 为 UserModelEntry.id（不含斜杠），优先展示显示名称
    if (!selectedModelId.includes('/')) {
      const entry = localEntries.find((e) => e.id === selectedModelId);
      if (entry) return entry.displayName || entry.requestName;
    }
    return extractModelName(selectedModelId);
  }, [selectedModelId, localEntries]);

  // info 判断当前选中模型是否支持视觉/多模态（控制附件显隐）
  // info OpenClaw 模型以账户「多模态」开关（metadata.enableVision）为唯一依据，默认关闭
  // info 本地模型以条目 supportsVision（IDE 设置页桥接透传）为依据，默认关闭
  // info 通过「是否含斜杠」区分两种来源：本地 key 为 UserModelEntry.id（无斜杠）
  const isVisionModel = useMemo(() => {
    if (!selectedModelId) return false;
    // info 本地模型：直接从本地条目读取 supportsVision
    if (!selectedModelId.includes('/')) {
      const entry = localEntries.find((e) => e.id === selectedModelId);
      return entry?.supportsVision === true;
    }
    // info OpenClaw 账户模型：解析 accountId 定位账户多模态开关
    const accountId = extractAccountId(selectedModelId);
    if (!accountId) return false;
    const account = accounts.find((a) => a.id === accountId && a.enabled);
    return account?.metadata?.enableVision === true;
  }, [accounts, selectedModelId, localEntries]);

  return {
    modelMenuItems,
    selectedModelId,
    selectedModelLabel,
    isVisionModel,
    handleModelChange,
  };
}
