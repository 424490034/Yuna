// info TraceTab - 右侧面板 Trace 标签内容
// info 将现有 TracePane 包装为内容卡片样式
import React from 'react';
import { TracePane, type TracePanePayload } from '../../../../../features/ai/pages/TraceSettings/components/TracePane';

// info TraceTab Props
export interface TraceTabProps {
  // info Trace 面板 payload
  payload: TracePanePayload | null;
}

/**
 * TraceTab - 右侧 Trace 标签页。
 *
 * 直接复用现有 TracePane，保持功能一致。
 */
export const TraceTab: React.FC<TraceTabProps> = ({ payload }) => {
  return <TracePane payload={payload} />;
};
