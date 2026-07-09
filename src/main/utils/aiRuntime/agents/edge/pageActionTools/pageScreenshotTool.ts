// info F37-AI浏览器智能体 页面操作工具 - page_screenshot
// info 捕获 webview 当前可视区域截图，返回本地文件路径（与 takeScreenshot 返回形态一致）
// info 区别于通用 takeScreenshot（截全屏），本工具专用于 Edge AI 抽屉，捕获的是 webview 内容

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { getEdgeIpcBridge } from '../edgeIpcBridge';
import { aiLogger } from '../../../../logger';
import { getConversationId } from './sessionContext';
import { createErrorResult, formatResult } from './pageActionErrors';
import { pageScreenshotSchema } from './pageActionSchemas';
import type { PageScreenshotParams } from './pageActionSchemas';

// info page_screenshot — 捕获 webview 当前可视区域截图
const pageScreenshotTool: AnyAgentTool<PageScreenshotParams> = {
  name: 'page_screenshot',
  description:
    '捕获用户正在浏览的网页（webview）当前可视区域截图，并保存为本地图片文件。' +
    '用于查看页面的实际视觉内容（布局、图片、动态渲染内容）。' +
    '区别于 takeScreenshot（截取整个屏幕），本工具只截取浏览器内的网页内容。' +
    '当自动感知失败或需要确认页面实际渲染状态时使用。',
  parameters: pageScreenshotSchema,
  // info 只读工具不触发审批（对齐产品需求文档 5.2 节）
  category: 'browser',
  execute: async (_params: PageScreenshotParams) => {
    // info 获取当前会话 ID
    const conversationId = getConversationId();
    const bridge = getEdgeIpcBridge();

    try {
      // info 调用 IPC 桥接捕获 webview 截图（文件已在渲染进程侧保存到缓存目录）
      const shot = await bridge.captureScreenshot(conversationId);

      // info 从 shot 中提取文件路径和尺寸
      const shotResult = shot as { filePath?: string; dataUrl?: string; width: number; height: number };
      const filePath = shotResult.filePath || '';
      const { width, height } = shotResult;
      const fileName = filePath.split(/[/\\]/).pop() || 'webview.png';

      // info 返回与 takeScreenshot 一致的形态，供 AI 通过 dataUrl 直接识别截图内容
      // info 成功结果非 PageActionResponse，直接 JSON 序列化（与 formatResult 行为一致）
      const successResult = {
        success: true,
        type: 'webview',
        filePath,
        fileName,
        width,
        height,
        dataUrl: undefined,
      };
      return JSON.stringify(successResult, null, 2);
    } catch (err) {
      aiLogger.error(`[page_screenshot] 截图失败: ${err instanceof Error ? err.message : String(err)}`);
      return formatResult(createErrorResult(err));
    }
  },
};

// info 导出 page_screenshot 工具定义
export const screenshotTool = pageScreenshotTool as AnyAgentTool;
