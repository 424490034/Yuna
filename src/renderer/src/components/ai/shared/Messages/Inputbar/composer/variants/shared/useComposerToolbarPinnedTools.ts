// info Composer 工具栏固定工具管理 Hook
// info 管理工具栏固定工具 ID 列表、自定义面板状态、默认值对比
// info 基于 Cherry Studio useComposerToolbarPinnedTools 设计迁移

import type { QuickPanelListItem } from '../../quickPanel/types';
import { SettingOutlined } from '@ant-design/icons';
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

// info 工具栏固定工具偏好键类型
type ComposerToolbarPinnedToolsKey = 'chat.input.toolbar.pinned_tools' | 'agent.input.toolbar.pinned_tools';

// info 默认固定工具 ID 列表
// info TODO: 从 @/shared/data/preference/preferenceUtils 的 getDefaultValue 获取
const DEFAULT_PINNED_TOOLS: Record<ComposerToolbarPinnedToolsKey, string[]> = {
  'chat.input.toolbar.pinned_tools': ['attachment', 'web-search', 'knowledge-base'],
  'agent.input.toolbar.pinned_tools': ['attachment', 'permission-mode'],
};

// info 固定工具 ID 列表（按作用域）
// info TODO: 接入 usePreference 持久化存储
const getPinnedToolIds = (prefKey: ComposerToolbarPinnedToolsKey): string[] => {
  // info TODO: 从 localStorage 或偏好存储读取持久化数据
  return DEFAULT_PINNED_TOOLS[prefKey] ?? [];
};

// info 持久化固定工具 ID 列表
// info TODO: 接入 usePreference 持久化存储
const persistPinnedToolIds = async (_prefKey: ComposerToolbarPinnedToolsKey, _ids: string[]): Promise<void> => {
  // info TODO: 写入 localStorage 或偏好存储
};

// info 单一入口点：管理 Composer 变体的固定工具栏工具偏好
// info 同时管理自定义面板的打开状态
export function useComposerToolbarPinnedTools(prefKey: ComposerToolbarPinnedToolsKey) {
  const { t } = useTranslation();
  const [pinnedIds, setPinnedIdsState] = useState<string[]>(() => getPinnedToolIds(prefKey));
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // info 更新固定工具 ID 列表
  const setPinnedIds = useCallback(
    (next: string[]) => {
      setPinnedIdsState(next);
      void persistPinnedToolIds(prefKey, next).catch(() => {
        // info TODO: 接入 toast 错误提示
        console.error('Failed to persist pinned tools');
      });
    },
    [prefKey],
  );

  // info 默认固定工具 ID 列表
  const defaultPinnedIds = useMemo(() => DEFAULT_PINNED_TOOLS[prefKey] ?? [], [prefKey]);

  // info 是否与默认值相同
  const isDefault = useMemo(
    () =>
      pinnedIds.length === defaultPinnedIds.length &&
      pinnedIds.every((id, i) => id === defaultPinnedIds[i]),
    [defaultPinnedIds, pinnedIds],
  );

  // info 重置为默认值
  const resetPinnedIds = useCallback(() => setPinnedIds([...defaultPinnedIds]), [defaultPinnedIds, setPinnedIds]);

  // info 自定义面板列表项（固定在 "+" 面板底部）
  const customizePanelItem = useMemo<QuickPanelListItem>(() => {
    const label = t('chat.input.toolbar.customize');
    return {
      id: 'composer:customize-toolbar',
      label,
      icon: React.createElement(SettingOutlined),
      fixedToBottom: true,
      action: () => setCustomizeOpen(true),
    };
  }, [t]);

  return {
    pinnedIds,
    setPinnedIds,
    resetPinnedIds,
    isDefault,
    customizeOpen,
    setCustomizeOpen,
    customizePanelItem,
  };
}