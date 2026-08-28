// info tools/ 公共类型与助手：工具面依赖契约 + 定位/过滤/格式化复用（零旧代码）
// info 定位：统一 10 个浏览器工具所需的服务层最小面、网络过滤前置校验、aria-ref/选择器解析与
// info invoke 结果格式化，避免各工具文件重复实现相同逻辑。AnyAgentTool 协议来自 ai/tools/_shared。

import {
  EdgeInvokeFunctionResult,
  EdgeNetworkFilterLike,
  EdgePageRect,
  EdgeScreenshotResult,
  EdgeSummaryResult,
  EDGE_NETWORK_DENIED,
} from '../types';
import { refToSelector } from '../elementContext';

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
  captureScreenshot(conversationId: string, viewId: string, pageRect?: EdgePageRect): Promise<EdgeScreenshotResult>;
  getConsoleLogs(conversationId: string, viewId: string): Promise<string[]>;
  replyToDialog(conversationId: string, viewId: string, accept: boolean, promptText?: string): Promise<string>;
  replyToFileChooser(conversationId: string, viewId: string, files: string[]): Promise<string>;
  waitForDeferredResult(conversationId: string, deferredResultId: string, timeoutMs: number): Promise<EdgeInvokeFunctionResult>;
  disposeSession(conversationId: string): Promise<void>;
}

// info 浏览器视图条目最小面（供同 host 复用检测与共享清单展示）
export interface EdgeBrowserViewLike {
  readonly tabId: string;
  // info 页面 URL（webContents.getURL()）
  readonly url: string;
  // info 页面标题（webContents.getTitle()）
  readonly title: string;
  // info 是否已授予当前 agent audience（共享）
  readonly shared: boolean;
  // info 是否为当前活动（聚焦）视图（对齐 VS Code (active) 提示；未知时省略）
  readonly active?: boolean;
}

// info 工具工厂统一依赖（conversation/view 均在工具创建时按会话封装）
export interface EdgeBrowserToolDeps {
  readonly service: EdgePlaywrightServiceLike;
  readonly networkFilter?: EdgeNetworkFilterLike;
  readonly getConversationId: () => string;
  readonly getActiveViewId: () => string;
  // info 当前会话可见的浏览器视图清单（wire 注入 registry 快照；缺省为空）
  readonly listViews?: () => EdgeBrowserViewLike[];
}

// info 把 aria-ref 或 CSS 选择器折叠为工具可用的内部选择器（ref 复用 refToSelector 单一实现）
// info @param ref aria-ref（优先）
// info @param selector CSS 选择器
// info @returns 最终选择器，两者均无返回 undefined
export function elementSelector(ref?: string, selector?: string): string | undefined {
  if (ref) {
    return refToSelector(ref);
  }
  return selector;
}

// info 网络过滤前置拦截 + URL 规范化（对齐 VS Code prepareToolInvocation）：
// info ① 校验 URL 合法并规范化为 href（无效 URL 直接抛错，防止 goto 收到脏地址）；
// info ② http(s) 目标被拒时抛错；非网络 URL（file/custom 协议）规范化后原样放行。
// info @param deps 工具依赖
// info @param rawUrl 目标 URL 字符串
// info @returns 可直接导航的规范化 URL（被拒时抛 EDGE_NETWORK_DENIED）
export function ensureNavigationAllowed(deps: EdgeBrowserToolDeps, rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('You must provide a complete, valid URL.');
  }
  const url = parsed.href;
  if (!deps.networkFilter) {
    return url;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return url;
  }
  const result = deps.networkFilter.checkUrl(parsed);
  if (!result.allowed) {
    throw new Error(result.reason ?? EDGE_NETWORK_DENIED);
  }
  return url;
}

// info URL host 匹配（对齐 VS Code browserViewUrlMatches）：
// info ① file: 协议按协议匹配；② http(s) 按 host 精确或子域后缀匹配（www.example.com 与 example.com 互认）；
// info ③ includeBlank 时 about:blank/空 URL 视为匹配（用于"同 host 的空白新页可复用"判断）
// info @param candidateUrl 候选页面 URL
// info @param targetUrl 目标 URL
// info @param includeBlank 是否把空白页视为匹配
// info @returns 是否视为同 host
export function browserViewUrlMatches(candidateUrl: string | undefined, targetUrl: string, includeBlank = false): boolean {
  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return false;
  }
  if (target.protocol !== 'file:' && !target.host) {
    return false;
  }
  if (includeBlank && (!candidateUrl || candidateUrl === 'about:blank')) {
    return true;
  }
  let candidate: URL;
  try {
    candidate = new URL(candidateUrl ?? '');
  } catch {
    return false;
  }
  if (candidate.host === target.host) {
    return true;
  }
  if (target.protocol === 'file:' && candidate.protocol === 'file:') {
    return true;
  }
  return Boolean(
    candidate.host &&
      target.host &&
      (candidate.host.endsWith(`.${target.host}`) || target.host.endsWith(`.${candidate.host}`)),
  );
}

// info 查找与目标 URL 同 host 的浏览器视图（对齐 VS Code findExistingPagesByHost）
// info @param views 全部候选视图
// info @param url 目标 URL
// info @param options includeBlank 空白页匹配 / sharedOnly 仅已共享视图
// info @returns 匹配的视图列表
export function findViewsByHost(
  views: readonly EdgeBrowserViewLike[],
  url: string,
  options?: { readonly includeBlank?: boolean; readonly sharedOnly?: boolean },
): EdgeBrowserViewLike[] {
  return views.filter(
    (view) => browserViewUrlMatches(view.url, url, options?.includeBlank) && (options?.sharedOnly === true ? view.shared : true),
  );
}

// info 格式化浏览器视图清单为面向模型的纯文本（对齐 VS Code formatBrowserEditorList）：
// info 被网络策略拒绝的页面屏蔽标题与 URL（不向模型泄露），活动页附加 (active) 提示
// info @param views 视图列表
// info @param options networkFilter 网络过滤（屏蔽被拒页面）/ indent 缩进前缀
// info @returns 如 "- [tabId] 标题 (url) (active)"
export function formatBrowserViewList(
  views: readonly EdgeBrowserViewLike[],
  options?: { readonly networkFilter?: EdgeNetworkFilterLike; readonly indent?: string },
): string {
  const indent = options?.indent ?? '';
  const filter = options?.networkFilter;
  return views
    .map((view) => {
      // info 网络策略屏蔽：命中拒绝策略时隐藏标题与 URL（对齐 VS Code "Blocked by network domain policy"）
      let blocked = false;
      if (filter && view.url !== 'about:blank') {
        try {
          blocked = !filter.checkUrl(new URL(view.url)).allowed;
        } catch {
          blocked = false;
        }
      }
      const title = blocked ? 'Blocked by network domain policy' : view.title || 'Untitled';
      const displayUrl = blocked ? '' : ` (${view.url || 'about:blank'})`;
      const hint = view.active === true ? ' (active)' : '';
      return `${indent}- [${view.tabId}] ${title}${displayUrl}${hint}`;
    })
    .join('\n');
}

// info 构建"当前共享页面上下文"文本（对齐 VS Code getBrowserPagesContext）：
// info 无共享页面时返回 undefined；有共享则列出；存在未共享页面时附带提示
// info @param views 全部候选视图
// info @param canPromptUser 是否可提示用户共享（当前仅做提示，不触发交互）
// info @param networkFilter 网络过滤（屏蔽被拒页面标题/URL）
// info @returns 供 open 工具无 url 分支返回的上下文文本
export function buildSharedPagesContext(
  views: readonly EdgeBrowserViewLike[],
  canPromptUser: boolean,
  networkFilter?: EdgeNetworkFilterLike,
): string | undefined {
  const shared = views.filter((view) => view.shared);
  const unsharedCount = views.length - shared.length;
  if (shared.length === 0 && unsharedCount === 0) {
    return undefined;
  }
  let value = shared.length > 0
    ? '当前与你共享、可通过浏览器工具操作的页面：\n' + formatBrowserViewList(shared, { networkFilter })
    : '当前没有与你共享的浏览器页面。';
  if (unsharedCount > 0) {
    value += `\n\n另有 ${unsharedCount} 个页面已打开但未共享。`;
    value += canPromptUser
      ? `\n可使用 'page_open_page'（携带 url）打开新页面，或帮助用户共享已有页面。`
      : `\n可使用 'page_open_page'（携带 url）打开新页面。`;
  }
  return value;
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

// info 把 EdgeSummaryResult 格式化为面向模型的纯文本（服务层 _formatSummary 也复用此实现）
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
  lines.push(`Failed requests: ${summary.events.failedRequests.join(' | ')}`);
  if (summary.ariaSnapshot) {
    lines.push('--- ARIA snapshot ---\n' + summary.ariaSnapshot);
  }
  return lines.join('\n');
}