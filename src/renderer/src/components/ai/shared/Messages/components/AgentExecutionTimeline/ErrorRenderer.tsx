// info ErrorRenderer — 错误事件渲染器
// info 在时间线中展示子智能体的错误事件，包含错误消息和可选的详细描述
import React, { useState } from 'react';
import styled from 'styled-components';
import { CloseCircleFilled, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// info ErrorRenderer Props
export interface ErrorRendererProps {
  // info 错误消息
  message: string;
  // info 错误详情（可选，可展开）
  detail?: string;
}

// info 错误事件容器
const ErrorContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
`;

// info 错误头部行（图标 + 错误消息）
const ErrorHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 错误消息文本
const ErrorMessage = styled.span`
  font-size: ${FontSize.Small};
  color: var(--error);
  font-weight: ${FontWeight.Medium};
  line-height: 1.5;
`;

// info 详情展开按钮
const DetailToggle = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;
  margin-left: 4px;

  &:hover {
    color: var(--primary);
  }
`;

// info 详情内容容器
const DetailContent = styled.div`
  margin-left: 20px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.5;
  max-height: 200px;
  overflow-y: auto;
`;

// info ErrorRenderer 组件
// info 渲染错误事件：消息文本 + 可展开的错误详情
const ErrorRendererComponent: React.FC<ErrorRendererProps> = ({ message, detail }) => {
  // info 详情展开/折叠状态
  const [detailExpanded, setDetailExpanded] = useState(false);

  // info 是否有详情内容
  const hasDetail = !!detail;

  return (
    <ErrorContainer>
      {/* 错误头部 */}
      <ErrorHeader>
        <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 14 }} />
        <ErrorMessage>{message}</ErrorMessage>
        {hasDetail && (
          <DetailToggle onClick={() => setDetailExpanded((prev) => !prev)}>
            {detailExpanded ? <DownOutlined /> : <RightOutlined />}
            详情
          </DetailToggle>
        )}
      </ErrorHeader>

      {/* 可展开的详情区域 */}
      {hasDetail && detailExpanded && (
        <DetailContent>{detail}</DetailContent>
      )}
    </ErrorContainer>
  );
};

ErrorRendererComponent.displayName = 'ErrorRenderer';

export const ErrorRenderer = React.memo(ErrorRendererComponent);

export default ErrorRenderer;