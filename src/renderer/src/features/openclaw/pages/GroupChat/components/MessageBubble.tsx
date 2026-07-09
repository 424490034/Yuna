/**
 * 消息气泡组件
 * 仿造Botgroup.chat的ChatBubble组件
 * 支持多种内容块：文本（含@提及高亮）、代码、思考过程、工具调用
 */
import React, { useCallback, useMemo, useState } from 'react';
import { GroupMessageSenderType, GroupContentBlockType, GroupMessageStatus, SENDER_TYPE_CONFIG, MESSAGE_STATUS_CONFIG } from '../types/message';
import type { GroupMessage, GroupContentBlock, StreamingState } from '../types/message';
import { MentionHighlightRenderer } from './MentionHighlight';
import { DecompositionCard } from './DecompositionCard';
import { parseDecompositionResponse } from '../utils/decompositionParser';
import type { DecompositionResult } from '../utils/decompositionParser';
import {
  BubbleWrapper,
  BubbleHeader,
  SenderAvatar,
  SenderName,
  MessageTime,
  BubbleContent,
  TextContent,
  CodeBlockWrapper,
  CodeBlockHeader,
  CodeBlockContent,
  ThinkingWrapper,
  ThinkingHeader,
  ThinkingContent,
  ToolUseWrapper,
  ToolName,
  ToolOutput,
  StreamingIndicator,
  ReplyQuote,
  StatusTag,
} from './MessageBubbleStyles';

/* 组件属性 */
interface MessageBubbleProps {
  /* 消息实体 */
  message: GroupMessage;
  /* 流式状态（可选） */
  streamingState?: StreamingState | null;
  /* 回复消息内容（可选） */
  replyToContent?: string | null;
  /* 点击回复引用回调 */
  onReplyClick?: (messageId: string) => void;
}

/* 格式化时间 */
function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

/* 获取发送者头像背景色 */
function getAvatarBgColor(senderType: string): string {
  const config = SENDER_TYPE_CONFIG[senderType];
  return config?.bgColor ?? 'rgba(116, 124, 146, 0.1)';
}

/* 获取发送者名称颜色 */
function getNameColor(senderType: string): string {
  const config = SENDER_TYPE_CONFIG[senderType];
  return config?.color ?? '#747C92';
}

/* 获取发送者头像emoji */
function getAvatarEmoji(senderType: string): string {
  switch (senderType) {
    case GroupMessageSenderType.User: return '👤';
    case GroupMessageSenderType.Agent: return '🤖';
    case GroupMessageSenderType.System: return '⚙️';
    case GroupMessageSenderType.ToolResult: return '🔧';
    default: return '💬';
  }
}

/* 消息气泡组件 */
export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  streamingState,
  replyToContent,
  onReplyClick,
}) => {
  /* 思考过程展开状态 */
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  /* 是否为用户消息 */
  const isUser = message.senderType === GroupMessageSenderType.User;
  /* 是否正在流式响应 */
  const isStreaming = message.status === GroupMessageStatus.Streaming;

  /* 切换思考过程展开 */
  const toggleThinking = useCallback(() => {
    setThinkingExpanded((prev) => !prev);
  }, []);

  /* 点击回复引用 */
  const handleReplyClick = useCallback(() => {
    if (message.replyToId && onReplyClick) {
      onReplyClick(message.replyToId);
    }
  }, [message.replyToId, onReplyClick]);

  /* 渲染内容块（文本块集成@提及高亮） */
  const renderContentBlock = useCallback((block: GroupContentBlock, idx: number) => {
    switch (block.type) {
      case GroupContentBlockType.Text:
        return (
          <TextContent key={idx}>
            <MentionHighlightRenderer text={block.text ?? ''} />
          </TextContent>
        );
      case GroupContentBlockType.Code:
        return (
          <CodeBlockWrapper key={idx}>
            <CodeBlockHeader>{block.language ?? 'code'}</CodeBlockHeader>
            <CodeBlockContent>{block.text}</CodeBlockContent>
          </CodeBlockWrapper>
        );
      case GroupContentBlockType.Thinking:
        return (
          <ThinkingWrapper key={idx} $expanded={thinkingExpanded}>
            <ThinkingHeader onClick={toggleThinking}>
              💭 思考过程 {thinkingExpanded ? '▼' : '▶'}
            </ThinkingHeader>
            <ThinkingContent $expanded={thinkingExpanded}>
              {block.thinking}
            </ThinkingContent>
          </ThinkingWrapper>
        );
      case GroupContentBlockType.ToolUse:
        return (
          <ToolUseWrapper key={idx}>
            <ToolName>🔧 {block.toolName}</ToolName>
            {block.toolOutput && <ToolOutput>{block.toolOutput}</ToolOutput>}
          </ToolUseWrapper>
        );
      case GroupContentBlockType.ToolResult:
        return (
          <ToolUseWrapper key={idx}>
            <ToolName>📋 {block.toolName ?? '工具结果'}</ToolName>
            {block.toolOutput && <ToolOutput>{block.toolOutput}</ToolOutput>}
          </ToolUseWrapper>
        );
      case GroupContentBlockType.TaskCard:
        if (block.taskData) {
          return (
            <ToolUseWrapper key={idx}>
              <ToolName>📋 任务：{block.taskData.title}</ToolName>
              <ToolOutput>状态：{block.taskData.status} | 进度：{block.taskData.progress}%</ToolOutput>
            </ToolUseWrapper>
          );
        }
        return null;
      case GroupContentBlockType.SubTaskProgress:
        if (block.subTaskData) {
          return (
            <ToolUseWrapper key={idx}>
              <ToolName>🔹 {block.subTaskData.title}</ToolName>
              <ToolOutput>{block.subTaskData.agentName} · {block.subTaskData.status}</ToolOutput>
            </ToolUseWrapper>
          );
        }
        return null;
      default:
        return block.text ? (
          <TextContent key={idx}>
            <MentionHighlightRenderer text={block.text} />
          </TextContent>
        ) : null;
    }
  }, [thinkingExpanded, toggleThinking]);

  /* 渲染流式内容 */
  const streamingContent = useMemo(() => {
    if (!isStreaming || !streamingState) return null;
    return (
      <>
        {/* 思考过程缓冲区 */}
        {streamingState.thinkingBuffer && (
          <ThinkingWrapper $expanded={thinkingExpanded}>
            <ThinkingHeader onClick={toggleThinking}>
              💭 思考中... {thinkingExpanded ? '▼' : '▶'}
            </ThinkingHeader>
            <ThinkingContent $expanded={thinkingExpanded}>
              {streamingState.thinkingBuffer}
            </ThinkingContent>
          </ThinkingWrapper>
        )}
        {/* 文本缓冲区（含@提及高亮） */}
        {streamingState.textBuffer && (
          <TextContent>
            <MentionHighlightRenderer text={streamingState.textBuffer} />
            <StreamingIndicator />
          </TextContent>
        )}
        {/* 活跃工具 */}
        {streamingState.activeTools.map((tool) => (
          <ToolUseWrapper key={tool.id}>
            <ToolName>
              {tool.status === 'running' ? '⏳' : '✅'} {tool.name}
            </ToolName>
            {tool.summary && <ToolOutput>{tool.summary}</ToolOutput>}
          </ToolUseWrapper>
        ))}
        {/* 无内容时显示加载指示器 */}
        {!streamingState.textBuffer && !streamingState.thinkingBuffer && streamingState.activeTools.length === 0 && (
          <TextContent>
            <StreamingIndicator />
          </TextContent>
        )}
      </>
    );
  }, [isStreaming, streamingState, thinkingExpanded, toggleThinking]);

  /* 检测消息中是否包含任务拆解结果 */
  const decompositionResult = useMemo((): { taskId: string; result: DecompositionResult } | null => {
    if (message.senderType !== GroupMessageSenderType.Agent) return null;
    if (!message.relatedTaskId) return null;
    const fullText = message.content
      .filter((b) => b.type === GroupContentBlockType.Text && b.text)
      .map((b) => b.text)
      .join('\n');
    if (!fullText.includes('subTasks') && !fullText.includes('子任务')) return null;
    const parsed = parseDecompositionResponse(fullText);
    if (parsed.subTasks.length > 0 && message.relatedTaskId) {
      return { taskId: message.relatedTaskId, result: parsed };
    }
    return null;
  }, [message.content, message.senderType, message.relatedTaskId]);

  /* 消息状态标签 */
  const statusConfig = MESSAGE_STATUS_CONFIG[message.status];

  return (
    <BubbleWrapper $isUser={isUser}>
      <BubbleHeader>
        <SenderAvatar $bgColor={getAvatarBgColor(message.senderType)}>
          {getAvatarEmoji(message.senderType)}
        </SenderAvatar>
        <SenderName $color={getNameColor(message.senderType)}>
          {message.senderName}
        </SenderName>
        <MessageTime>{formatTime(message.createdAt)}</MessageTime>
        {message.status !== GroupMessageStatus.Completed && message.status !== GroupMessageStatus.Sent && (
          <StatusTag $color={statusConfig?.color ?? '#BBBDC1'}>
            {statusConfig?.label ?? ''}
          </StatusTag>
        )}
      </BubbleHeader>
      <BubbleContent $isUser={isUser}>
        {/* 回复引用 */}
        {message.replyToId && replyToContent && (
          <ReplyQuote onClick={handleReplyClick}>
            ↩ {replyToContent.slice(0, 50)}{replyToContent.length > 50 ? '...' : ''}
          </ReplyQuote>
        )}
        {/* 已完成消息的内容块 */}
        {!isStreaming && message.content.map((block, idx) => renderContentBlock(block, idx))}
        {/* 任务拆解结果卡片 */}
        {decompositionResult && (
          <DecompositionCard
            taskId={decompositionResult.taskId}
            decomposition={decompositionResult.result}
          />
        )}
        {/* 流式内容 */}
        {streamingContent}
      </BubbleContent>
    </BubbleWrapper>
  );
};
