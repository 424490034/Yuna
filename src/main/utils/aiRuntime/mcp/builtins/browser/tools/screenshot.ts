// info 浏览器 MCP 工具 - 页面截图(screenshot)
// info 通过 CDP Page.captureScreenshot 截取当前页面

import type { IBrowserController } from '../types';
import { errorResponse, imageResponse } from './utils';

// info screenshot 工具定义
export const screenshotToolDefinition = {
  name: 'screenshot',
  description:
    '截取当前页面的屏幕截图,返回模型可直接查看的图像。' +
    '适合搜索结果显示、仪表盘、页面验证等视觉密集型场景。',
  inputSchema: {
    type: 'object',
    properties: {
      fullPage: {
        type: 'boolean',
        description: '截取完整滚动页面(默认 false,仅可视区域)',
      },
      format: {
        type: 'string',
        enum: ['png', 'jpeg'],
        description: '图像格式(默认 png)',
      },
      quality: {
        type: 'number',
        description: 'JPEG 质量 0-100(仅 jpeg 格式)',
      },
      privateMode: {
        type: 'boolean',
        description: '目标隐私窗口(默认 false)',
      },
      tabId: {
        type: 'string',
        description: '目标标签 ID(从 open 响应获取)',
      },
    },
  },
};

// info screenshot 处理器
export async function handleScreenshot(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    const result = await controller.screenshot({
      fullPage: args.fullPage as boolean | undefined,
      format: args.format as 'png' | 'jpeg' | undefined,
      quality: args.quality as number | undefined,
      privateMode: args.privateMode as boolean | undefined,
      tabId: args.tabId as string | undefined,
    });

    return imageResponse(result.data, result.mimeType);
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}