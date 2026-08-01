// info 浏览器 MCP 工具 - 标签页管理(list_tabs / switch_tab / close_tab)

import type { IBrowserController } from '../types';
import { errorResponse, successResponse } from './utils';

// info list_tabs 工具定义
export const listTabsToolDefinition = {
  name: 'list_tabs',
  description: '列出当前浏览器窗口中所有打开的标签页,包含标签 ID、URL 和标题。',
  inputSchema: {
    type: 'object',
    properties: {
      privateMode: {
        type: 'boolean',
        description: '列出隐私窗口的标签(默认 false)',
      },
    },
  },
};

// info list_tabs 处理器
export async function handleListTabs(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    const tabs = await controller.listTabs(args.privateMode as boolean | undefined);
    return successResponse(JSON.stringify(tabs));
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}

// info switch_tab 工具定义
export const switchTabToolDefinition = {
  name: 'switch_tab',
  description: '切换到指定标签页,后续操作(open/execute/screenshot)将作用于该标签。',
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'string',
        description: '要切换到的标签 ID(从 list_tabs 或 open 响应中获取)',
      },
      privateMode: {
        type: 'boolean',
        description: '目标窗口是否为隐私模式(默认 false)',
      },
    },
    required: ['tabId'],
  },
};

// info switch_tab 处理器
export async function handleSwitchTab(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    await controller.switchTab(
      (args.privateMode as boolean) ?? false,
      args.tabId as string,
    );
    return successResponse(JSON.stringify({ switched: args.tabId }));
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}

// info close_tab 工具定义
export const closeTabToolDefinition = {
  name: 'close_tab',
  description: '关闭指定的标签页,释放资源。',
  inputSchema: {
    type: 'object',
    properties: {
      tabId: {
        type: 'string',
        description: '要关闭的标签 ID(从 list_tabs 或 open 响应中获取)',
      },
      privateMode: {
        type: 'boolean',
        description: '目标窗口是否为隐私模式(默认 false)',
      },
    },
    required: ['tabId'],
  },
};

// info close_tab 处理器
export async function handleCloseTab(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    await controller.closeTab(
      (args.privateMode as boolean) ?? false,
      args.tabId as string,
    );
    return successResponse(JSON.stringify({ closed: args.tabId }));
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}