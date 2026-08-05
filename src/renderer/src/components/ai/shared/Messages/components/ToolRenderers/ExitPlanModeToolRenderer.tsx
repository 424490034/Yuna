// info 退出计划模式渲染器 - 显示计划摘要 + 结论 + 结果状态

import React, { useMemo } from 'react';
import { CloseCircleOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ResultContainer,
  ResultPreview,
  ErrorResult,
} from './ToolRenderer.styles';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
// info 圆角设计 token
import { Radius } from '../../../../../../styles/Radius';

// info 计划摘要容器
const SummaryContainer = styled.div`
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  margin-bottom: 8px;
`;

// info 计划摘要条目
const SummaryItem = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: var(--text-primary);
  line-height: 1.6;
`;

// info 标签
const SummaryLabel = styled.span`
  font-weight: ${FontWeight.SemiBold};
  color: var(--primary);
  white-space: nowrap;
`;

// info 结论容器
const ConclusionContainer = styled.div<{ $result: string }>`
  padding: 8px 12px;
  border-radius: 8px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  background: ${(props) => {
    switch (props.$result) {
      case 'success':
      case 'approved':
        return 'color-mix(in srgb, var(--success) 10%, transparent)';
      case 'cancelled':
      case 'rejected':
        return 'color-mix(in srgb, var(--error) 10%, transparent)';
      default:
        return 'var(--background-secondary)';
    }
  }};
  color: ${(props) => {
    switch (props.$result) {
      case 'success':
      case 'approved':
        return 'var(--success)';
      case 'cancelled':
      case 'rejected':
        return 'var(--error)';
      default:
        return 'var(--text-primary)';
    }
  }};
  border: 0.5px solid
    ${(props) => {
      switch (props.$result) {
        case 'success':
        case 'approved':
          return 'color-mix(in srgb, var(--success) 30%, transparent)';
        case 'cancelled':
        case 'rejected':
          return 'color-mix(in srgb, var(--error) 30%, transparent)';
        default:
          return 'var(--border-color)';
      }
    }};
`;

// info 退出计划模式渲染器组件
export const ExitPlanModeToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 解析参数（稳定引用，避免 useMemo 依赖变化）
  const args = useMemo(() => toolCall.data.args || {}, [toolCall.data.args]);

  // info 计划摘要键值对
  const summaryEntries = useMemo(() => {
    // info 排除特定字段
    const excludeKeys = ['result', 'conclusion', 'plan_summary', 'planSummary'];
    return Object.entries(args).filter(
      ([key]) => !excludeKeys.includes(key),
    );
  }, [args]);

  // info 结果状态
  const result = useMemo(() => {
    return (args.result as string) || '';
  }, [args]);

  // info 结论
  const conclusion = useMemo(() => {
    return (
      (args.conclusion as string) ||
      (args.plan_summary as string) ||
      (args.planSummary as string) ||
      ''
    );
  }, [args]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <CloseCircleOutlined />
        <span>退出计划模式</span>
        {result && <span>（{result}）</span>}
        <StatusIndicatorStyled $isError={isError} />
        {isStreaming && <span>处理中…</span>}
      </ToolTitleRow>

      {/* 结论 */}
      {conclusion && (
        <ConclusionContainer $result={result || 'info'}>
          {conclusion}
        </ConclusionContainer>
      )}

      {/* 计划摘要 */}
      {summaryEntries.length > 0 && (
        <SummaryContainer>
          {summaryEntries.map(([key, value]) => (
            <SummaryItem key={key}>
              <SummaryLabel>{key}:</SummaryLabel>
              <span>
                {typeof value === 'string'
                  ? value
                  : JSON.stringify(value, null, 2)}
              </span>
            </SummaryItem>
          ))}
        </SummaryContainer>
      )}

      {/* 工具结果 */}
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

// info 临时状态指示器（避免循环引用）
const StatusIndicatorStyled = styled.span<{ $isError: boolean }>`
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(props) => (props.$isError ? 'var(--error)' : 'var(--success)')};
  flex-shrink: 0;
`;