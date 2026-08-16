import type { OpenClawSkill } from '../../core/types';
import type { FeatureChatParams } from '../shared/featureChatParams';

// info re-export FeatureChatParams 供 EdgeAiAgent 统一导入
export type { FeatureChatParams };

// info Edge AI 意图识别结果类型
export type IntentKind = 'url' | 'search' | 'fallback';

// info Edge AI 意图识别返回
export interface EdgeIntentResult {
  // info 意图类型
  kind: IntentKind;
  // info 识别结果（URL 或搜索词）
  result: string;
  // info 建议使用的搜索引擎
  searchProvider?: string;
  // info 辅助提示
  hint?: string;
}

// info Edge AI 书签元数据生成参数
export interface BookmarkMetaParams {
  // info 书签标题
  title: string;
  // info 书签 URL
  url: string;
  // info 页面 meta description（可选）
  metaDescription?: string;
}

// info Edge AI 书签元数据生成结果
export interface BookmarkMetaResult {
  // info AI 生成的描述
  description: string;
  // info AI 推荐的书签标签
  tags: string[];
}

// info Edge AI 对话 SSE 流式事件类型
export type EdgeChatSseEvent =
  | { type: 'text-delta'; content: string }
  | { type: 'think'; content: string }
  | {
      type: 'tool-call';
      toolName: string;
      args: Record<string, unknown>;
      toolCallId?: string;
    }
  | { type: 'tool-result'; toolName: string; result: unknown; toolCallId?: string }
  | {
      type: 'tool-error';
      toolName: string;
      toolCallId?: string;
      error: unknown;
    }
  | {
      type: 'tool-approval-request';
      approvalId: string;
      toolCallId: string;
      toolName: string;
      providerMetadata?: Record<string, unknown>;
    }
  | {
      type: 'token-usage';
      inputTokens: number;
      outputTokens: number;
      cachedTokens: number;
      reasoningTokens: number;
      totalTokens: number;
    }
  | { type: 'ask_user'; question: string; conversationId: string }
  | { type: 'done'; finishReason: string }
  | {
      type: 'error';
      message: string;
      code: string;
      /** HTTP 状态码（如 429/401/503） */
      statusCode?: number;
      /** 是否可重试 */
      retryable?: boolean;
      /** 服务器建议重试等待（ms） */
      retryAfterMs?: number;
    };

// info Edge 元素语义属性
export interface EdgeElementSemanticAttributes {
  // info ARIA 标签
  ariaLabel?: string;
  // info 表单标签文本
  labelText?: string;
  // info 占位文本
  placeholder?: string;
  // info 标题文本
  title?: string;
  // info 图片替代文本
  alt?: string;
  // info 字段名称
  name?: string;
  // info 控件类型
  type?: string;
}

// info Edge 元素交互状态
export interface EdgeElementSemanticStates {
  // info 是否可交互
  interactive: boolean;
  // info 是否可聚焦
  focusable: boolean;
  // info 是否禁用
  disabled: boolean;
  // info 是否选中
  checked: boolean;
  // info 是否被选择
  selected: boolean;
  // info 是否展开
  expanded?: boolean;
  // info 是否按下
  pressed?: boolean;
  // info 是否必填
  required: boolean;
  // info 是否无效
  invalid: boolean;
  // info 是否可见
  visible: boolean;
}

// info Edge 元素关系摘要项
export interface EdgeElementRelationSummary {
  // info 元素标签
  tagName: string;
  // info 元素角色
  role: string;
  // info 元素名称
  name: string;
  // info 文本摘要
  textPreview: string;
}

// info Edge 元素关系上下文
export interface EdgeElementRelations {
  // info 父级元素摘要
  parent?: EdgeElementRelationSummary;
  // info 前一个兄弟元素摘要
  previousSibling?: EdgeElementRelationSummary;
  // info 后一个兄弟元素摘要
  nextSibling?: EdgeElementRelationSummary;
  // info 子元素摘要列表
  children: EdgeElementRelationSummary[];
}

// info Edge 元素语义上下文
export interface EdgeElementSemanticContext {
  // info 元素角色
  role: string;
  // info 可访问名称
  accessibleName: string;
  // info 语义属性
  attributes: EdgeElementSemanticAttributes;
  // info 交互状态
  states: EdgeElementSemanticStates;
  // info 关系上下文
  relations: EdgeElementRelations;
  // info 简化 DOM 摘要
  domSummary: string;
}

// info Edge 元素页面标题项
export interface EdgeElementPageHeading {
  // info 标题层级
  level: number;
  // info 标题文本
  text: string;
}

// info Edge 元素页面上下文
export interface EdgeElementPageContext {
  // info 页面标题
  title: string;
  // info 页面地址
  url: string;
  // info 页面描述
  description?: string;
  // info 页面标题层级
  headings: EdgeElementPageHeading[];
  // info 所在区域标题
  sectionHeading?: string;
  // info 附近文本
  nearbyText?: string;
}

// info Edge 元素意图分类
export type EdgeElementIntentCategory =
  | 'navigation'
  | 'form-field'
  | 'action-button'
  | 'toggle-control'
  | 'selection-control'
  | 'media'
  | 'content'
  | 'feedback-message'
  | 'unknown';

// info Edge 元素意图
export interface EdgeElementIntent {
  // info 意图分类
  category: EdgeElementIntentCategory;
  // info 意图标签
  label: string;
  // info 置信度
  confidence: number;
  // info 分类原因
  reason: string;
}

// info Edge 元素建议动作类型
export type EdgeElementActionKind =
  | 'click'
  | 'type'
  | 'press'
  | 'hover'
  | 'select'
  | 'fill'
  | 'scrollIntoView'
  | 'summarize'
  | 'explain'
  | 'copyText';

// info Edge 元素建议动作
export interface EdgeElementPossibleAction {
  // info 动作类型
  action: EdgeElementActionKind;
  // info 动作标签
  label: string;
  // info 建议原因
  reason: string;
  // info 是否需要用户输入
  requiresInput?: boolean;
}

// info Edge 元素上下文
export interface EdgeElementContext {
  // info CSS 选择器路径
  selector: string;
  // info 元素 tagName
  tagName: string;
  // info 元素 outerHTML
  outerHTML: string;
  // info 元素可见文本
  innerText: string;
  // info 计算样式
  computedStyles: Record<string, string>;
  // info 元素 class 列表
  classList: string[];
  // info 元素语义上下文
  semantic?: EdgeElementSemanticContext;
  // info 页面上下文
  pageContext?: EdgeElementPageContext;
  // info 元素意图
  elementIntent?: EdgeElementIntent;
  // info 建议动作列表
  possibleActions?: EdgeElementPossibleAction[];
  // info 元素位置尺寸
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

// info Edge 整页元信息
export interface EdgePageMeta {
  // info 页面标题
  title: string;
  // info 页面 URL
  url: string;
  // info meta description
  description?: string;
  // info html lang
  language?: string;
}

// info Edge 整页标题项
export interface EdgePageHeading {
  // info 标题层级 1-6
  level: number;
  // info 标题文本
  text: string;
}

// info Edge 整页表单项
export interface EdgePageForm {
  // info 表单 action
  action?: string;
  // info 表单 method
  method?: string;
  // info 字段 name 列表
  fieldNames: string[];
}

// info Edge 整页主要区域
export interface EdgePageRegion {
  // info 标签名
  tag: string;
  // info 文本预览
  textPreview: string;
}

// info Edge 整页结构大纲
export interface EdgePageOutline {
  // info 标题层级
  headings: EdgePageHeading[];
  // info 表单列表
  forms: EdgePageForm[];
  // info 主要区域摘要
  mainRegions: EdgePageRegion[];
}

// info Edge 整页资源清单
export interface EdgePageResources {
  // info 图片列表
  images: Array<{ src: string; alt?: string }>;
  // info 链接列表
  links: Array<{ href: string; text: string }>;
  // info iframe 数量
  iframeCount: number;
  // info 样式表数量
  stylesheetCount: number;
}

// info Edge 整页上下文（与前端 CapturedPageContext 对齐）
export interface EdgePageContext {
  // info 页面元信息
  meta: EdgePageMeta;
  // info 页面正文（截断 10KB）
  mainText: string;
  // info 页面结构大纲
  outline: EdgePageOutline;
  // info 资源清单
  resources: EdgePageResources;
  // info 完整 HTML（截断 50KB）
  fullHtml: string;
  // info 页面截图（base64）
  screenshot?: string;
}

// info Edge AI 对话请求参数（继承通用基类型，追加 Edge 特有字段）
export interface EdgeChatParams extends FeatureChatParams {
  // info 选中元素上下文
  elementContext?: EdgeElementContext;
  // info 整页上下文（F8 新增）
  pageContext?: EdgePageContext;
  // info 技能过滤（按 slug 匹配，为空则全部启用）
  skillFilter?: string[];
  // info 当前标签页 URL
  tabUrl?: string;
  // info 页面操作目标 Tab ID（perceive/click/scroll 路由键，运行时绑定当前活跃 Tab）
  tabId?: string;
  // info 权限模式
  permissionMode?: 'explore' | 'ask' | 'auto';
  // info 会话状态标记
  sessionStatus?: 'active' | 'idle';
}

// info 按 Feature 过滤 Skills
// info 带 feature 前缀（edge-/desktop-/wallpaper-）的 skill 仅匹配对应 feature
// info 无前缀的通用 skill 对所有 feature 可用
export function filterSkillsByFeature(
  skills: OpenClawSkill[],
  feature: string,
): OpenClawSkill[] {
  return skills.filter((s) => {
    if (!s.enabled) return false;

    const hasFeaturePrefix =
      s.slug.startsWith('edge-') ||
      s.slug.startsWith('desktop-') ||
      s.slug.startsWith('wallpaper-');

    if (hasFeaturePrefix) {
      return s.slug.startsWith(`${feature}-`);
    }

    return true;
  });
}

// ============================================================================
// F37-AI浏览器智能体 类型定义
// ============================================================================

// info 可交互元素索引条目（renderer → main 感知结果）
export interface InteractiveElementEntry {
  // info 元素索引（全局唯一，AI 通过此索引引用元素）
  index: number;
  // info DOM 层级深度（用于缩进展示父子关系，0=顶层）
  depth?: number;
  // info 元素标签名
  tagName: string;
  // info 元素角色（ARIA role 或推断的角色）
  role: string;
  // info 可访问名称
  accessibleName: string;
  // info 元素文本预览（截断 50 字符）
  textPreview: string;
  // info 元素选择器（用于操作定位）
  selector: string;
  // info 可执行动作列表（复用 EdgeElementActionKind 类型）
  availableActions: EdgeElementActionKind[];
  // info 关键属性（placeholder/name/href/type 等，便于 AI 理解元素用途）
  keyAttributes?: Record<string, string>;
  // info 元素位置尺寸（含文档坐标）
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
    docX?: number;
    docY?: number;
  };
  // info 是否为危险操作元素（产品需求文档 5.2 节第二层防护标记）
  isDangerous?: boolean;
  // info 危险原因（PASSWORD_FIELD/FILE_UPLOAD/SUBMIT_BUTTON/DANGEROUS_KEYWORD/DATA_ATTRIBUTE/NAVIGATION_LINK）
  dangerReason?: string;
  // info 元素自身是否为可滚动容器（对齐 page-agent data-scrollable，内联进元素行供模型用 index 定位滚动）
  scrollable?: {
    // info 纵向可滚动
    canScrollY: boolean;
    // info 横向可滚动
    canScrollX: boolean;
    // info 上方还可滚动像素（纵向）
    top: number;
    // info 下方还可滚动像素（纵向）
    bottom: number;
    // info 左侧还可滚动像素（横向）
    left: number;
    // info 右侧还可滚动像素（横向）
    right: number;
  };
}

// info 只读内容块（段落、列表项等非交互元素）
export interface ReadOnlyBlock {
  // info 块索引
  index: number;
  // info 块类型（paragraph/list/heading/table）
  type: 'paragraph' | 'list' | 'heading' | 'table';
  // info 文本预览（截断 200 字符）
  textPreview: string;
  // info 块选择器
  selector: string;
}

// info 页面感知结果
export interface PagePerceiveResult {
  // info 页面标题
  pageTitle: string;
  // info 当前 URL
  url: string;
  // info 视口信息
  viewport: {
    scrollX: number;
    scrollY: number;
    width: number;
    height: number;
    pageWidth?: number;
    pageHeight?: number;
  };
  // info 可交互元素列表
  elements: InteractiveElementEntry[];
  // info DOM 树文本串行化（对齐 page-agent flatTreeToString，串联交互元素与非交互文本）
  domTreeText?: string;
  // info 页面文本摘要（domTreeText 就绪后逐步废弃，暂保留兼容）
  pageTextSummary: string;
  // info 只读内容块列表（includeReadOnly=true 时返回）
  readOnlyBlocks?: ReadOnlyBlock[];
  // info 可滚动容器列表（对齐 page-agent data-scrollable，提示模型可定向滚动某区域）
  scrollableContainers?: Array<{
    tag: string;
    canScrollY: boolean;
    canScrollX: boolean;
    scrollableHeight: number;
    scrollableWidth: number;
  }>;
}

// info 点击操作结果
export interface PageClickResult {
  // info 操作是否成功
  success: boolean;
  // info 点击的元素描述
  clickedElement: string;
  // info 操作后页面是否发生了导航
  navigated: boolean;
  // info 如果导航了，新页面 URL
  newUrl?: string;
  // info 操作后的页面变化描述
  pageChange: string;
}

// info 文本输入操作结果
export interface PageTypeResult {
  // info 操作是否成功
  success: boolean;
  // info 输入的目标元素描述
  typedElement: string;
  // info 实际输入的文本（可能因 maxlength 截断）
  typedText: string;
  // info 实际使用的输入方式（native-setter=原生 setter，direct=直接赋值）
  inputMethod: 'native-setter' | 'direct';
}

// info 滚动操作结果
export interface PageScrollResult {
  // info 操作是否成功
  success: boolean;
  // info 滚动到的位置描述
  scrolledTo: string;
  // info 新的滚动位置
  newScrollPosition: { x: number; y: number };
}

// info 下拉选择操作结果
export interface PageSelectResult {
  // info 操作是否成功
  success: boolean;
  // info 选择的元素描述
  selectedElement: string;
  // info 选中的值
  selectedValue: string;
  // info 可用选项列表
  availableOptions: string[];
}

// info 悬停操作结果
export interface PageHoverResult {
  // info 操作是否成功
  success: boolean;
  // info 悬停的元素描述
  hoveredElement: string;
}

// info 按键操作结果
export interface PagePressResult {
  // info 操作是否成功
  success: boolean;
  // info 按下的键名
  pressedKey: string;
  // info 按键目标元素描述
  targetElement: string;
}

// info 元素详情获取结果
export interface PageElementDetail {
  // info 操作是否成功
  success: boolean;
  // info 元素标签名
  tagName: string;
  // info 元素 outerHTML（截断 2000 字符）
  outerHTML: string;
  // info 元素 innerText（截断 1000 字符）
  innerText: string;
  // info 元素属性键值对
  attributes: Record<string, string>;
  // info 关键计算样式（display/visibility/position/pointer-events 等）
  computedStyles: Record<string, string>;
  // info 元素位置尺寸（含文档坐标）
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
    docX: number;
    docY: number;
  };
}

// info 页面操作错误响应（任何 action 失败时返回）
export interface PageActionError {
  // info 操作失败（固定为 false）
  success: false;
  // info 错误信息
  error: string;
  // info 错误码
  errorCode: PageActionErrorCode;
}

// info 页面操作错误码
export type PageActionErrorCode =
  | 'ELEMENT_NOT_FOUND'
  | 'ELEMENT_NOT_INTERACTIVE'
  | 'TIMEOUT'
  | 'CSP_BLOCKED'
  | 'INDEX_NOT_FOUND'
  | 'WEBVIEW_NOT_READY'
  | 'PAGE_NOT_SCROLLABLE'
  | 'INVALID_VALUE'
  | 'UNSUPPORTED_MULTIPLE'
  | 'REGION_NOT_FOUND'
  | 'EMPTY_CONTENT'
  | 'INVALID_KEY'
  | 'NO_FOCUSED_ELEMENT'
  | 'NAVIGATION_INTERRUPTED'
  | 'WEBVIEW_NOT_FOUND'
  | 'FORBIDDEN_ACTION'
  | 'ELEMENT_ACTION_FAILED';

// info 页面操作类型（对齐 IPC 通道 action 字段）
export type PageActionKind =
  | 'click'
  | 'type'
  | 'scroll'
  | 'select'
  | 'hover'
  | 'press'
  | 'get_element_detail';

// info 页面操作结果联合类型（成功结果，不含错误）
export type PageActionResult =
  | PageClickResult
  | PageTypeResult
  | PageScrollResult
  | PageSelectResult
  | PageHoverResult
  | PagePressResult
  | PageElementDetail;

// info 页面操作返回类型（成功结果或错误）
export type PageActionResponse = PageActionResult | PageActionError;
