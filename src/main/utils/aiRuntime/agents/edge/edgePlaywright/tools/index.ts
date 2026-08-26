// info tools/ 索引：聚合 10 个浏览器工具为统一的工具数组（零旧代码）
// info 定位：按 EdgeBrowserToolDeps 构建完整工具集，供 EdgeAiAgent 挂载到模型工具列表。

import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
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

// info 构建全部浏览器工具
// info @param deps 工具依赖
// info @returns AnyAgentTool 数组
export function createEdgeBrowserTools(deps: EdgeBrowserToolDeps): AnyAgentTool[] {
  // info 每个工具工厂返回带 schema 的 AnyAgentTool<T>，统一擦除为通用的 AnyAgentTool
  return [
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
}