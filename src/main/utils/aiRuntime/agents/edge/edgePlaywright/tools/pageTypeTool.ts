// info page_type_in_page 工具：在页面输入文本或按下按键（零旧代码）
// info 定位：模型在目标（ref/selector，可省略则作用于当前焦点元素）上键入文本并可选回车提交，
// info 或直接按下 key（组合键）。危险操作，始终需要用户确认。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  EdgeBrowserToolDeps,
  elementSelector,
  formatInvokeResult,
} from './types';

// info 键入/按键函数定义：优先按键；否则输入文本并按需回车提交
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_TYPE_FN = `async (page, selector, text, submit, key) => {
  if (key) {
    if (selector) {
      await page.locator(selector).press(key);
    } else {
      await page.keyboard.press(key);
    }
    return 'key pressed';
  }
  if (selector) {
    const locator = page.locator(selector);
    await locator.fill(text);
    if (submit) {
      await locator.press('Enter');
    }
  } else {
    await page.keyboard.type(text);
    if (submit) {
      await page.keyboard.press('Enter');
    }
  }
  return 'typed';
}`;

const pageTypeSchema = z.object({
  text: z.string().describe('要输入的文本。与 key 二选一。').optional(),
  key: z
    .string()
    .describe('要按下的键或组合键（如 Enter、Tab、Control+c）。与 text 二选一。')
    .optional(),
  submit: z
    .boolean()
    .describe('文本输入后是否按 Enter 提交。仅在提供 text 时生效。默认 false。')
    .optional(),
  ref: z.string().describe('要聚焦并输入的元素的 aria-ref。可省略则作用于当前焦点元素。').optional(),
  selector: z
    .string()
    .describe('要聚焦并输入的元素的 Playwright 选择器。可省略则作用于当前焦点元素。')
    .optional(),
  element: z
    .string()
    .describe('目标元素的人类可读描述（审批展示用），例如「搜索框」「评论输入区」。')
    .optional(),
});

type PageTypeParams = z.infer<typeof pageTypeSchema>;

// info 创建 page_type_in_page 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageTypeTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageTypeParams> {
  return {
    name: 'page_type_in_page',
    description:
      '在页面中输入文本或按下按键，可聚焦到指定元素（ref/选择器）。' +
      'text 与 key 必须提供其一；输入文本后可选择回车提交。' +
      '执行前会提交用户确认。',
    parameters: pageTypeSchema,
    // info 键入为危险操作，始终需要审批
    forceApproval: true,
    execute: async (params) => {
      if (!params.text && !params.key) {
        throw new Error('Either "text" or "key" must be provided.');
      }
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const selector = elementSelector(params.ref, params.selector);
      const result = await deps.service.invokeFunction(
        conversationId,
        viewId,
        PAGE_TYPE_FN,
        [selector, params.text, params.submit ?? false, params.key],
      );
      return formatInvokeResult(result);
    },
  };
}