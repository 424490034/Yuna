import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { getBaseTools } from '../shared/baseTools';
import { pageActionTools } from './edgePageTools';

// info F41: Edge AI 场景专有工具（页面操作工具），webSearchTool/webFetchTool 已按 AC-2a 确认暂不暴露
const edgeSpecificTools: AnyAgentTool[] = [
  // info F41: AutoPilot DOM 工具集（selector/#hashID 体系，替代 page-agent elementIndex）
  ...pageActionTools,
];

// info F38 额外注入工具（外部注册的子智能体调用等工具，避免修改 edgePageAgent 核心逻辑）
const extraEdgeTools: AnyAgentTool[] = [];

// info F38 注册额外工具到 Edge 工具集（由 EdgeAiAgent 初始化时调用）
export function registerExtraEdgeTool(tool: AnyAgentTool): void {
  if (!extraEdgeTools.find((t) => t.name === tool.name)) {
    extraEdgeTools.push(tool);
  }
}

// info 获取 Edge AI 场景工具集（基础工具 + 专有工具 + F38 额外工具）
export function getEdgeAiTools(): AnyAgentTool[] {
  return [...getBaseTools(), ...edgeSpecificTools, ...extraEdgeTools];
}
