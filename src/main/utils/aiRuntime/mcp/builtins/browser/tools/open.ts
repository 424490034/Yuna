// info 浏览器 MCP 工具 - 打开 URL(open)
// info 导航到 URL,可选抓取页面内容

import type { IBrowserController } from '../types';
import { errorResponse, successResponse } from './utils';

// info open 工具定义
export const openToolDefinition = {
  name: 'open',
  description:
    '导航到 URL,可选抓取页面内容(html/txt/markdown/json)。默认后台运行(不显示窗口)。' +
    '若指定 format 则返回 { tabId, content };否则返回 { currentUrl, title, tabId }。' +
    '需要并行抓取多个 URL 时设置 newTab=true。',
  inputSchema: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: '目标 URL(支持自动补全协议/搜索词)',
      },
      format: {
        type: 'string',
        enum: ['html', 'txt', 'markdown', 'json'],
        description: '返回内容的格式;不设置则仅返回 tabId',
      },
      selector: {
        type: 'string',
        description: 'CSS 选择器,仅提取匹配元素的内容(需配合 format)',
      },
      maxChars: {
        type: 'number',
        description: '返回内容最大字符数(超限截断并标记)',
      },
      timeout: {
        type: 'number',
        description: '导航超时(ms,默认 10000)',
      },
      privateMode: {
        type: 'boolean',
        description: '使用隐私模式(不持久化数据,默认 false)',
      },
      newTab: {
        type: 'boolean',
        description: '强制新开标签页(并行请求时必需,默认 false)',
      },
      showWindow: {
        type: 'boolean',
        description: '显示浏览器窗口(默认 false,仅登录/CAPTCHA 等场景设为 true)',
      },
    },
    required: ['url'],
  },
};

// info open 处理器
export async function handleOpen(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    const url = args.url as string;
    const result = await controller.open(url, {
      timeout: args.timeout as number | undefined,
      privateMode: args.privateMode as boolean | undefined,
      newTab: args.newTab as boolean | undefined,
      showWindow: args.showWindow as boolean | undefined,
      format: args.format as 'html' | 'txt' | 'markdown' | 'json' | undefined,
      selector: args.selector as string | undefined,
      maxChars: args.maxChars as number | undefined,
    });

    // info 构造返回内容
    const payload: Record<string, unknown> = {
      currentUrl: result.currentUrl,
      title: result.title,
      tabId: result.tabId,
    };
    if (result.content !== undefined) {
      payload.content = result.content;
    }

    return successResponse(JSON.stringify(payload));
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}