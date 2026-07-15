// info 工具渲染器注册表 - 按工具名路由到专属渲染器

import type React from 'react';
import type { ToolRendererProps } from './ToolRenderer.types';
import { McpToolRenderer } from './McpToolRenderer';
import { BashToolRenderer } from './BashToolRenderer';
import { FileToolRenderer } from './FileToolRenderer';
import { SearchToolRenderer } from './SearchToolRenderer';
import { SkillToolRenderer } from './SkillToolRenderer';

// info 渲染器注册表
const registry = new Map<string, React.FC<ToolRendererProps>>();

// info 注册工具渲染器
export function registerToolRenderer(
  toolName: string,
  renderer: React.FC<ToolRendererProps>,
): void {
  registry.set(toolName.toLowerCase(), renderer);
}

// info 获取工具渲染器（支持 mcp_ 前缀通配）
export function getToolRenderer(
  toolName: string,
): React.FC<ToolRendererProps> | undefined {
  const lowerName = toolName.toLowerCase();

  // info 精确匹配
  if (registry.has(lowerName)) {
    return registry.get(lowerName);
  }

  // info MCP 工具前缀通配
  if (lowerName.startsWith('mcp_')) {
    return registry.get('mcp_*');
  }

  return undefined;
}

// info 获取所有已注册的工具名
export function getRegisteredToolNames(): string[] {
  return Array.from(registry.keys());
}

// info 初始化注册内置渲染器
function initBuiltinRenderers(): void {
  registerToolRenderer('bash', BashToolRenderer);
  registerToolRenderer('read', FileToolRenderer);
  registerToolRenderer('write', FileToolRenderer);
  registerToolRenderer('edit', FileToolRenderer);
  registerToolRenderer('grep', SearchToolRenderer);
  registerToolRenderer('search', SearchToolRenderer);
  registerToolRenderer('web_search', SearchToolRenderer);
  registerToolRenderer('websearch', SearchToolRenderer);
  registerToolRenderer('skill', SkillToolRenderer);
  // info MCP 工具通配注册
  registerToolRenderer('mcp_*', McpToolRenderer);
}

// info 执行初始化
initBuiltinRenderers();
