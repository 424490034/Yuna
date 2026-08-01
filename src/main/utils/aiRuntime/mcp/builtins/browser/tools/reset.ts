// info 浏览器 MCP 工具 - 重置浏览器(reset)
// info 关闭浏览器窗口/标签,释放资源

import type { IBrowserController } from '../types';
import { errorResponse, successResponse } from './utils';

// info reset 工具定义
export const resetToolDefinition = {
  name: 'reset',
  description:
    '重置浏览器状态。不传参数:关闭所有窗口;仅传 privateMode:关闭指定模式窗口;' +
    '同时传 privateMode 和 tabId:仅关闭该标签。',
  inputSchema: {
    type: 'object',
    properties: {
      privateMode: {
        type: 'boolean',
        description: 'true=重置隐私窗口,false=重置普通窗口,省略=重置所有',
      },
      tabId: {
        type: 'string',
        description: '仅关闭指定标签(需同时指定 privateMode)',
      },
    },
  },
};

// info reset 处理器
export async function handleReset(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    const privateMode = args.privateMode as boolean | undefined;
    const tabId = args.tabId as string | undefined;
    await controller.reset(privateMode, tabId);
    return successResponse('reset');
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}