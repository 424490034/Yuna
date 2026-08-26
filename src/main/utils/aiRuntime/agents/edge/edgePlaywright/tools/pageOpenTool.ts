// info page_open_page 工具：打开/导航 URL，成功后返回页面概要（零旧代码）
// info 定位：模型在当前共享视图内导航到目标 URL（或仅读取当前页概要）；导航前经网络过滤前置校验。
// info 审批：携带 url 时需确认（确认后执行）。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  EdgeBrowserToolDeps,
  ensureNavigationAllowed,
  formatInvokeResult,
  formatSummary,
} from './types';

// info 导航函数定义：等待 domcontentloaded 后回传最终 URL
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_OPEN_FN = `async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  return page.url();
}`;

// info 参数：url 可选（省略则只读当前页），force_new 为兼容整理解析（当前模型中仍沿当前视图导航）
const pageOpenSchema = z.object({
  url: z
    .string()
    .describe('要打开的目标 URL（http/https 与自定义协议）。省略则不导航，仅返回当前页面概要。')
    .optional(),
  force_new: z
    .boolean()
    .describe('是否强制使用新标签页打开。默认在当前标签页导航。')
    .optional(),
});

type PageOpenParams = z.infer<typeof pageOpenSchema>;

// info 创建 page_open_page 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageOpenTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageOpenParams> {
  return {
    name: 'page_open_page',
    description:
      '打开或导航到指定 URL，并返回页面标题/地址/事件与可访问性快照。' +
      '省略 url 时仅读取当前页面的概要。打开前会校验网络访问策略。',
    parameters: pageOpenSchema,
    // info 携带 url 时触发确认审批
    needsApprovalInput: (input) => typeof input.url === 'string' && input.url.length > 0,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      if (!params.url) {
        const summary = await deps.service.getSummary(conversationId, viewId, true);
        return formatSummary(summary);
      }
      const url = ensureNavigationAllowed(deps, params.url);
      const result = await deps.service.invokeFunction(conversationId, viewId, PAGE_OPEN_FN, [url]);
      return formatInvokeResult(result);
    },
  };
}