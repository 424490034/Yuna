// info TextRenderer — 文本内容渲染器
// info 用于在时间线中展示子智能体的文本输出（text-delta 内容）
import React from 'react';
import styled from 'styled-components';
// info 字号设计 token
import { FontSize } from '../../../../../../styles/FontSize';

// info TextRenderer Props
export interface TextRendererProps {
  // info 文本内容
  text: string;
  // info 是否正在流式输出
  isStreaming?: boolean;
}

// info 文本内容容器
const TextContainer = styled.div`
  padding: 8px 0;
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  line-height: 1.6;
`;

// info 流式输出光标指示器
const StreamingCursor = styled.span`
  display: inline-block;
  width: 2px;
  height: 14px;
  background: var(--primary);
  margin-left: 2px;
  vertical-align: text-bottom;
  animation: blink 1s step-end infinite;

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
`;

// info 空状态提示
const EmptyHint = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  padding: 8px 0;
  font-style: italic;
`;

// info TextRenderer 组件
// info 渲染文本内容，流式输出时在末尾显示闪烁光标
const TextRendererComponent: React.FC<TextRendererProps> = ({ text, isStreaming }) => {
  if (!text) {
    return <EmptyHint>（空）</EmptyHint>;
  }

  return (
    <TextContainer>
      {text}
      {isStreaming && <StreamingCursor />}
    </TextContainer>
  );
};

TextRendererComponent.displayName = 'TextRenderer';

export const TextRenderer = React.memo(TextRendererComponent);

export default TextRenderer;