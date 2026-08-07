// info 内置 Composer 工具注册表
// info 集中管理所有内置工具定义，提供按作用域过滤等查询能力

// info 导入各工具定义
import attachmentTool from '../tools/definitions/attachmentTool';
import quickPhrasesTool from '../tools/definitions/quickPhrasesTool';
import webSearchTool from '../tools/definitions/webSearchTool';
import knowledgeBaseTool from '../tools/definitions/knowledgeBaseTool';
import generateImageTool from '../tools/definitions/generateImageTool';
import slashCommandsTool from '../tools/definitions/slashCommandsTool';
import permissionModeTool from '../tools/definitions/permissionModeTool';
import executionModeTool from '../tools/definitions/executionModeTool';
import mcpStatusTool from '../tools/definitions/mcpStatusTool';

import type { ComposerToolScope, ToolContext, ToolDefinition } from './types';

// info 内置工具列表（顺序即为 getAllTools 的展示顺序）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const BUILTIN_COMPOSER_TOOLS: ToolDefinition<any, any>[] = [
  attachmentTool,
  quickPhrasesTool,
  webSearchTool,
  knowledgeBaseTool,
  generateImageTool,
  slashCommandsTool,
  permissionModeTool,
  executionModeTool,
  mcpStatusTool,
];

// info 获取所有内置工具
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getAllTools = (): ToolDefinition<any, any>[] => BUILTIN_COMPOSER_TOOLS;

// info 按 key 获取指定工具
export const getTool = (
  key: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): ToolDefinition<any, any> | undefined =>
  BUILTIN_COMPOSER_TOOLS.find((tool) => tool.key === key);

// info 获取指定作用域和上下文下的可见工具
export const getToolsForScope = (
  scope: ComposerToolScope,
  context: Omit<ToolContext, 'scope'>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): ToolDefinition<any, any>[] => {
  // info 合并完整上下文
  const fullContext: ToolContext = { ...context, scope };

  return BUILTIN_COMPOSER_TOOLS.filter((tool) => {
    // info 检查作用域可见性
    if (tool.visibleInScopes && !tool.visibleInScopes.includes(scope)) {
      return false;
    }

    // info 检查自定义条件
    if (tool.condition && !tool.condition(fullContext)) {
      return false;
    }

    return true;
  });
};