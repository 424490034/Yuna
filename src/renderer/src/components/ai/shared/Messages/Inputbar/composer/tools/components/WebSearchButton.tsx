// info 网络搜索按钮 — 注册网络搜索开关启动器，点击后切换助手联网搜索状态
// info 参考 WebSearchButton 适配

import React, { useCallback, useEffect, useMemo } from 'react';
import { GlobalOutlined } from '@ant-design/icons';
import { WEB_SEARCH_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import type { ToolLauncherApi } from '../../toolRuntime/types';

// info 网络搜索按钮 Props
interface WebSearchButtonProps {
  // info 助手 ID
  assistantId: string;
  // info 启动器 API
  launcher: ToolLauncherApi;
  // info 网络搜索启用状态
  webSearchEnabled: boolean;
  // info 设置网络搜索启用状态
  setWebSearchEnabled: React.Dispatch<React.SetStateAction<boolean>>;
}

// info 网络搜索工具运行时组件（Headless）
// info 渲染 null，仅通过 useEffect 注册启动器
export const WebSearchToolRuntime: React.FC<WebSearchButtonProps> = (props) => {
  const { assistantId: _assistantId, launcher, webSearchEnabled, setWebSearchEnabled } = props;

  // info TODO: 检查模型是否支持网络搜索
  // info 当前默认为支持，后续通过 canModelUseAssistantWebSearch 判断
  const canUseWebSearch = true;

  // info TODO: 检查是否有可用的搜索后端
  // info 当前默认为 true，后续通过搜索引擎配置判断
  const hasSearchBackend = true;

  // info 是否禁用
  const isDisabled = useMemo(() => {
    if (!hasSearchBackend) return false;
    if (!canUseWebSearch) return true;
    return false;
  }, [canUseWebSearch, hasSearchBackend]);

  // info 禁用原因
  const disabledReason = useMemo(() => {
    if (!webSearchEnabled && hasSearchBackend) {
      if (!canUseWebSearch) {
        return '当前模型不支持网络搜索功能';
      }
      return undefined;
    }
    return undefined;
  }, [canUseWebSearch, webSearchEnabled, hasSearchBackend]);

  // info 切换网络搜索
  const handleToggle = useCallback(() => {
    if (disabledReason) return;
    setWebSearchEnabled((prev) => !prev);
  }, [disabledReason, setWebSearchEnabled]);

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...WEB_SEARCH_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: '网络搜索',
        description: '',
        icon: <GlobalOutlined />,
        active: webSearchEnabled,
        disabled: isDisabled,
        disabledReason,
        action: ({ inputAdapter }) => {
          handleToggle();
          // info 恢复输入焦点
          window.requestAnimationFrame(() => inputAdapter?.focus?.());
        },
      },
    ]);

    return () => {
      disposeLauncher();
    };
  }, [disabledReason, webSearchEnabled, handleToggle, isDisabled, launcher]);

  return null;
};