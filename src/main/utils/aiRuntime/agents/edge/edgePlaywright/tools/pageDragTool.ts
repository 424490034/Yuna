// info page_drag_element 工具：把元素拖放到另一元素（拖拽为破坏性操作，需要审批）（零旧代码）
// info 定位：模型把 from（ref/selector）拖到 to（ref/selector），用于排序、移动卡片等交互。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgeBrowserToolDeps, elementSelector, formatInvokeResult } from './types';

// info 拖拽函数定义：从源定位拖放到目标定位
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_DRAG_FN = `async (page, fromSelector, toSelector) => {
  await page.dragAndDrop(fromSelector, toSelector);
  return 'dragged';
}`;

const pageDragSchema = z.object({
  fromRef: z.string().describe('被拖元素的 aria-ref。与 fromSelector 二选一。').optional(),
  fromSelector: z.string().describe('被拖元素的 Playwright 选择器。与 fromRef 二选一。').optional(),
  fromElement: z
    .string()
    .describe('被拖元素的人类可读描述（审批展示用），例如「文件条目」。'),
  toRef: z.string().describe('目标投放位置的 aria-ref。与 toSelector 二选一。').optional(),
  toSelector: z.string().describe('目标投放位置的 Playwright 选择器。与 toRef 二选一。').optional(),
  toElement: z
    .string()
    .describe('目标投放位置的人类可读描述（审批展示用），例如「目标文件夹」。'),
});

type PageDragParams = z.infer<typeof pageDragSchema>;

// info 解析拖拽定位，源/目标各需要 ref 或 selector 之一
function resolveDragSelector(ref?: string, selector?: string, label?: string): string {
  const resolved = elementSelector(ref, selector);
  if (!resolved) {
    throw new Error(`${label ?? 'Element'} requires either ref or selector.`);
  }
  return resolved;
}

// info 创建 page_drag_element 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageDragTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageDragParams> {
  return {
    name: 'page_drag_element',
    description:
      '把页面中的一个元素拖放到另一个元素上（通过 fromRef/toRef 或选择器定位）。' +
      '用于排序、拖动卡片等交互。执行前会提交用户确认。',
    parameters: pageDragSchema,
    // info 拖拽为破坏性操作，始终需要审批（与 click/type 一致）
    forceApproval: true,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const fromSelector = resolveDragSelector(params.fromRef, params.fromSelector, 'From element');
      const toSelector = resolveDragSelector(params.toRef, params.toSelector, 'To element');
      const result = await deps.service.invokeFunction(
        conversationId,
        viewId,
        PAGE_DRAG_FN,
        [fromSelector, toSelector],
      );
      return formatInvokeResult(result);
    },
  };
}