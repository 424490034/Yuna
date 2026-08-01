// info Composer 工具作用域配置注册表
// info 定义各作用域下的快捷面板、拖放等配置

import type { ComposerToolScope, ComposerToolScopeConfig } from './types';

// info 默认作用域
const DEFAULT_COMPOSER_TOOL_SCOPE: ComposerToolScope = 'chat';

// info 作用域配置注册表
const composerToolConfigRegistry: Partial<Record<ComposerToolScope, ComposerToolScopeConfig>> = {
  // info 聊天作用域
  chat: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
  // info Agent 会话作用域
  agent: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
  // info 快捷助手作用域
  'quick-assistant': {
    enableQuickPanel: true,
    enableDragDrop: false,
  },
  // info 绘画作用域
  painting: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
};

// info 获取作用域配置
export const getComposerToolConfig = (scope: ComposerToolScope): ComposerToolScopeConfig => {
  return composerToolConfigRegistry[scope] ?? composerToolConfigRegistry[DEFAULT_COMPOSER_TOOL_SCOPE]!;
};