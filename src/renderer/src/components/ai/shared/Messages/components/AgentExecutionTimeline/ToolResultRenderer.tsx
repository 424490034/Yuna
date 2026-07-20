// info ToolResultRenderer — 工具结果渲染器
// info 在时间线中展示子智能体的工具执行结果，包含工具名称、结果摘要、成功/错误状态
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { CheckCircleFilled, CloseCircleFilled } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// info ToolResultRenderer Props
export interface ToolResultRendererProps {
  // info 工具名称
  toolName: string;
  // info 工具执行结果
  result: string;
  // info 是否为错误结果
  isError?: boolean;
}

// info 结果行容器
const ResultRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 0;
`;

// info 结果头部（状态图标 + 工具名称 + 状态标签）
const ResultHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 工具名称
const ToolNameLabel = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 状态标签
const StatusLabel = styled.span<{ $isError: boolean }>`
  font-size: ${FontSize.XSmall};
  color: ${(props) => (props.$isError ? 'var(--error)' : 'var(--success)')};
  font-weight: ${FontWeight.Medium};
`;

// info 结果摘要容器
const ResultSummary = styled.div`
  margin-left: 20px;
  padding: 6px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  max-height: 120px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.5;
`;

// info 最大截断长度常量
const MAX_RESULT_LENGTH = 200;

// info ToolResultRenderer 组件
// info 渲染工具执行结果：工具名称 + 成功/错误状态 + 截断后的结果摘要
const ToolResultRendererComponent: React.FC<ToolResultRendererProps> = ({ toolName, result, isError }) => {
  // info 截断过长的结果，防止内容撑爆布局
  const displayResult = useMemo(() => {
    if (!result) return '（空结果）';
    if (result.length > MAX_RESULT_LENGTH) {
      return result.slice(0, MAX_RESULT_LENGTH) + '\n...（内容已截断）';
    }
    return result;
  }, [result]);

  return (
    <ResultRow>
      {/* 结果头部 */}
      <ResultHeader>
        {isError ? (
          <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 14 }} />
        ) : (
          <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 14 }} />
        )}
        <ToolNameLabel>{toolName}</ToolNameLabel>
        <StatusLabel $isError={!!isError}>
          {isError ? '失败' : '成功'}
        </StatusLabel>
      </ResultHeader>

      {/* 结果摘要 */}
      {displayResult && <ResultSummary>{displayResult}</ResultSummary>}
    </ResultRow>
  );
};

ToolResultRendererComponent.displayName = 'ToolResultRenderer';

export const ToolResultRenderer = React.memo(ToolResultRendererComponent);

export default ToolResultRenderer;