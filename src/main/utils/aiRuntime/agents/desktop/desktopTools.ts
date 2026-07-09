import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { getBaseTools } from '../shared/baseTools';

// info 桌面管理场景无额外专有工具，直接使用基础工具集
// info 获取桌面管理工具集（基础工具）
export function getDesktopAiTools(): AnyAgentTool[] {
  return getBaseTools();
}
