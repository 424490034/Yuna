// info XBubble 头部组件 — 显示模型名 + Token 用量（时间戳已移至 Footer）
import React, { useMemo } from 'react';
// 消息类型
import type { YuanUIMessage } from '../../../types/message';
// 样式组件
import { HeaderContainer, ModelName, TokenInfo, HeaderDot } from './XBubble.styles';

// info XBubbleHeader Props 定义
interface XBubbleHeaderProps {
  // info 消息数据
  message: YuanUIMessage;
}

// info XBubbleHeader 组件 — 渲染模型名和 Token 用量
export const XBubbleHeader: React.FC<XBubbleHeaderProps> = ({ message }) => {
  // info 提取模型名 — 优先从 modelSnapshot 获取，其次从 metadata.modelId
  const modelName = useMemo(() => {
    return message.metadata?.modelSnapshot?.modelId || message.metadata?.modelId || '';
  }, [message.metadata]);

  // info 提取 Token 用量信息 — 仅在有 totalTokens 时显示
  const tokenInfo = useMemo(() => {
    const total = message.metadata?.totalTokens;
    if (!total || total <= 0) return null;
    const input = message.metadata?.promptTokens ?? 0;
    const output = message.metadata?.completionTokens ?? 0;
    return `↑${input} ↓${output} Σ${total}`;
  }, [message.metadata]);

  // info 如果没有模型名，不渲染 header
  if (!modelName) return null;

  return (
    <HeaderContainer>
      {/* 模型名称 */}
      {modelName && <ModelName>{modelName}</ModelName>}
      {/* Token 用量 */}
      {tokenInfo && (
        <>
          <HeaderDot>·</HeaderDot>
          <TokenInfo>{tokenInfo}</TokenInfo>
        </>
      )}
    </HeaderContainer>
  );
};
