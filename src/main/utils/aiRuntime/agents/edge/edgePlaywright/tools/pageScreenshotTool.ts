// info page_screenshot_page 工具：截图当前视图或指定元素，返回 JPEG Base64（零旧代码）
// info 定位：ref/selector 指向元素则截元素框，否则截视口；`element` 仅作人类描述（审批展示）使用。
// info 对齐 VS Code：先用 locator.boundingBox() 定位元素（可先滚动），再走服务层 webContents 捕获
// info （规避 Playwright 截图闪烁并支持 zoomFactor 换算），webContents 未注册时回退 Playwright。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgePageRect, EdgeScreenshotResult } from '../types';
import {
  EdgeBrowserToolDeps,
  elementSelector,
  formatInvokeResult,
} from './types';

// info 定位函数定义：返回元素 CSS 像素框（scrollIntoViewIfNeeded 先滚动）；无 selector 返回 null（视口截图）
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code playwrightInvokeRaw）
const PAGE_SCREENSHOT_FN = `async (page, selector, scrollIntoViewIfNeeded) => {
  if (!selector) return null;
  const locator = page.locator(selector);
  const count = await locator.count();
  if (count === 0) throw new Error('Element not found for screenshot');
  const target = locator.first();
  if (scrollIntoViewIfNeeded) {
    await target.scrollIntoViewIfNeeded();
  }
  return target.boundingBox();
}`;

// info 参数：ref/selector 二选一定位元素；element 为人类可读描述；scrollIntoViewIfNeeded 控制滚动
const pageScreenshotSchema = z.object({
  ref: z.string().describe('aria-ref，指定要截图的元素。').optional(),
  selector: z.string().describe('CSS 选择器，指定要截图的元素（ref 优先）。').optional(),
  element: z.string().describe('目标元素的人类可读描述（供审批展示）。').optional(),
  scrollIntoViewIfNeeded: z
    .boolean()
    .describe('截图前是否将目标元素滚动到可视区域，默认 false。')
    .optional(),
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
    // info 只读观察类工具：explore 模式免审批
    readOnly: true,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const selector = elementSelector(params.ref, params.selector);
      // info 第一步：定位元素框（CSS 像素）；无 selector 返回 null 表示视口截图
      const boundsResult = await deps.service.invokeFunction(
        conversationId,
        viewId,
        PAGE_SCREENSHOT_FN,
        [selector, params.scrollIntoViewIfNeeded ?? false],
      );
      if (boundsResult.error) {
        return formatInvokeResult(boundsResult);
      }
      const bounds = boundsResult.result as { x?: number; y?: number; width?: number; height?: number } | null | undefined;
      const pageRect: EdgePageRect | undefined =
        bounds &&
        bounds.x !== undefined &&
        bounds.y !== undefined &&
        bounds.width !== undefined &&
        bounds.height !== undefined
          ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
          : undefined;
      // info 第二步：服务层 webContents 捕获（内部换算 zoomFactor 并回退 Playwright）
      let shot: EdgeScreenshotResult;
      try {
        shot = await deps.service.captureScreenshot(conversationId, viewId, pageRect);
      } catch (error) {
        return `Screenshot failed: ${error instanceof Error ? error.message : String(error)}`;
      }
      return `Screenshot (${shot.mode}) captured.\n${`data:image/jpeg;base64,${shot.base64}`}`;
    },
  };
}
