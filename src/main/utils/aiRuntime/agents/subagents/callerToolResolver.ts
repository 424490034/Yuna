// info 主 Agent 工具池解析器
// info 按 callerAgentType 返回对应主 Agent 的工具池（AnyAgentTool[]，含 base + 特定 + MCP 适配工具）
// info 子智能体工具运行时动态继承自主 Agent 工具池（非全局 ToolRegistry，后者仅 9 个工具）

import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import { getBaseTools } from '../shared/baseTools';
import { getTerminalAiTools } from '../terminal/terminalTools';
import { getWallpaperAiTools } from '../wallpaper/wallpaperTools';
import { createEdgeBrowserTools } from '../edge/edgePlaywright/tools';
import { getEdgePlaywrightService } from '../edge/edgePlaywright/edgePlaywrightWire';
import { aiLogger } from '../../../logger';

// info 按 callerAgentType 返回主 Agent 工具池
// info 各已开发主 Agent 的工具池统一为「base 基础工具集 + 领域专有工具」，
// info 保证 spawn 出的子智能体始终具备文件/命令等基础能力（与重构前语义一致）
export function getCallerAgentTools(callerAgentType: FeatureAgentType): AnyAgentTool[] {
  switch (callerAgentType) {
    case 'terminal':
      // info resident 模式全量工具（base + 终端特定）
      return getTerminalAiTools();
    case 'edge':
      // info edge 全量工具（base + 新 Playwright 10 工具；默认会话实例化，供子智能体继承名称发现）
      return [
        ...getBaseTools(),
        ...createEdgeBrowserTools({
          service: getEdgePlaywrightService(),
          getConversationId: () => 'default',
          getActiveViewId: () => 'default',
        }),
      ];
    case 'app':
    case 'desktop':
      // info app/desktop 领域专有工具尚未开发，先提供 base 基础工具集（跨域通过子智能体委派）
      return getBaseTools();
    case 'wallpaper':
      // info wallpaper 全量工具（base + 壁纸专有）
      return [...getBaseTools(), ...getWallpaperAiTools()];
    case 'system':
      // info system 无实际主 Agent 面（AiRuntimeCore 默认 scope 专用），返回空数组
      return [];
    default:
      aiLogger.warn(
        `[callerToolResolver] 未知主 Agent 类型: ${callerAgentType}`,
      );
      return [];
  }
}
