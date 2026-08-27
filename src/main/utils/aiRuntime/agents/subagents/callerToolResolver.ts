// info 主 Agent 工具池解析器
// info 按 callerAgentType 返回对应主 Agent 的工具池（AnyAgentTool[]，含 base + 特定 + MCP 适配工具）
// info 子智能体工具运行时动态继承自主 Agent 工具池（非全局 ToolRegistry，后者仅 9 个工具）

import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import { getTerminalAiTools } from '../terminal/terminalTools';
import { getAppAiTools } from '../app/appTools';
import { createEdgeBrowserTools } from '../edge/edgePlaywright/tools';
import {
  getEdgePlaywrightService,
  getEdgeViewElementResolver,
} from '../edge/edgePlaywright/edgePlaywrightWire';
import { aiLogger } from '../../../logger';

// info 按 callerAgentType 返回主 Agent 工具池
// info terminal + edge + app 已进入实际开发，其他主 Agent 暂未开发返回空数组
export function getCallerAgentTools(callerAgentType: FeatureAgentType): AnyAgentTool[] {
  switch (callerAgentType) {
    case 'terminal':
      // info resident 模式全量工具（base + 终端特定）
      return getTerminalAiTools();
    case 'edge':
      // info edge 全量工具：新 Playwright 10 工具（默认会话实例化，供子智能体继承名称发现）
      return createEdgeBrowserTools({
        service: getEdgePlaywrightService(),
        resolver: getEdgeViewElementResolver(),
        getConversationId: () => 'default',
        getActiveViewId: () => 'default',
      });
    case 'app':
      // info app 全量工具（base，跨域通过子智能体委派）
      return getAppAiTools();
    case 'system':
    case 'wallpaper':
    case 'desktop':
      // info 这三个主 Agent 暂未实际开发，返回空数组（子智能体不注入）
      aiLogger.warn(
        `[callerToolResolver] 主 Agent "${callerAgentType}" 暂未开发，返回空工具池`,
      );
      return [];
    default:
      aiLogger.warn(
        `[callerToolResolver] 未知主 Agent 类型: ${callerAgentType}`,
      );
      return [];
  }
}
