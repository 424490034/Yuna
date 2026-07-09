// info TracePane — TracePage 的薄包装，作为右侧面板容器
// info 对齐 cherry-studio TracePane.tsx
import React from 'react';
import styled from 'styled-components';
import { TracePage } from './TracePage';

export interface TracePanePayload {
  // info 会话 ID
  topicId: string;
  // info 链路 ID
  traceId: string;
}

const Wrapper = styled.div`
  display: flex;
  height: 100%;
  min-height: 0;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
`;

interface TracePaneProps {
  // info payload 为 null 时返回 null（dev mode 关闭时不渲染）
  payload: TracePanePayload | null;
}

// info TracePane — payload 为 null 时不渲染
export const TracePane: React.FC<TracePaneProps> = ({ payload }) => {
  if (!payload) {
    return null;
  }

  return (
    <Wrapper>
      <TracePage
        topicId={payload.topicId}
        traceId={payload.traceId}
        reload={`${payload.topicId}:${payload.traceId}`}
      />
    </Wrapper>
  );
};

export default TracePane;
