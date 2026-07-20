// info EditToolRenderer — 文件编辑工具渲染器
// info 在时间线中展示 Edit 工具调用，包含文件路径、编辑操作（替换/追加/插入）和编辑前后预览
import React, { useMemo, useState, useCallback } from 'react';
import styled from 'styled-components';
import { EditOutlined, LoadingOutlined, CheckCircleFilled, CloseCircleFilled, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** EditToolRenderer Props */
export interface EditToolRendererProps {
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
  flex-wrap: wrap;
`;

// info 编辑徽标
const EditBadge = styled.span`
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

// info 操作类型标签
const ActionTag = styled.span<{ $action: string }>`
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.Medium};
  padding: 1px 6px;
  border-radius: ${Radius.Small};
  background: ${({ $action }) =>
    $action === 'replace' ? 'color-mix(in srgb, var(--warning) 12.5%, transparent)' :
    $action === 'append' ? 'color-mix(in srgb, var(--success) 12.5%, transparent)' :
    $action === 'insert' ? 'color-mix(in srgb, var(--primary) 12.5%, transparent)' :
    'transparent'};
  color: ${({ $action }) =>
    $action === 'replace' ? 'var(--warning)' :
    $action === 'append' ? 'var(--success)' :
    $action === 'insert' ? 'var(--primary)' :
    'var(--text-secondary)'};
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

// info 内容区域
const ContentArea = styled.div`
  margin-left: 4px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 代码块容器
const CodeBlock = styled.pre`
  margin: 0;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XXSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow-y: auto;
  line-height: 1.5;
`;

// info 旧文本标签（删除内容）
const OldTextLabel = styled.div`
  font-size: ${FontSize.XXSmall};
  color: var(--error);
  font-weight: ${FontWeight.Medium};
  margin-bottom: 2px;
`;

// info 新文本标签（插入内容）
const NewTextLabel = styled.div`
  font-size: ${FontSize.XXSmall};
  color: var(--success);
  font-weight: ${FontWeight.Medium};
  margin-bottom: 2px;
`;

// info 结果摘要
const ResultSummary = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--success);
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 错误结果
const ErrorResult = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--error);
  display: flex;
  align-items: center;
  gap: 4px;
`;

// ─── 组件 ─────────────────────────────────────────────────

/** EditToolRenderer — 文件编辑工具渲染器 */
const EditToolRendererComponent: React.FC<EditToolRendererProps> = ({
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

  // info 提取操作类型
  const action = useMemo(() => {
    return (args.action as string) || 'replace';
  }, [args]);

  // info 提取旧文本（替换操作）
  const oldStr = useMemo(() => {
    return (args.oldStr as string) || (args.oldText as string) || '';
  }, [args]);

  // info 提取新文本
  const newStr = useMemo(() => {
    return (args.newStr as string) || (args.newText as string) || (args.content as string) || '';
  }, [args]);

  // info 是否有详情可展示
  const hasDetail = !!(oldStr || newStr);

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <EditBadge>
          <EditOutlined style={{ fontSize: 10 }} />
          {filePath || '编辑文件'}
        </EditBadge>
        <ActionTag $action={action}>
          {action === 'replace' ? '替换' : action === 'append' ? '追加' : action === 'insert' ? '插入' : action}
        </ActionTag>
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && result && !isError && (
          <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 12 }} />
        )}
        {!isStreaming && isError && (
          <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 12 }} />
        )}
        {hasDetail && (
          <ToggleButton onClick={handleToggle}>
            {expanded ? <DownOutlined /> : <RightOutlined />}
            diff
          </ToggleButton>
        )}
      </HeaderRow>

      {/* 内容详情 */}
      {expanded && hasDetail && (
        <ContentArea>
          {/* 旧文本（替换时显示） */}
          {oldStr && (
            <div>
              <OldTextLabel>旧内容</OldTextLabel>
              <CodeBlock>{oldStr}</CodeBlock>
            </div>
          )}

          {/* 新文本 */}
          {newStr && (
            <div>
              <NewTextLabel>新内容</NewTextLabel>
              <CodeBlock>{newStr}</CodeBlock>
            </div>
          )}
        </ContentArea>
      )}

      {/* 结果摘要 */}
      {!isStreaming && result && !isError && (
        <ResultSummary>
          <CheckCircleFilled style={{ fontSize: 11 }} />
          编辑成功
        </ResultSummary>
      )}

      {/* 错误结果 */}
      {isError && result && (
        <ErrorResult>
          <CloseCircleFilled style={{ fontSize: 11 }} />
          编辑失败: {result}
        </ErrorResult>
      )}
    </Container>
  );
};

EditToolRendererComponent.displayName = 'EditToolRenderer';

export const EditToolRenderer = React.memo(EditToolRendererComponent);

export default EditToolRenderer;