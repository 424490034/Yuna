// info XPlaceholderBlock 类型定义 - 占位块组件的类型约束

/** 占位状态枚举 */
export type PlaceholderStatus = 'thinking' | 'connecting' | 'waiting' | 'searching';

/** 状态图标类型 */
export type PlaceholderIconType = 'loading' | 'search' | 'wait' | 'connect';

/** 状态显示信息 */
export interface PlaceholderStatusInfo {
  /** 状态中文名称 */
  label: string;
  /** 状态描述文本 */
  description: string;
  /** 动画图标类型 */
  icon: PlaceholderIconType;
}

/** XPlaceholderBlock Props */
export interface XPlaceholderBlockProps {
  /** 当前占位状态 */
  status: PlaceholderStatus;
  /** 是否显示计时器，默认 true */
  showTimer?: boolean;
  /** 自定义状态信息（覆盖默认） */
  statusInfo?: Partial<Record<PlaceholderStatus, Partial<PlaceholderStatusInfo>>>;
}
