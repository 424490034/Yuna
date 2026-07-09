import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { getBaseTools } from '../shared/baseTools';

// info 通用助手无额外专有工具，直接使用基础工具集
// info 跨域复杂任务（壁纸/项目/知识库等）通过子智能体委派（spawn_subagent）完成
export function getAppAiTools(): AnyAgentTool[] {
  return getBaseTools();
}