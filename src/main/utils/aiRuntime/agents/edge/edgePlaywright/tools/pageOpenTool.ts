// info page_open_page 工具：打开/导航 URL，成功后返回页面概要（零旧代码）
// info 定位：对齐 VS Code open_browser_page 核心行为 —— 同 host 已共享页面复用检测、
// info forceNew 强制新建、url 省略时返回当前会话共享页面清单；导航前经网络过滤前置校验。
// info 审批：携带 url 时需确认（确认后执行）。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import {
  EdgeBrowserToolDeps,
  buildSharedPagesContext,
  ensureNavigationAllowed,
  findViewsByHost,
  formatBrowserViewList,
  formatInvokeResult,
  formatSummary,
} from './types';

// info 导航函数定义：等待 domcontentloaded 后回传最终 URL
// info 参数按 invokeFunction 的 (page, ...args) spread 契约传入（对齐 VS Code）
const PAGE_OPEN_FN = `async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  return page.url();
}`;

// info 参数：url 可选（省略则返回当前会话共享页面清单），forceNew 强制新建标签页
const pageOpenSchema = z.object({
  url: z
    .string()
    .describe(
      '要打开的目标 URL，必须是以 file:/http:/https: 等 scheme 开头的绝对 URI。' +
      '省略则返回当前与你共享的页面清单。',
    )
    .optional(),
  forceNew: z
    .boolean()
    .describe('是否强制打开新页面，即使已存在同 host 的共享页面。默认 false。')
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
      '省略 url 时返回当前与你共享的页面清单。' +
      '重要：只要可能应优先复用已有页面，仅当你无法复用已有标签页时才调用本工具。' +
      '打开前会校验网络访问策略。',
    parameters: pageOpenSchema,
    // info 携带 url 时触发确认审批
    needsApprovalInput: (input) => typeof input.url === 'string' && input.url.length > 0,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const views = deps.listViews?.() ?? [];

      // info url 省略：返回当前会话共享页面清单（对齐 VS Code 无 url 分支）
      if (!params.url) {
        const context = buildSharedPagesContext(views, true, deps.networkFilter);
        if (context) {
          return context;
        }
        const summary = await deps.service.getSummary(conversationId, viewId, true);
        return formatSummary(summary);
      }

      const url = ensureNavigationAllowed(deps, params.url);

      // info 同 host 复用检测（对齐 VS Code findExistingPagesByHost + getExistingPagesResult）：
      // info 非 forceNew 且已存在同 host 共享页面时，返回复用提示，避免模型盲目新建标签页
      if (!params.forceNew) {
        const shared = findViewsByHost(views, url, { includeBlank: true, sharedOnly: true });
        if (shared.length > 0) {
          return (
            `已存在同 host 的共享页面，建议复用其中一个而非打开新页面：\n` +
            `${formatBrowserViewList(shared, { networkFilter: deps.networkFilter })}\n\n` +
            `如确实需要打开新页面，请携带 forceNew: true 重新调用。`
          );
        }
      }

      const result = await deps.service.invokeFunction(conversationId, viewId, PAGE_OPEN_FN, [url]);
      return formatInvokeResult(result);
    },
  };
}