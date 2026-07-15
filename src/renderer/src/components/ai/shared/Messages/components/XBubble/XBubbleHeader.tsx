// info XBubble 头部组件 — 显示模型名 + 时间戳 + Token 用量
import React, { useMemo } from 'react';
// 消息类型
import type { YuanUIMessage } from '../../../types/message';
// 样式组件
import { HeaderContainer, ModelName, Timestamp, TokenInfo, HeaderDot } from './XBubble.styles';

// info XBubbleHeader Props 定义
interface XBubbleHeaderProps {
  // info 消息数据
  message: YuanUIMessage;
}

// info 格式化时间戳为 HH:mm 字符串
function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// info XBubbleHeader 组件 — 渲染模型名、时间戳和 Token 用量
export const XBubbleHeader: React.FC<XBubbleHeaderProps> = ({ message }) => {
  // info 提取模型名 — 优先从 modelSnapshot 获取，其次从 metadata.modelId
  const modelName = useMemo(() => {
    return message.metadata?.modelSnapshot?.modelId || message.metadata?.modelId || '';
  }, [message.metadata]);

  // info 格式化时间戳
  const timeStr = useMemo(() => formatTimestamp(message.createdAt), [message.createdAt]);

  // info 提取 Token 用量信息 — 仅在有 totalTokens 时显示
  const tokenInfo = useMemo(() => {
    const total = message.metadata?.totalTokens;
    if (!total || total <= 0) return null;
    const input = message.metadata?.promptTokens ?? 0;
    const output = message.metadata?.completionTokens ?? 0;
    return `↑${input} ↓${output} Σ${total}`;
  }, [message.metadata]);

  // info 如果没有模型名和时间戳，不渲染 header
  if (!modelName && !timeStr) return null;

  return (
    <HeaderContainer>
      {/* 模型名称 */}
      {modelName && <ModelName>{modelName}</ModelName>}
      {/* 分隔点 */}
      {modelName && timeStr && <HeaderDot>·</HeaderDot>}
      {/* 时间戳 */}
      {timeStr && <Timestamp>{timeStr}</Timestamp>}
      {/* 分隔点 */}
      {tokenInfo && <HeaderDot>·</HeaderDot>}
      {/* Token 用量 */}
      {tokenInfo && <TokenInfo>{tokenInfo}</TokenInfo>}
    </HeaderContainer>
  );
};
