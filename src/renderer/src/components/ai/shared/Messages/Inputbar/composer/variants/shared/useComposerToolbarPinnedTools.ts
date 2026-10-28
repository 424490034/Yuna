// info Composer 工具栏固定工具管理 Hook
// info 管理工具栏固定工具 ID 列表、自定义面板状态、默认值对比
// info 参考 useComposerToolbarPinnedTools 设计

import type { QuickPanelListItem } from '../../quickPanel/types';
import { SettingOutlined } from '@ant-design/icons';
import React, { useCallback, useMemo, useState } from 'react';
import { usePreference } from '../../../../../../../../hooks/usePreference';

// info 工具栏固定工具偏好键类型
type ComposerToolbarPinnedToolsKey = 'chat.input.toolbar.pinned_tools' | 'agent.input.toolbar.pinned_tools';

// info 默认固定工具 ID 列表
const DEFAULT_PINNED_TOOLS: Record<ComposerToolbarPinnedToolsKey, string[]> = {
  'chat.input.toolbar.pinned_tools': [
    'attachment',
    'web-search',
    'knowledge-base',
    'composer:plan-mode-toggle',
    'execution-mode',
  ],
  'agent.input.toolbar.pinned_tools': ['attachment', 'permission-mode'],
};

// info 单一入口点：管理 Composer 变体的固定工具栏工具偏好
// info 同时管理自定义面板的打开状态
export function useComposerToolbarPinnedTools(prefKey: ComposerToolbarPinnedToolsKey) {
  // info 替换 useState 为 usePreference 持久化
  const [pinnedIds, setPinnedIdsValue] = usePreference<string[]>(prefKey);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // info 使用默认值兜底
  const resolvedPinnedIds = useMemo(
    () => pinnedIds ?? DEFAULT_PINNED_TOOLS[prefKey] ?? [],
    [pinnedIds, prefKey],
  );

  // info 更新固定工具 ID 列表（usePreference 会自动持久化）
  const setPinnedIds = useCallback(
    (next: string[]) => {
      setPinnedIdsValue(next);
    },
    [setPinnedIdsValue],
  );

  // info 默认固定工具 ID 列表
  const defaultPinnedIds = useMemo(() => DEFAULT_PINNED_TOOLS[prefKey] ?? [], [prefKey]);

  // info 是否与默认值相同
  const isDefault = useMemo(
    () =>
      resolvedPinnedIds.length === defaultPinnedIds.length &&
      resolvedPinnedIds.every((id, i) => id === defaultPinnedIds[i]),
    [defaultPinnedIds, resolvedPinnedIds],
  );

  // info 重置为默认值
  const resetPinnedIds = useCallback(() => setPinnedIds([...defaultPinnedIds]), [defaultPinnedIds, setPinnedIds]);

  // info 自定义面板列表项（固定在 "+" 面板底部）
  const customizePanelItem = useMemo<QuickPanelListItem>(() => {
    const label = '自定义工具栏';
    return {
      id: 'composer:customize-toolbar',
      label,
      icon: React.createElement(SettingOutlined),
      fixedToBottom: true,
      action: () => setCustomizeOpen(true),
    };
  }, []);

  return {
    pinnedIds: resolvedPinnedIds,
    setPinnedIds,
    resetPinnedIds,
    isDefault,
    customizeOpen,
    setCustomizeOpen,
    customizePanelItem,
  };
}
