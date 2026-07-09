// info 消息角色
export type MessageRole = 'user' | 'assistant' | 'system';

// info 聊天消息
export interface ChatMessage {
  // info 消息唯一 ID
  id: string;
  // info 消息角色
  role: MessageRole;
  // info 消息内容
  content: string;
  // info 消息时间戳
  timestamp: number;
  // info 关联的工具调用记录
  toolCalls?: ToolCallRecord[];
  // info 思考/推理内容
  thinking?: string;
}

// info 聊天元素语义属性
export interface ChatElementSemanticAttributes {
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

// info 聊天元素交互状态
export interface ChatElementSemanticStates {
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

// info 聊天元素关系摘要项
export interface ChatElementRelationSummary {
  // info 元素标签
  tagName: string;
  // info 元素角色
  role: string;
  // info 元素名称
  name: string;
  // info 文本摘要
  textPreview: string;
}

// info 聊天元素关系上下文
export interface ChatElementRelations {
  // info 父级元素摘要
  parent?: ChatElementRelationSummary;
  // info 前一个兄弟元素摘要
  previousSibling?: ChatElementRelationSummary;
  // info 后一个兄弟元素摘要
  nextSibling?: ChatElementRelationSummary;
  // info 子元素摘要列表
  children: ChatElementRelationSummary[];
}

// info 聊天元素语义上下文
export interface ChatElementSemanticContext {
  // info 元素角色
  role: string;
  // info 可访问名称
  accessibleName: string;
  // info 语义属性
  attributes: ChatElementSemanticAttributes;
  // info 交互状态
  states: ChatElementSemanticStates;
  // info 关系上下文
  relations: ChatElementRelations;
  // info 简化 DOM 摘要
  domSummary: string;
}

// info 聊天元素页面标题项
export interface ChatElementPageHeading {
  // info 标题层级
  level: number;
  // info 标题文本
  text: string;
}

// info 聊天元素页面上下文
export interface ChatElementPageContext {
  // info 页面标题
  title: string;
  // info 页面地址
  url: string;
  // info 页面描述
  description?: string;
  // info 页面标题层级
  headings: ChatElementPageHeading[];
  // info 所在区域标题
  sectionHeading?: string;
  // info 附近文本
  nearbyText?: string;
}

// info 聊天元素意图分类
export type ChatElementIntentCategory =
  | 'navigation'
  | 'form-field'
  | 'action-button'
  | 'toggle-control'
  | 'selection-control'
  | 'media'
  | 'content'
  | 'feedback-message'
  | 'unknown';

// info 聊天元素意图
export interface ChatElementIntent {
  // info 意图分类
  category: ChatElementIntentCategory;
  // info 意图标签
  label: string;
  // info 置信度
  confidence: number;
  // info 分类原因
  reason: string;
}

// info 聊天元素建议动作类型
export type ChatElementActionKind =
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

// info 聊天元素建议动作
export interface ChatElementPossibleAction {
  // info 动作类型
  action: ChatElementActionKind;
  // info 动作标签
  label: string;
  // info 建议原因
  reason: string;
  // info 是否需要用户输入
  requiresInput?: boolean;
}

// info 聊天元素上下文
export interface ChatElementContext {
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
  semantic?: ChatElementSemanticContext;
  // info 页面上下文
  pageContext?: ChatElementPageContext;
  // info 元素意图
  elementIntent?: ChatElementIntent;
  // info 建议动作列表
  possibleActions?: ChatElementPossibleAction[];
  // info 元素位置尺寸
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
    // info 文档坐标（视口坐标 + 滚动偏移）
    docX?: number;
    docY?: number;
  };
}

// info 聊天发送选项
export interface ChatSendOptions {
  // info 选中元素上下文
  elementContext?: ChatElementContext;
  // info 整页上下文（F8 新增，与 elementContext 互斥）
  pageContext?: ChatPageContext;
  // info Skills 过滤列表（Edge 面板）
  skillFilter?: string[];
  // info 当前标签页 URL（Edge 面板上下文）
  tabUrl?: string;
}

// info 整页元信息
export interface ChatPageMeta {
  // info 页面标题
  title: string;
  // info 页面 URL
  url: string;
  // info meta description
  description?: string;
  // info html lang
  language?: string;
  // info OG 元数据
  ogMeta?: ChatPageOgMeta;
  // info 视口信息
  viewport?: ChatPageViewport;
  // info 暗色模式检测
  prefersDarkMode?: boolean;
}

// info OG 元数据
export interface ChatPageOgMeta {
  // info og:title
  ogTitle?: string;
  // info og:description
  ogDescription?: string;
  // info og:image
  ogImage?: string;
  // info og:type
  ogType?: string;
  // info twitter:card
  twitterCard?: string;
  // info canonical URL
  canonical?: string;
  // info meta keywords
  keywords?: string;
  // info meta author
  author?: string;
}

// info 视口信息
export interface ChatPageViewport {
  // info 水平滚动偏移
  scrollX: number;
  // info 垂直滚动偏移
  scrollY: number;
  // info 视口宽度
  innerWidth: number;
  // info 视口高度
  innerHeight: number;
  // info 文档总高度
  scrollHeight: number;
}

// info 整页标题项
export interface ChatPageHeading {
  // info 标题层级 1-6
  level: number;
  // info 标题文本
  text: string;
}

// info 整页表单项
export interface ChatPageForm {
  // info 表单 action
  action?: string;
  // info 表单 method
  method?: string;
  // info 字段 name 列表
  fieldNames: string[];
}

// info 整页主要区域
export interface ChatPageRegion {
  // info 标签名
  tag: string;
  // info 文本预览
  textPreview: string;
}

// info 交互状态捕获
export interface ChatPageInteractionState {
  // info 打开的 dialog/modal 选择器列表
  openDialogs: string[];
  // info 展开的 details 元素选择器列表
  openDetails: string[];
  // info 展开的 select 元素选择器列表
  openSelects: string[];
}

// info 表格单元格
export interface ChatPageTableCell {
  // info 单元格文本
  text: string;
  // info 是否为表头
  isHeader: boolean;
  // info 列跨度
  colSpan: number;
  // info 行跨度
  rowSpan: number;
}

// info 表格行
export interface ChatPageTableRow {
  // info 单元格列表
  cells: ChatPageTableCell[];
}

// info 表格结构化数据
export interface ChatPageTable {
  // info 表格标题（caption 或 aria-label）
  caption?: string;
  // info 表头行
  headerRows: ChatPageTableRow[];
  // info 表体行
  bodyRows: ChatPageTableRow[];
}

// info 同源 iframe 内容提取
export interface ChatPageIframeContent {
  // info iframe 的 src 属性
  src: string;
  // info iframe 内页面标题
  title: string;
  // info iframe 内正文摘要
  textPreview: string;
}

// info 整页结构大纲
export interface ChatPageOutline {
  // info 标题层级
  headings: ChatPageHeading[];
  // info 表单列表
  forms: ChatPageForm[];
  // info 主要区域摘要
  mainRegions: ChatPageRegion[];
  // info 交互状态捕获
  interactionState?: ChatPageInteractionState;
  // info 表格结构化数据
  tables?: ChatPageTable[];
}

// info 整页资源清单
export interface ChatPageResources {
  // info 图片列表
  images: Array<{ src: string; alt?: string }>;
  // info 链接列表
  links: Array<{ href: string; text: string }>;
  // info iframe 数量
  iframeCount: number;
  // info 样式表数量
  stylesheetCount: number;
  // info 同源 iframe 内容提取
  iframeContents?: ChatPageIframeContent[];
}

// info 整页上下文（与 EdgePageContext 对齐，仅含传输所需字段）
export interface ChatPageContext {
  // info 页面元信息
  meta: ChatPageMeta;
  // info 页面正文
  mainText: string;
  // info 页面结构大纲
  outline: ChatPageOutline;
  // info 资源清单
  resources: ChatPageResources;
  // info 完整 HTML
  fullHtml: string;
  // info 页面截图（base64）
  screenshot?: string;
}

// info 工具调用记录
export interface ToolCallRecord {
  // info 工具名称
  toolName: string;
  // info 调用参数
  args: Record<string, unknown>;
  // info 返回结果
  result?: unknown;
  // info 执行状态
  status: ToolCallStatus;
  // info 错误信息
  errorMessage?: string;
}

// info 工具调用状态
export type ToolCallStatus = 'pending' | 'running' | 'done' | 'error';

// info 工具调用状态（用于 ToolExecIndicator）
export interface ToolCallState {
  // info 工具名称
  toolName: string;
  // info 执行状态
  status: ToolCallStatus;
  // info 错误信息
  errorMessage?: string;
}

// info Skill 信息
export interface SkillInfo {
  // info Skill 唯一标识
  slug: string;
  // info Skill 显示名称
  name: string;
  // info Skill 描述
  description: string;
  // info 是否启用
  enabled: boolean;
}

// info 会话元数据
export interface SessionMeta {
  // info 会话 ID
  id: string;
  // info 会话名称
  name: string;
  // info 最后一条消息摘要
  lastMessage?: string;
  // info 最后活跃时间戳
  lastActiveAt: number;
  // info 消息数量
  messageCount: number;
}

// info 流式对话状态
export interface StreamChatState {
  // info 消息列表
  messages: ChatMessage[];
  // info 是否流式输出中
  isStreaming: boolean;
  // info 是否加载中
  isLoading: boolean;
  // info 错误信息
  error: string | null;
  // info 已选 Skills
  selectedSkills: string[];
  // info 工具调用映射
  toolCalls: Map<string, ToolCallState>;
}

// info Feature 标识（与 UnifiedAiChatPanel/index.tsx 对齐）
export type FeatureType = 'terminal' | 'edge' | 'desktop' | 'wallpaper' | 'app';

// info AI 面板通用 Props
export interface FeatureAiPanelProps {
  // info Feature 标识
  feature: FeatureType;
  // info 对话 API 端点
  chatEndpoint: string;
  // info Skills API 端点
  skillsEndpoint?: string;
  // info 会话 API 前缀
  sessionsApiPrefix?: string;
  // info Feature 特有上下文
  context?: Record<string, unknown>;
  // info 面板标题
  title?: string;
  // info 面板默认宽度
  defaultWidth?: number;
  // info 自定义 Skill 渲染
  renderSkillCard?: (skill: SkillInfo) => React.ReactNode;
  // info 自定义上下文渲染
  renderContext?: (context: Record<string, unknown>) => React.ReactNode;
}
