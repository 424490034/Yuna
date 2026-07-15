// info MessagePartsRenderer 类型定义
import type { YuanMessagePart } from '../../../types/parts';

/** 分组类型 */
export type PartGroupType = 'image' | 'tool' | 'video' | 'text' | 'file' | 'single';

/** 部分分组 */
export interface PartGroup {
  type: PartGroupType;
  parts: YuanMessagePart[];
}

/** MessagePartsRenderer Props */
export interface MessagePartsRendererProps {
  parts: YuanMessagePart[];
  isStreaming: boolean;
  messageId: string;
}