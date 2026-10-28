// info 全模块类型契约（集成浏览器 common 层；注释已按开源脱敏规则重写）
// info 定位：types.ts 是本模块的单一规范源，其余文件统一从这里 import 类型与错误码，
// info 避免各处重复定义导致契约漂移。owner/audience/组过滤/CDP 消息/工具参数全部在此。
// info 命名采用 Edge- 前缀以区分于 VS Code 原语；语义等价，架构一致。

// ---------------------------------------------------------------------------
// info 共享类型
// ---------------------------------------------------------------------------

// info 视图控制方：用户或 AI 智能体（按会话维度）
export type EdgeViewOwner =
  | { readonly type: 'user' }
  | { readonly type: 'agent'; readonly sessionId: string };

// info 授予某智能体访问某视图的标识；省略的字段视为通配（sessionId 省略则匹配该角色的所有会话）
export interface EdgeViewAgentAudience {
  readonly type: 'agent';
  readonly sessionId?: string;
}

// info 当前仅支持智能体 audience；后续可扩展用户分组
export type EdgeViewAudience = EdgeViewAgentAudience;

// info 判断两个 audience 是否完全相等（含通配语义）
// info @param first 待比较 audience
// info @param second 待比较 audience
// info @returns 是否完全相等
export function equalsEdgeViewAudience(first: EdgeViewAudience, second: EdgeViewAudience): boolean {
  return first.type === second.type && first.sessionId === second.sessionId;
}

// info 判断候选 audience 是否满足某 pattern（pattern 省略字段按通配处理）
// info @param candidate 候选 audience
// info @param pattern 匹配规则（省略字段通配）
// info @returns 是否匹配
export function matchesEdgeViewAudience(candidate: EdgeViewAudience, pattern: EdgeViewAudience): boolean {
  return (
    candidate.type === pattern.type &&
    (pattern.sessionId === undefined || pattern.sessionId === candidate.sessionId)
  );
}

// info 页面共享状态：不可用（视图销毁/不可访问）/ 未共享 / 已共享
export enum EdgeSharingState {
  Unavailable = 'unavailable',
  NotShared = 'not-shared',
  Shared = 'shared',
}

// info 单个视图的完整共享快照（供感知层输出）
export interface EdgeSharingStateSnapshot {
  readonly state: EdgeSharingState;
  readonly audiences: readonly EdgeViewAudience[];
}

// info 元素祖先链片段（用于给模型提供 DOM 路径上下文）
export interface EdgeIElementAncestor {
  readonly tagName: string;
  readonly id?: string;
  readonly classNames?: string[];
}

export interface EdgeIElementData {
  readonly url?: string;
  readonly elementId?: string;
  readonly ref?: string;
  readonly comment?: string;
  readonly outerHTML: string;
  readonly computedStyle: string;
  readonly computedStyles: Record<string, string>;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly dimensions?: {
    readonly top: number;
    readonly left: number;
    readonly width: number;
    readonly height: number;
  };
  readonly ancestors?: readonly EdgeIElementAncestor[];
  readonly attributes?: Record<string, string>;
  readonly innerText?: string;
  readonly hidden?: boolean;
  readonly interactive?: boolean;
  readonly href?: string;
  readonly value?: string;
}

// ---------------------------------------------------------------------------
// info 页面注册表 / 生命周期事件
// ---------------------------------------------------------------------------

// info 视图创建事件（供页面注册表对外广播）
export interface EdgeViewCreatedEvent {
  readonly id: string;
  readonly initialUrl?: string;
}

// info 导航事件
export interface EdgeViewNavigationEvent {
  readonly url: string;
  readonly title: string;
}

// info 标题变更事件
export interface EdgeViewTitleChangeEvent {
  readonly title: string;
}

// info favicon 变更事件
export interface EdgeViewFaviconChangeEvent {
  readonly favicon: string | undefined;
}

// info audience 变更事件
export interface EdgeViewAudiencesChangeEvent {
  readonly audiences: readonly EdgeViewAudience[];
}

// info 查询视图（校验 tabId 有效性与共享态的辅助结构）
export interface EdgeViewQueryResult {
  readonly ok: boolean;
  readonly shared: boolean;
  readonly webContentsId?: number;
  readonly tabId?: string;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

// info CDP 请求（JSON-RPC 消息结构）
export interface EdgeCdpRequest {
  readonly id: number;
  readonly method: string;
  readonly params?: unknown;
  readonly sessionId?: string;
}

// info CDP 响应
export interface EdgeCdpResponse {
  readonly id: number;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
  readonly sessionId?: string;
}

// info CDP 事件
export interface EdgeCdpEventMessage {
  readonly method: string;
  readonly params: unknown;
  readonly sessionId?: string;
}

// info 结构化 CDP 请求类型守卫：校验 id/method 必填且类型正确
// info @param value 任意输入
// info @returns 是否为合法 EdgeCdpRequest
export function isEdgeCdpRequest(value: unknown): value is EdgeCdpRequest {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<EdgeCdpRequest>;
  if (typeof candidate.id !== 'number' || typeof candidate.method !== 'string') {
    return false;
  }
  if (candidate.sessionId !== undefined && typeof candidate.sessionId !== 'string') {
    return false;
  }
  return true;
}

// info CDP 目标信息（；edgeViewId 为自有注入字段，
// info 用于 Page↔viewId 匹配采用 vscodeBrowserViewId 方案）
export interface EdgeCDPTargetInfo {
  targetId: string;
  type: string;
  title: string;
  url: string;
  attached: boolean;
  canAccessOpener: boolean;
  browserContextId?: string;
  edgeViewId?: string;
}

// info 浏览器版本信息（用于 Browser.getVersion 合成响应）
export interface EdgeCDPBrowserVersion {
  protocolVersion: string;
  product: string;
  revision: string;
  userAgent: string;
  jsVersion: string;
}

// ---------------------------------------------------------------------------
// info 错误码
// ---------------------------------------------------------------------------

// info 收到的结构化 CDP 请求非法（id/method 缺失或类型错误）
export const EDGE_CDP_MESSAGE_INVALID = 'EDGE_CDP_MESSAGE_INVALID';
// info 目标 URL 命中网络过滤拒绝策略
export const EDGE_NETWORK_DENIED = 'EDGE_NETWORK_DENIED';
// info CDP 附加冲突：调试器已被其他方（如用户 F12 开发者工具）占用，无法附加
export const EDGE_CDP_ATTACH_CONFLICT = 'EDGE_CDP_ATTACH_CONFLICT';
// info 附加冲突时面向模型/用户的友好提示文案（F4：DevTools 冲突显式处理）
export const EDGE_CDP_ATTACH_CONFLICT_MESSAGE =
  '无法附加浏览器调试器：检测到开发者工具（F12）已打开。请关闭开发者工具后重试。';

// info 统一错误码集合（供协作方常量引用）
export const EdgeErrorCode = {
  MESSAGE_INVALID: EDGE_CDP_MESSAGE_INVALID,
  NETWORK_DENIED: EDGE_NETWORK_DENIED,
  ATTACH_CONFLICT: EDGE_CDP_ATTACH_CONFLICT,
} as const;

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

// info 组过滤条件：按 audience 匹配或显式 browserId 白名单（二者择一或并存）
export interface EdgeViewGroupFilter {
  readonly audience?: EdgeViewAudience;
  readonly browserIds?: readonly string[];
}

// info 判断某视图是否应纳入组（采用 matchesBrowserViewGroupFilter）
// info @param browserId 视图 ID
// info @param audiences 视图当前授权的 audience 列表
// info @param filter 组过滤条件
// info @returns 是否纳入
export function matchesEdgeViewGroupFilter(
  browserId: string,
  audiences: readonly EdgeViewAudience[],
  filter: EdgeViewGroupFilter,
): boolean {
  const audienceFilter = filter.audience;
  return (
    (filter.browserIds?.includes(browserId) === true) ||
    (audienceFilter !== undefined &&
      audiences.some((audience) => matchesEdgeViewAudience(audienceFilter, audience)))
  );
}

// info 组级发布订阅回调（避免依赖重型 Event 库，保持主进程轻量）
export type EdgeGenericListener = () => void;
export type EdgeMessageListener = (message: EdgeCdpResponse | EdgeCdpEventMessage) => void;

// info 组实例契约：一个组等价于一个 CDP browser 端点
export interface EdgeViewGroupLike {
  readonly id: string;

  // info 组销毁时回调
  onDidDestroy(listener: EdgeGenericListener): void;
  // info 组收到 CDP 事件/响应时回调
  onCDPMessage(listener: EdgeMessageListener): void;

  // info 向组级 browser 代理发送一条 CDP 请求
  sendCDPMessage(message: EdgeCdpRequest): void;

  // info 销毁组（视图仅解绑，不销毁）
  dispose(): void;
}

// info 组生命周期服务契约（采用 IBrowserViewGroupService）
export interface EdgeViewGroupServiceLike {
  // info 监听某组销毁
  onDynamicDidDestroy(groupId: string, listener: EdgeGenericListener): void;
  // info 转发某组收到的 CDP 消息
  onDynamicCDPMessage(groupId: string, listener: EdgeMessageListener): void;

  // info 创建组（filter 决定纳入哪些视图）
  createGroup(filter: EdgeViewGroupFilter): Promise<string>;
  // info 销毁组
  destroyGroup(groupId: string): Promise<void>;
  // info 向组发送 CDP 消息
  sendCDPMessage(groupId: string, message: EdgeCdpRequest): Promise<void>;
}

// ---------------------------------------------------------------------------
// info 感知层（playwrightTab）产出
// ---------------------------------------------------------------------------

// info 页面最近事件（环形缓冲，每页每类上限条数）
export interface EdgePageRecentEvents {
  readonly consoleErrors: readonly string[];
  readonly consoleWarnings: readonly string[];
  readonly pageErrors: readonly string[];
  readonly failedRequests: readonly string[];
  readonly downloads: readonly string[];
}

// info 页面概要（getSummary 产出，供模型观测）
export interface EdgeSummaryResult {
  readonly title: string;
  readonly url: string;
  readonly activeDialog?: string;
  readonly fileChooserActive?: boolean;
  readonly events: EdgePageRecentEvents;
  readonly ariaSnapshot?: string;
  readonly networkPolicyError?: string;
}

// info 把 EdgeSummaryResult 格式化为面向模型的纯文本（服务层与工具层共用）
// info @param summary 页面概要
// info @returns 格式化文本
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

// info 元素上下文（elementContext.ts 产出）
export interface EdgeElementContext {
  readonly ref: string;
  readonly htmlPath: string;
  readonly outerHTML: string;
  readonly css: string;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly attributes: Record<string, string>;
  readonly hidden: boolean;
}

// ---------------------------------------------------------------------------
// info 服务层（PlaywrightService）产出
// ---------------------------------------------------------------------------

export interface EdgeInvokeFunctionResult {
  result?: unknown;
  error?: string;
  summary: string;
  // info 超时未完成时返回此 id，供 waitForDeferredResult 续等
  deferredResultId?: string;
}

// info 截图目标矩形（CSS 像素坐标）
export interface EdgePageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

// info 截图产出（模式 + JPEG base64 数据，供工具层拼装 data URI）
export interface EdgeScreenshotResult {
  readonly mode: 'element' | 'viewport';
  readonly base64: string;
}

// info Playwright 服务最小面（工具层可见的公开方法）
// info 放在底座类型模块，避免工具层与服务层反向依赖 tools/types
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

// info 截图换算所需的仿真信息提供者（wire 注入，避免服务与 wire 循环依赖）
// info ：screenRect = pageRect × visualViewportScale × zoomFactor × emulationScale
export interface EdgeScreenshotScaleProvider {
  // info 仿真缩放系数（布局缩放 × 宿主缩放；无仿真器回退 1）
  getEmulationScale(webContentsId: number): number;
  // info 页面视觉视口缩放（CDP Page.getLayoutMetrics，失败回退 1）
  getVisualViewportScale(webContentsId: number): Promise<number>;
}

// ---------------------------------------------------------------------------
// info 网络过滤
// ---------------------------------------------------------------------------

// info 网络过滤校验结果
export interface EdgeNetworkCheckResult {
  readonly allowed: boolean;
  readonly reason?: string;
}

// info 网络过滤器契约（networkFilter.ts Task 11 实现；允许/拒绝域名列表，两列表空=全拒绝）
export interface EdgeNetworkFilterLike {
  // info 判断某个 URL 是否允许访问（网络侧校验，供导航与动作前置拦截）
  checkUrl(url: URL): EdgeNetworkCheckResult;
}

// ---------------------------------------------------------------------------
// info 工具参数公共类型（§11 工具面 zod schema 的集合；具体 schema 在各工具文件定义）
// ---------------------------------------------------------------------------

// info 元素定位入参：ref（aria-ref）或 selector 二选一，element 为人类可读描述（审批展示用）
export interface EdgeElementTargetParams {
  readonly ref?: string;
  readonly selector?: string;
  readonly element?: string;
}

export type EdgeToolApproval = 'none' | 'confirm' | 'force' | 'first-use';

// info 工具公共元信息（供 createEdgeBrowserTools 聚合与审批分发）
export interface EdgeToolMeta {
  readonly name: string;
  readonly approval: EdgeToolApproval;
}