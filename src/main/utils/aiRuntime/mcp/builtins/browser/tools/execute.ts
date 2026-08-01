// info 浏览器 MCP 工具 - 执行 JavaScript(execute)
// info 在页面上下文通过 CDP Runtime.evaluate 执行 JS 代码

import type { IBrowserController } from '../types';
import { errorResponse, successResponse } from './utils';

// info execute 工具定义
export const executeToolDefinition = {
  name: 'execute',
  description:
    '在浏览器页面上下文执行 JavaScript 代码(通过 CDP Runtime.evaluate)。' +
    '用于读取 DOM、触发交互、调用页面 API。示例: document.body.innerText, document.querySelector("button").click()。',
  inputSchema: {
    type: 'object',
    properties: {
      code: {
        type: 'string',
        description: '要执行的 JavaScript 表达式/代码',
      },
      timeout: {
        type: 'number',
        description: '执行超时(ms,默认 5000)',
      },
      privateMode: {
        type: 'boolean',
        description: '在隐私窗口执行(默认 false)',
      },
      tabId: {
        type: 'string',
        description: '目标标签 ID(不指定则使用当前活跃标签)',
      },
    },
    required: ['code'],
  },
};

// info execute 处理器
export async function handleExecute(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    const value = await controller.execute(args.code as string, {
      timeout: args.timeout as number | undefined,
      privateMode: args.privateMode as boolean | undefined,
      tabId: args.tabId as string | undefined,
    });

    // info 序列化返回值
    const text = value === null || value === undefined ? 'null' : JSON.stringify(value);
    return successResponse(text);
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}