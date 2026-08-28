// info tools/ 索引：聚合 10 个浏览器工具为统一的工具数组（零旧代码）
// info 定位：按 EdgeBrowserToolDeps 构建完整工具集，供 EdgeAiAgent 挂载到模型工具列表。

import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { KeyedMutex } from '../../../../core/stream/KeyedMutex';
import { createPageClickTool } from './pageClickTool';
import { createPageDragTool } from './pageDragTool';
import { createPageHandleDialogTool } from './pageHandleDialogTool';
import { createPageHoverTool } from './pageHoverTool';
import { createPageNavigateTool } from './pageNavigateTool';
import { createPageOpenTool } from './pageOpenTool';
import { createPageReadTool } from './pageReadTool';
import { createPageRunCodeTool } from './pageRunCodeTool';
import { createPageScreenshotTool } from './pageScreenshotTool';
import { createPageTypeTool } from './pageTypeTool';
import { EdgeBrowserToolDeps } from './types';

// info 将工具执行体串行化包装（同一工具集内互斥）
// info @param mutex 工具集级互斥锁（每次 createEdgeBrowserTools 新建，天然按会话隔离）
// info @param tool 原始工具
// info @returns execute 串行化的工具
function serializeTool<T>(mutex: KeyedMutex, tool: AnyAgentTool<T>): AnyAgentTool {
  // info 原执行体
  const rawExecute = tool.execute;
  return {
    ...tool,
    execute: (input: T) => mutex.runExclusive('browser-view', () => rawExecute(input)),
  } as AnyAgentTool;
}

// info 构建全部浏览器工具
// info @param deps 工具依赖
// info @returns AnyAgentTool 数组
export function createEdgeBrowserTools(deps: EdgeBrowserToolDeps): AnyAgentTool[] {
  // info 工具集级互斥锁：同一会话内所有工具操作同一页面，AI SDK 并发派发 tool_calls
  // info 时必须串行执行，避免导航与输入交错导致 Playwright Page 中途重建
  const mutex = new KeyedMutex();
  // info 每个工具工厂返回带 schema 的 AnyAgentTool<T>，统一擦除为通用的 AnyAgentTool
  const tools: AnyAgentTool[] = [
    createPageOpenTool(deps) as AnyAgentTool,
    createPageReadTool(deps) as AnyAgentTool,
    createPageScreenshotTool(deps) as AnyAgentTool,
    createPageNavigateTool(deps) as AnyAgentTool,
    createPageClickTool(deps) as AnyAgentTool,
    createPageTypeTool(deps) as AnyAgentTool,
    createPageHoverTool(deps) as AnyAgentTool,
    createPageDragTool(deps) as AnyAgentTool,
    createPageHandleDialogTool(deps) as AnyAgentTool,
    createPageRunCodeTool(deps) as AnyAgentTool,
  ];
  // info 按会话串行化所有工具执行体（同一会话内互斥，跨会话并行）
  return tools.map((tool) => serializeTool(mutex, tool));
}