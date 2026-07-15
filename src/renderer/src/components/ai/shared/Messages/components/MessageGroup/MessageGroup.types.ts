// info MessageGroup 类型定义 — 多模型并排对比布局组件

import type { YuanUIMessage } from '../../../types/message';
import type { MultiModelMessageStyle } from './messageGroupLayout';

/** MessageGroup 组件 Props */
export interface MessageGroupProps {
  /** 同组消息列表（共享同一 siblingsGroupId） */
  messages: YuanUIMessage[];
  /** 布局样式 */
  layout: MultiModelMessageStyle;
  /** 当前选中消息 ID */
  activeMessageId: string | null;
  /** 切换选中消息 */
  onSelectMessage: (messageId: string) => void;
  /** grid 列数（仅 grid 布局生效，默认 2） */
  gridColumns?: number;
  /** 是否流式 */
  isStreaming: boolean;
  /** 是否多选模式 */
  isMultiSelectMode?: boolean;
  /** 每条消息的渲染函数 */
  renderMessage: (message: YuanUIMessage, isActive: boolean) => React.ReactNode;
}

/** MessageGroupModelList 组件 Props */
export interface MessageGroupModelListProps {
  /** 同组消息列表 */
  messages: YuanUIMessage[];
  /** 当前选中消息 ID */
  activeMessageId: string | null;
  /** 切换选中消息 */
  onSelectMessage: (messageId: string) => void;
  /** 网格列数 */
  gridColumns?: number;
  /** 布局样式 */
  layout: MultiModelMessageStyle;
  /** 布局切换回调 */
  onLayoutChange?: (layout: MultiModelMessageStyle) => void;
  /** 网格列数变更回调 */
  onGridColumnsChange?: (columns: number) => void;
}

/** MessageGroupSettings 组件 Props */
export interface MessageGroupSettingsProps {
  /** 当前网格列数 */
  gridColumns: number;
  /** 网格列数变更回调 */
  onGridColumnsChange: (columns: number) => void;
  /** 当前布局样式 */
  layout: MultiModelMessageStyle;
  /** 布局切换回调 */
  onLayoutChange: (layout: MultiModelMessageStyle) => void;
}