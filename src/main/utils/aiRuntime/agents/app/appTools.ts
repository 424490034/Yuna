import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';

// info 通用助手无额外专有工具，通过子智能体委派（spawn_subagent）完成复杂任务
// info 基础工具集通过 ToolRegistry 中的 legacy.* 命名空间按需发现
export function getAppAiTools(): AnyAgentTool[] {
  return [];
}