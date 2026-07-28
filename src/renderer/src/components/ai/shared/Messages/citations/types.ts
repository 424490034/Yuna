// info 引用系统类型定义

// info 引用来源类型
export type CitationSourceType = 'conversation' | 'knowledge';

// info 规范化后的引用数据
export interface NormalizedCitation {
  /** 引用序号（从 1 开始） */
  index: number;
  /** 引用标题 */
  title: string;
  /** 引用 URL */
  url?: string;
  /** 引用内容摘要 */
  content?: string;
  /** 来源类型（对话/知识库） */
  sourceType: CitationSourceType;
  /** 来源消息 ID（对话引用时） */
  messageId?: string;
  /** 来源消息角色（对话引用时） */
  messageRole?: 'user' | 'assistant';
}

// info 引用组（按消息分组）
export interface CitationGroup {
  /** 消息 ID */
  messageId: string;
  /** 消息角色 */
  messageRole: 'user' | 'assistant';
  /** 该消息中的引用列表 */
  citations: NormalizedCitation[];
}

// info 引用面板 Props
export interface CitationsPanelProps {
  /** 引用组列表 */
  groups: CitationGroup[];
  /** 引用总数 */
  totalCount: number;
  /** 面板是否可见 */
  visible: boolean;
  /** 关闭面板回调 */
  onClose: () => void;
}

// info 引用工具提示 Props
export interface CitationTooltipProps {
  /** 引用索引 */
  index: number;
  /** 引用数据 */
  citation: NormalizedCitation;
  /** 子元素（触发 tooltip 的元素） */
  children: React.ReactNode;
}