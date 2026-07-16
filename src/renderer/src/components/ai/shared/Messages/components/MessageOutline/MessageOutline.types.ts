// info MessageOutline 类型定义 — 消息大纲/目录

export interface OutlineItem {
  /** 标题文本 */
  title: string;
  /** 标题级别（1/2/3） */
  level: number;
  /** 锚点 ID */
  anchorId: string;
  /** 子标题列表 */
  children?: OutlineItem[];
}

export interface MessageOutlineProps {
  /** markdown 文本 */
  text: string;
  /** 点击标题回调 */
  onNavigate?: (anchorId: string) => void;
  /** 大纲位置：'left' | 'right' | 'top' */
  position?: 'left' | 'right' | 'top';
  /** 最大显示标题数（0 表示不限制） */
  maxItems?: number;
  /** 是否自动展开 */
  defaultExpanded?: boolean;
  /** 是否可见（浮动卡片模式，默认收起） */
  visible?: boolean;
}
