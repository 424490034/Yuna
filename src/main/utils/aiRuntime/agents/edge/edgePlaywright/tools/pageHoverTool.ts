// info page_hover_element 工具：悬停页面元素（只读，无需审批）（零旧代码）
// info 定位：模型按 ref/selector 把鼠标悬停到目标元素上，常用于触发展开菜单/气泡。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  assertElementLocated,
  EdgeBrowserToolDeps,
  elementSelector,
  formatInvokeResult,
} from './types';

// info 悬停函数定义：定位元素后触发 hover
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_HOVER_FN = `async (page, selector) => {
  await page.locator(selector).hover();
  return 'hovered';
}`;

const pageHoverSchema = z.object({
  ref: z.string().describe('目标元素的 aria-ref。与 selector 二选一。').optional(),
  selector: z.string().describe('目标元素的 Playwright 选择器。与 ref 二选一。').optional(),
  element: z
    .string()
    .describe('目标元素的人类可读描述（审批展示用），例如「导航菜单」。'),
});

type PageHoverParams = z.infer<typeof pageHoverSchema>;

// info 创建 page_hover_element 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageHoverTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageHoverParams> {
  return {
    name: 'page_hover_element',
    description:
      '把鼠标悬停到页面元素上（通过 ref 或选择器定位），常用于触发展开菜单、悬停提示等。',
    parameters: pageHoverSchema,
    // info 只读观察类工具：explore 模式免审批
    readOnly: true,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const selector = elementSelector(params.ref, params.selector);
      assertElementLocated(selector);
      const result = await deps.service.invokeFunction(conversationId, viewId, PAGE_HOVER_FN, [selector]);
      return formatInvokeResult(result);
    },
  };
}