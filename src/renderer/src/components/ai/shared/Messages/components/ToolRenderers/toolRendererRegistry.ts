// info 工具渲染器注册表 - 按工具名路由到专属渲染器

import type React from 'react';
import type { ToolRendererProps } from './ToolRenderer.types';
import { McpToolRenderer } from './McpToolRenderer';
import { BashToolRenderer } from './BashToolRenderer';
import { SearchToolRenderer } from './SearchToolRenderer';
import { SkillToolRenderer } from './SkillToolRenderer';
import { BashOutputToolRenderer } from './BashOutputToolRenderer';
import { MultiEditToolRenderer } from './MultiEditToolRenderer';
import { NotebookEditToolRenderer } from './NotebookEditToolRenderer';
import { GlobToolRenderer } from './GlobToolRenderer';
import { TaskToolRenderer } from './TaskToolRenderer';
import { ExitPlanModeToolRenderer } from './ExitPlanModeToolRenderer';
import { McpResourceToolRenderer } from './McpResourceToolRenderer';
import { SendMessageToolRenderer } from './SendMessageToolRenderer';
// info AgentExecutionTimeline 适配器 — 更丰富的视觉渲染
import {
  AdaptedReadToolRenderer,
  AdaptedWriteToolRenderer,
  AdaptedEditToolRenderer,
  AdaptedWebSearchToolRenderer,
  AdaptedWebFetchToolRenderer,
  AdaptedGrepToolRenderer,
} from './AgentExecutionTimelineAdapters';
// info 新增 Agent 和 AskUserQuestion 渲染器
import { AgentToolRenderer } from './AgentToolRenderer';
import { AskUserQuestionRenderer } from './AskUserQuestionRenderer';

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
  // info 基础工具
  registerToolRenderer('bash', BashToolRenderer);
  registerToolRenderer('skill', SkillToolRenderer);

  // info 文件操作工具 — 使用 AgentExecutionTimeline 的专用渲染器
  registerToolRenderer('read', AdaptedReadToolRenderer);
  registerToolRenderer('write', AdaptedWriteToolRenderer);
  registerToolRenderer('edit', AdaptedEditToolRenderer);

  // info 搜索工具
  registerToolRenderer('grep', AdaptedGrepToolRenderer);
  registerToolRenderer('search', SearchToolRenderer);
  registerToolRenderer('web_search', AdaptedWebSearchToolRenderer);
  registerToolRenderer('websearch', AdaptedWebSearchToolRenderer);
  registerToolRenderer('web_fetch', AdaptedWebFetchToolRenderer);

  // info Bash 输出工具
  registerToolRenderer('bash_output', BashOutputToolRenderer);

  // info 多文件编辑工具
  registerToolRenderer('multi_edit', MultiEditToolRenderer);

  // info 笔记本编辑工具
  registerToolRenderer('notebook_edit', NotebookEditToolRenderer);

  // info Glob 文件搜索工具
  registerToolRenderer('glob', GlobToolRenderer);

  // info 工具搜索（复用 SearchToolRenderer）
  registerToolRenderer('tool_search', SearchToolRenderer);

  // info 任务相关工具（统一使用 TaskToolRenderer）
  registerToolRenderer('task_create', TaskToolRenderer);
  registerToolRenderer('task_get', TaskToolRenderer);
  registerToolRenderer('task_list', TaskToolRenderer);
  registerToolRenderer('task_output', TaskToolRenderer);
  registerToolRenderer('task_stop', TaskToolRenderer);
  registerToolRenderer('task_update', TaskToolRenderer);

  // info 退出计划模式
  registerToolRenderer('exit_plan_mode', ExitPlanModeToolRenderer);

  // info MCP 资源操作工具
  registerToolRenderer('list_mcp_resources', McpResourceToolRenderer);
  registerToolRenderer('read_mcp_resource', McpResourceToolRenderer);

  // info 发送消息工具
  registerToolRenderer('send_message', SendMessageToolRenderer);

  // info Agent 和 AskUserQuestion 工具
  registerToolRenderer('agent', AgentToolRenderer);
  registerToolRenderer('ask_user_question', AskUserQuestionRenderer);

  // info MCP 工具通配注册
  registerToolRenderer('mcp_*', McpToolRenderer);
}

// info 执行初始化
initBuiltinRenderers();