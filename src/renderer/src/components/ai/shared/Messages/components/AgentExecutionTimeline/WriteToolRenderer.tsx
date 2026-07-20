// info WriteToolRenderer — 文件写入工具渲染器
// info 在时间线中展示 Write 工具调用，包含文件路径、写入内容和写入结果
import React, { useMemo, useState, useCallback } from 'react';
import styled from 'styled-components';
import { EditOutlined, LoadingOutlined, CheckCircleFilled, CloseCircleFilled, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** WriteToolRenderer Props */
export interface WriteToolRendererProps {
  /** 工具参数 */
  args: Record<string, unknown>;
  /** 工具执行结果 */
  result?: string;
  /** 是否正在流式输出 */
  isStreaming?: boolean;
  /** 是否为错误结果 */
  isError?: boolean;
}

// ─── 样式组件 ─────────────────────────────────────────────

// info 渲染器容器
const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 0;
`;

// info 头部行
const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 写入徽标
const WriteBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary-light);
  color: var(--primary);
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 展开/折叠按钮
const ToggleButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;

  &:hover {
    color: var(--primary);
  }
`;

// info 内容预览区域
const ContentPreview = styled.div`
  margin-left: 4px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XXSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 300px;
  overflow-y: auto;
  line-height: 1.5;
`;

// info 结果摘要
const ResultSummary = styled.div`
  margin-left: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--success);
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 错误结果
const ErrorResult = styled.div`
  margin-left: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--error);
  display: flex;
  align-items: center;
  gap: 4px;
`;

// ─── 组件 ─────────────────────────────────────────────────

/** WriteToolRenderer — 文件写入工具渲染器 */
const WriteToolRendererComponent: React.FC<WriteToolRendererProps> = ({
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 内容展开状态
  const [expanded, setExpanded] = useState(false);
  const handleToggle = useCallback(() => setExpanded((prev) => !prev), []);

  // info 提取文件路径
  const filePath = useMemo(() => {
    return (args.filePath as string) || (args.path as string) || (args.file as string) || '';
  }, [args]);

  // info 提取写入内容
  const content = useMemo(() => {
    return (args.content as string) || (args.text as string) || '';
  }, [args]);

  // info 是否有内容可展示
  const hasContent = content.length > 0;

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <WriteBadge>
          <EditOutlined style={{ fontSize: 10 }} />
          {filePath || '写入文件'}
        </WriteBadge>
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && result && !isError && (
          <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 12 }} />
        )}
        {!isStreaming && isError && (
          <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 12 }} />
        )}
        {hasContent && (
          <ToggleButton onClick={handleToggle}>
            {expanded ? <DownOutlined /> : <RightOutlined />}
            内容
          </ToggleButton>
        )}
      </HeaderRow>

      {/* 内容预览 */}
      {expanded && hasContent && (
        <ContentPreview>
          {content.length > 500 ? content.slice(0, 500) + '\n...（内容过长已截断）' : content}
        </ContentPreview>
      )}

      {/* 结果摘要 */}
      {!isStreaming && result && !isError && (
        <ResultSummary>写入成功</ResultSummary>
      )}

      {/* 错误结果 */}
      {isError && result && (
        <ErrorResult>
          <CloseCircleFilled style={{ fontSize: 11 }} />
          写入失败: {result}
        </ErrorResult>
      )}
    </Container>
  );
};

WriteToolRendererComponent.displayName = 'WriteToolRenderer';

export const WriteToolRenderer = React.memo(WriteToolRendererComponent);

export default WriteToolRenderer;