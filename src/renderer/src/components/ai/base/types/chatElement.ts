// info 聊天元素上下文类型 — 供 Edge 等长期入口复用的中性类型
// info 与具体对话内核解耦，仅描述页面元素捕获与意图分析结果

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
