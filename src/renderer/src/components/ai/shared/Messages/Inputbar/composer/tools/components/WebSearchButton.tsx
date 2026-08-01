// info 网络搜索按钮 — 注册网络搜索开关启动器，点击后切换助手联网搜索状态
// info 基于 Cherry Studio WebSearchButton 设计迁移，适配 yuan-platform 技术栈

import React, { useCallback, useEffect, useMemo } from 'react';
import { GlobalOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { WEB_SEARCH_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import type { ToolLauncherApi } from '../../toolRuntime/types';

// info 网络搜索按钮 Props
interface WebSearchButtonProps {
  // info 助手 ID
  assistantId: string;
  // info 启动器 API
  launcher: ToolLauncherApi;
}

// info 网络搜索工具运行时组件（Headless）
// info 渲染 null，仅通过 useEffect 注册启动器
export const WebSearchToolRuntime: React.FC<WebSearchButtonProps> = (props) => {
  const { assistantId: _assistantId, launcher } = props;
  const { t } = useTranslation();

  // info TODO: 从助手状态中获取 enableWebSearch
  // info 当前使用本地状态，后续与 useAssistant hook 集成
  const enableWebSearch = false;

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
    if (!enableWebSearch && hasSearchBackend) {
      if (!canUseWebSearch) {
        return t('chat.input.web_search.builtin.disabled_content');
      }
      return undefined;
    }
    return undefined;
  }, [canUseWebSearch, enableWebSearch, hasSearchBackend, t]);

  // info 切换网络搜索
  const handleToggle = useCallback(() => {
    // info TODO: 更新助手 enableWebSearch 设置
    // info 当前为占位实现，后续与 useAssistant 的 updateAssistant 集成
    // info 切换逻辑：
    // info 1. 如果已启用 → 关闭
    // info 2. 如果未启用且有搜索后端 → 启用
    // info 3. 如果未启用且无搜索后端 → 提示用户配置搜索引擎
    if (disabledReason) return;
    // info TODO: 实际切换逻辑
  }, [disabledReason]);

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...WEB_SEARCH_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: t('chat.input.web_search.label'),
        description: '',
        icon: <GlobalOutlined />,
        active: enableWebSearch,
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
  }, [disabledReason, enableWebSearch, handleToggle, isDisabled, launcher, t]);

  return null;
};