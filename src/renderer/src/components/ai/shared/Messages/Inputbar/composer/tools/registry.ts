// info Composer 工具配置注册表
// info 提供按作用域查询工具配置的能力

import type { ComposerToolScopeConfig } from './types';

// info 工具配置注册表
const composerToolConfigRegistry: Record<string, ComposerToolScopeConfig> = {
  chat: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
  agent: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
  session: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
  'quick-assistant': {
    enableQuickPanel: true,
    enableDragDrop: false,
  },
  painting: {
    enableQuickPanel: true,
    enableDragDrop: true,
  },
};

// info 默认作用域配置
const DEFAULT_COMPOSER_TOOL_SCOPE = 'chat';

// info 获取指定作用域的工具配置
export const getComposerToolConfig = (scope: string): ComposerToolScopeConfig => {
  return composerToolConfigRegistry[scope] ?? composerToolConfigRegistry[DEFAULT_COMPOSER_TOOL_SCOPE]!;
};