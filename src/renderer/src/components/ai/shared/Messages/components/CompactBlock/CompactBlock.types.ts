// info CompactBlock 类型定义 — 超长消息自动折叠 + 展开查看全部

export interface CompactBlockProps {
  /** 文本内容 */
  text: string;
  /** 触发折叠的最大长度（默认 2000） */
  maxLength?: number;
  /** 折叠时保留的字符数（默认 500） */
  truncateLength?: number;
  /** 是否展开 */
  defaultExpanded?: boolean;
  /** 展开/收起回调 */
  onExpandChange?: (expanded: boolean) => void;
  /** 子组件（渲染内容，可以是 SafeMarkdown 等） */
  children: React.ReactNode;
}