// info 发送消息渲染器 - 显示消息内容 + 发送状态

import React, { useMemo } from 'react';
import { SendOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  StatusIndicator,
} from './ToolRenderer.styles';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
// info 圆角设计 token
import { Radius } from '../../../../../../styles/Radius';

// info 消息内容容器
const MessageContent = styled.div`
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  margin-top: 8px;
  white-space: pre-wrap;
  word-break: break-all;
  font-size: ${FontSize.XSmall};
  color: var(--text-primary);
  line-height: 1.6;
`;

// info 发送状态标签
const SendStatusTag = styled.span<{ $status: string }>`
  display: inline-block;
  padding: 2px 8px;
  border-radius: ${Radius.Small};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  background: ${(props) => {
    switch (props.$status) {
      case 'sent':
      case 'success':
        return 'color-mix(in srgb, var(--success) 10%, transparent)';
      case 'sending':
        return 'var(--primary-light)';
      case 'failed':
        return 'color-mix(in srgb, var(--error) 10%, transparent)';
      default:
        return 'var(--background-secondary)';
    }
  }};
  color: ${(props) => {
    switch (props.$status) {
      case 'sent':
      case 'success':
        return 'var(--success)';
      case 'failed':
        return 'var(--error)';
      default:
        return 'var(--text-primary)';
    }
  }};
`;

// info 收件人信息行
const RecipientRow = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  margin-top: 4px;
`;

// info 发送消息渲染器组件
export const SendMessageToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 解析参数（稳定引用，避免 useMemo 依赖变化）
  const args = useMemo(() => toolCall.data.args || {}, [toolCall.data.args]);

  // info 消息内容
  const message = useMemo(() => {
    return (args.message as string) || (args.content as string) || (args.text as string) || '';
  }, [args]);

  // info 收件人/目标
  const recipient = useMemo(() => {
    return (args.recipient as string) || (args.to as string) || (args.channel as string) || '';
  }, [args]);

  // info 发送状态
  const sendStatus = useMemo(() => {
    if (isStreaming) return 'sending';
    if (toolResult?.data.isError) return 'failed';
    if (toolResult?.data.result) return 'sent';
    return 'pending';
  }, [isStreaming, toolResult]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info 状态中文标签
  const statusLabel = useMemo(() => {
    switch (sendStatus) {
      case 'sending':
        return '发送中…';
      case 'sent':
        return '已发送';
      case 'failed':
        return '发送失败';
      default:
        return '待发送';
    }
  }, [sendStatus]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <SendOutlined />
        <span>发送消息</span>
        <SendStatusTag $status={sendStatus}>{statusLabel}</SendStatusTag>
        <StatusIndicator $isError={isError} />
      </ToolTitleRow>

      {/* 收件人 */}
      {recipient && (
        <RecipientRow>
          发送至: {recipient}
        </RecipientRow>
      )}

      {/* 消息内容 */}
      {message && <MessageContent>{message}</MessageContent>}

      {/* 发送结果 */}
      {toolResult?.data.result && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{toolResult.data.result}</ErrorResult>
          ) : (
            <ResultPreview>{toolResult.data.result}</ResultPreview>
          )}
        </ResultContainer>
      )}
    </RendererContainer>
  );
};