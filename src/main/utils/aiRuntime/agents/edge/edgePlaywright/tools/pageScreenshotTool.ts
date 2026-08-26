// info page_screenshot_page 工具：截图当前视图或指定元素，返回 JPEG Base64（零旧代码）
// info 定位：ref/selector 指向元素则截元素框，否则截视口；`element` 仅作人类描述（审批展示）使用。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  EdgeBrowserToolDeps,
  elementSelector,
  formatInvokeResult,
} from './types';

// info 截图函数定义：元素截图优先于视口截图，统一输出 JPEG base64
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_SCREENSHOT_FN = `async (page, selector) => {
  const qualityValue = 80;
  if (selector) {
    const locator = page.locator(selector);
    const count = await locator.count();
    if (count === 0) throw new Error('Element not found for screenshot');
    const bb = await locator.first().boundingBox();
    if (!bb) throw new Error('Element has no visible bounding box');
    const buf = await page.screenshot({
      type: 'jpeg',
      quality: qualityValue,
      clip: { x: bb.x, y: bb.y, width: bb.width, height: bb.height },
    });
    return { mode: 'element', base64: buf.toString('base64') };
  }
  const buf = await page.screenshot({ type: 'jpeg', quality: qualityValue });
  return { mode: 'viewport', base64: buf.toString('base64') };
}`;

// info 参数：ref/selector 二选一定位元素；element 为人类可读描述
const pageScreenshotSchema = z.object({
  ref: z.string().describe('aria-ref，指定要截图的元素。').optional(),
  selector: z.string().describe('CSS 选择器，指定要截图的元素（ref 优先）。').optional(),
  element: z.string().describe('目标元素的人类可读描述（供审批展示）。').optional(),
});

type PageScreenshotParams = z.infer<typeof pageScreenshotSchema>;

// info 创建 page_screenshot_page 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageScreenshotTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageScreenshotParams> {
  return {
    name: 'page_screenshot_page',
    description:
      '对当前页面或指定元素截图，返回 JPEG 图片的 Base64 数据。' +
      '传入 ref/selector 时截取该元素区域，否则截取视口。用于确认页面视觉与元素布局。',
    parameters: pageScreenshotSchema,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const selector = elementSelector(params.ref, params.selector);
      const result = await deps.service.invokeFunction(
        conversationId,
        viewId,
        PAGE_SCREENSHOT_FN,
        [selector],
      );
      if (result.error) {
        return formatInvokeResult(result);
      }
      const data = result.result as { mode?: string; base64?: string } | undefined;
      if (!data?.base64) {
        return formatInvokeResult(result);
      }
      return `Screenshot (${data.mode ?? 'viewport'}) captured.\n${`data:image/jpeg;base64,${data.base64}`}`;
    },
  };
}