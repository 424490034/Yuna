import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';

// info 桌面管理场景无额外专有工具
// info 基础工具集通过 ToolRegistry 中的 legacy.* 命名空间按需发现
export function getDesktopAiTools(): AnyAgentTool[] {
  return [];
}
