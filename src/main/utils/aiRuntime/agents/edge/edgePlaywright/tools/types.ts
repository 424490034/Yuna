// info tools/ 公共类型与助手：工具面依赖契约 + 定位/过滤/格式化复用（零旧代码）
// info 定位：统一 10 个浏览器工具所需的服务层最小面、网络过滤前置校验、aria-ref/选择器解析与
// info invoke 结果格式化，避免各工具文件重复实现相同逻辑。AnyAgentTool 协议来自 ai/tools/_shared。

import { EdgeElementResolverLike } from '../edgeViewInspector';
import {
  EdgeInvokeFunctionResult,
  EdgeNetworkFilterLike,
  EdgeSummaryResult,
  EDGE_NETWORK_DENIED,
} from '../types';

// info Playwright 服务最小面（工具层可见的公开方法）
export interface EdgePlaywrightServiceLike {
  invokeFunction(
    conversationId: string,
    viewId: string,
    fnDef: string,
    args?: unknown[],
    timeoutMs?: number,
  ): Promise<EdgeInvokeFunctionResult>;
  getSummary(conversationId: string, viewId: string, full?: boolean): Promise<EdgeSummaryResult>;
  waitForPageAndGetSummary(conversationId: string, viewId: string, expectedUrl: string): Promise<EdgeSummaryResult>;
  replyToDialog(conversationId: string, viewId: string, accept: boolean, promptText?: string): Promise<string>;
  replyToFileChooser(conversationId: string, viewId: string, files: string[]): Promise<string>;
  waitForDeferredResult(conversationId: string, deferredResultId: string, timeoutMs: number): Promise<EdgeInvokeFunctionResult>;
  disposeSession(conversationId: string): Promise<void>;
}

// info 工具工厂统一依赖（conversation/view 均在工具创建时按会话封装）
export interface EdgeBrowserToolDeps {
  readonly service: EdgePlaywrightServiceLike;
  readonly networkFilter?: EdgeNetworkFilterLike;
  readonly resolver?: EdgeElementResolverLike;
  readonly getConversationId: () => string;
  readonly getActiveViewId: () => string;
}

// info 把 aria-ref 或 CSS 选择器折叠为工具可用的内部选择器
// info @param ref aria-ref（优先）
// info @param selector CSS 选择器
// info @returns 最终选择器，两者均无返回 undefined
export function elementSelector(ref?: string, selector?: string): string | undefined {
  if (ref) {
    return `[aria-ref="${ref.replace(/"/g, '\\"')}"]`;
  }
  return selector;
}

// info 网络过滤前置拦截：http(s) 目标被拒时抛错，非网络 URL 原样放行
// info @param deps 工具依赖
// info @param rawUrl 目标 URL 字符串
// info @returns 可直接导航的 URL（被拒时抛 EDGE_NETWORK_DENIED）
export function ensureNavigationAllowed(deps: EdgeBrowserToolDeps, rawUrl: string): string {
  if (!deps.networkFilter) {
    return rawUrl;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return rawUrl;
  }
  const result = deps.networkFilter.checkUrl(parsed);
  if (!result.allowed) {
    throw new Error(result.reason ?? EDGE_NETWORK_DENIED);
  }
  return rawUrl;
}

// info 把 EdgeInvokeFunctionResult 格式化为面向模型的纯文本
// info 片段内联 3 行内便于快速浏览，末尾附完整概要
export function formatInvokeResult(result: EdgeInvokeFunctionResult): string {
  const lines: string[] = [];
  if (result.error) {
    lines.push(`Error: ${result.error}`);
  } else if (result.result !== undefined) {
    lines.push(`Result: ${typeof result.result === 'string' ? result.result : JSON.stringify(result.result)}`);
  }
  if (result.deferredResultId) {
    lines.push(`Deferred result id: ${result.deferredResultId} (use page_run_playwright_code to continue waiting)`);
  }
  if (result.summary) {
    lines.push('--- Page summary ---');
    lines.push(result.summary);
  }
  return lines.join('\n');
}

// info 抛出元素缺失错误的统一消息
export function assertElementLocated(selector: string | undefined): void {
  if (!selector) {
    throw new Error('A reference (ref) or CSS selector is required to locate the element');
  }
}

// info 把 EdgeSummaryResult 格式化为面向模型的纯文本（对齐服务层 _formatSummary）
export function formatSummary(summary: EdgeSummaryResult): string {
  const lines: string[] = [];
  if (summary.networkPolicyError) {
    lines.push(`[Network policy] ${summary.networkPolicyError}`);
    return lines.join('\n');
  }
  lines.push(`Title: ${summary.title}`);
  lines.push(`URL: ${summary.url}`);
  if (summary.activeDialog) {
    lines.push(`Active dialog: ${summary.activeDialog}`);
  }
  if (summary.fileChooserActive) {
    lines.push(`File chooser is active`);
  }
  lines.push(`Console errors (${summary.events.consoleErrors.length}): ${summary.events.consoleErrors.join(' | ')}`);
  lines.push(`Console warnings: ${summary.events.consoleWarnings.join(' | ')}`);
  lines.push(`Page errors: ${summary.events.pageErrors.join(' | ')}`);
  if (summary.ariaSnapshot) {
    lines.push('--- ARIA snapshot ---\n' + summary.ariaSnapshot);
  }
  return lines.join('\n');
}