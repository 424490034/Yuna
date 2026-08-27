// info page_run_playwright_code 工具：运行 Playwright 代码片段或续等 deferred 结果（零旧代码）
// info 定位：在 vm 隔离页上下文执行模型提供的 Playwright 代码；deferredResultId 用于续等先前中断的执行。
// info 审批：首次执行需确认；续等 deferred 结果无需确认。
// info 对齐 VS Code：参数采用 camelCase（code/deferredResultId/timeoutMs），代码包装为 async (page) => { ... }。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgeBrowserToolDeps, formatInvokeResult } from './types';

const pageRunCodeSchema = z.object({
  code: z
    .string()
    .describe(
      '要执行的 Playwright 代码片段。必须简洁、目标单一、自包含。' +
      "禁止直接访问 document/window，只能通过 page 对象，例如 return page.evaluate(() => document.title)。" +
      '续等 deferred 结果时省略。',
    )
    .optional(),
  deferredResultId: z
    .string()
    .describe('若前一次调用返回了 deferredResultId，传入它续等该执行完成。')
    .optional(),
  timeoutMs: z
    .number()
    .describe('等待代码完成的最大毫秒数。默认 5000。')
    .optional(),
});

type PageRunCodeParams = z.infer<typeof pageRunCodeSchema>;

// info 创建 page_run_playwright_code 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageRunCodeTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageRunCodeParams> {
  return {
    name: 'page_run_playwright_code',
    description:
      '运行一段 Playwright 代码片段控制浏览器页面；仅当其他浏览器工具不足以完成任务时使用。' +
      '可通过 deferredResultId 续等前一次的执行结果。代码在隔离环境中执行并动态限时。',
    parameters: pageRunCodeSchema,
    // info 续等 deferred 无需审批；首次执行需确认（会话内首次确认后由宿主自动放行）
    needsApprovalInput: (input) => !input.deferredResultId,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      // info 续等先前执行的 deferred 结果
      if (params.deferredResultId) {
        const result = await deps.service.waitForDeferredResult(
          conversationId,
          params.deferredResultId,
          params.timeoutMs ?? 5_000,
        );
        return formatInvokeResult(result);
      }
      if (!params.code) {
        throw new Error('Either "code" or "deferredResultId" must be provided.');
      }
      const result = await deps.service.invokeFunction(
        conversationId,
        viewId,
        `async (page) => { ${params.code} }`,
        undefined,
        params.timeoutMs ?? 5_000,
      );
      return formatInvokeResult(result);
    },
  };
}