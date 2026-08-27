// info page_navigate_page 工具：后退/前进/刷新/指定 URL 导航（零旧代码）
// info 定位：按 type 执行 back/forward/reload 或导航到 url；url 导航前经网络过滤校验并需确认审批。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  EdgeBrowserToolDeps,
  ensureNavigationAllowed,
  formatInvokeResult,
} from './types';

// info 导航函数定义：按 type 分发到后退/前进/刷新/goto
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_NAVIGATE_FN = `async (page, type, url) => {
  switch (type) {
    case 'back':
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    case 'forward':
      await page.goForward({ waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
    case 'url':
    default:
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      break;
  }
  return page.url();
}`;

const pageNavigateSchema = z.object({
  type: z
    .enum(['url', 'back', 'forward', 'reload'])
    .describe('导航类型：url 跳转 / back 后退 / forward 前进 / reload 刷新。'),
  url: z
    .string()
    .describe('type 为 url 时目标地址，必须是以 file:/http:/https: 等 scheme 开头的绝对 URI。')
    .optional(),
});

type PageNavigateParams = z.infer<typeof pageNavigateSchema>;

// info 创建 page_navigate_page 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageNavigateTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageNavigateParams> {
  return {
    name: 'page_navigate_page',
    description:
      '在浏览器中执行导航：后退（back）、前进（forward）、刷新（reload）或跳转到指定 URL（url）。' +
      'URL 跳转会受网络访问策略约束。',
    parameters: pageNavigateSchema,
    // info url 跳转需要确认审批
    needsApprovalInput: (input) => input.type === 'url',
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const url = params.url ? ensureNavigationAllowed(deps, params.url) : undefined;
      const result = await deps.service.invokeFunction(
        conversationId,
        viewId,
        PAGE_NAVIGATE_FN,
        [params.type, url],
      );
      return formatInvokeResult(result);
    },
  };
}