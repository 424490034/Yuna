// info MessageAnchorLine — 右侧悬浮消息锚点线
// 显示消息位置标记，点击跳转到对应消息

import React from 'react';
import * as S from './MessageAnchorLine.styles';

export interface MessageAnchorLineProps {
  messageIds: string[];
  activeMessageId: string | null;
  onNavigate: (messageId: string) => void;
}

/**
 * MessageAnchorLine — 右侧悬浮消息锚点线。
 * 显示消息位置标记，点击跳转到对应消息。
 * 当消息数量少于 3 条时不渲染。
 */
export const MessageAnchorLine: React.FC<MessageAnchorLineProps> = ({
  messageIds,
  activeMessageId,
  onNavigate,
}) => {
  // 消息数量少于 3 条时不显示锚点线
  if (messageIds.length < 3) return null;

  return (
    <S.AnchorLineContainer>
      {messageIds.map((id) => (
        <S.AnchorDot
          key={id}
          $active={id === activeMessageId}
          onClick={() => onNavigate(id)}
          title={`跳转到消息`}
        />
      ))}
    </S.AnchorLineContainer>
  );
};