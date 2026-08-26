// info page_click_element 工具：点击页面元素（单/双击，左右中键）（零旧代码）
// info 定位：模型按 ref/selector 定位元素并点击；dbl_click 控制双击，button 选择鼠标按键。
// info 审批：危险操作，始终需要用户确认（froceApproval）。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  assertElementLocated,
  EdgeBrowserToolDeps,
  elementSelector,
  formatInvokeResult,
} from './types';

// info 点击函数定义：按双击/按钮参数分发到 locator.click / locator.dblclick
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_CLICK_FN = `async (page, selector, dblClick, button) => {
  const locator = page.locator(selector);
  if (dblClick) {
    await locator.dblclick({ button });
  } else {
    await locator.click({ button });
  }
  return 'clicked';
}`;

const pageClickSchema = z.object({
  ref: z.string().describe('目标元素的 aria-ref。与 selector 二选一。').optional(),
  selector: z.string().describe('目标元素的 Playwright 选择器。与 ref 二选一。').optional(),
  element: z
    .string()
    .describe('目标元素的人类可读描述（审批展示用），例如「搜索按钮」。'),
  dblClick: z
    .boolean()
    .describe('是否双击。默认 false（单击）。')
    .optional(),
  button: z
    .enum(['left', 'right', 'middle'])
    .describe('使用的鼠标按键。默认 left。')
    .optional(),
});

type PageClickParams = z.infer<typeof pageClickSchema>;

// info 创建 page_click_element 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageClickTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageClickParams> {
  return {
    name: 'page_click_element',
    description:
      '点击页面中的元素（支持双击与左/右/中键）。通过 ref 或选择器定位元素。' +
      '执行前会提交用户确认。',
    parameters: pageClickSchema,
    // info 点击为危险操作，始终需要审批
    forceApproval: true,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const selector = elementSelector(params.ref, params.selector);
      assertElementLocated(selector);
      const result = await deps.service.invokeFunction(
        conversationId,
        viewId,
        PAGE_CLICK_FN,
        [selector, params.dblClick ?? false, params.button ?? 'left'],
      );
      return formatInvokeResult(result);
    },
  };
}