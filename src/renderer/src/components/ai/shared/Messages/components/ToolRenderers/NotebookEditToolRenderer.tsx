// info 笔记本编辑渲染器 - 显示 cell 类型（code/markdown）+ cell 内容 + 执行结果

import React, { useMemo } from 'react';
import { BookOutlined, CodeOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  CodeBlockContainer,
  ResultPreview,
  ErrorResult,
  ResultContainer,
} from './ToolRenderer.styles';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 笔记本 cell 类型
interface NotebookCell {
  // info cell 类型：code 或 markdown
  type: 'code' | 'markdown';
  // info cell 内容
  content: string;
  // info cell 执行结果（可选）
  output?: string;
  // info cell 是否执行出错
  isError?: boolean;
}

// info 笔记本编辑参数
interface NotebookEditArgs {
  // info 笔记本路径
  path?: string;
  // info 编辑操作类型
  operation?: string;
  // info cell 列表
  cells?: NotebookCell[];
}

// info Cell 类型标签
const CellTypeTag = styled.span<{ $cellType: 'code' | 'markdown' }>`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  background: ${(props) =>
    props.$cellType === 'code'
      ? 'var(--primary)'
      : 'var(--background-secondary)'};
  color: ${(props) =>
    props.$cellType === 'code'
      ? 'var(--text-on-primary)'
      : 'var(--text-primary)'};
  margin-bottom: 4px;
`;

// info Cell 容器
const CellContainer = styled.div`
  margin-bottom: 12px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
`;

// info Cell 输出容器
const CellOutput = styled.pre`
  margin: 8px 0 0 0;
  padding: 8px;
  background: var(--background-primary);
  border-radius: 4px;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  color: var(--text-primary);
  max-height: 200px;
  overflow-y: auto;
`;

// info 笔记本编辑渲染器组件
export const NotebookEditToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 解析参数
  const notebookArgs = useMemo<NotebookEditArgs>(() => {
    const args = toolCall.data.args || {};
    return {
      path: (args.path as string) || (args.notebook_path as string) || '',
      operation: (args.operation as string) || '',
      cells: (args.cells as NotebookCell[]) || [],
    };
  }, [toolCall.data.args]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <BookOutlined />
        <span>笔记本编辑</span>
        {notebookArgs.path && <span>: {notebookArgs.path}</span>}
        {notebookArgs.operation && (
          <span>（{notebookArgs.operation}）</span>
        )}
        {isStreaming && <span>执行中…</span>}
      </ToolTitleRow>

      {/* Cell 列表 */}
      {notebookArgs.cells && notebookArgs.cells.length > 0 && (
        <div>
          {notebookArgs.cells.map((cell, idx) => (
            <CellContainer key={idx}>
              {/* Cell 类型标签 */}
              <CellTypeTag $cellType={cell.type}>
                {cell.type === 'code' ? <CodeOutlined /> : null}{' '}
                {cell.type === 'code' ? '代码' : 'Markdown'}
              </CellTypeTag>

              {/* Cell 内容 */}
              <CodeBlockContainer>
                <ResultPreview>{cell.content}</ResultPreview>
              </CodeBlockContainer>

              {/* Cell 执行输出 */}
              {cell.output && (
                <CellOutput>
                  {cell.isError ? (
                    <span style={{ color: 'var(--error)' }}>
                      {cell.output}
                    </span>
                  ) : (
                    cell.output
                  )}
                </CellOutput>
              )}
            </CellContainer>
          ))}
        </div>
      )}

      {/* 工具结果回退 */}
      {toolResult?.data.result && (!notebookArgs.cells || notebookArgs.cells.length === 0) && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{toolResult.data.result}</ErrorResult>
          ) : (
            <ResultPreview>{toolResult.data.result}</ResultPreview>
          )}
        </ResultContainer>
      )}

      {/* 流式提示 */}
      {isStreaming && !toolResult && (!notebookArgs.cells || notebookArgs.cells.length === 0) && (
        <span>编辑中…</span>
      )}
    </RendererContainer>
  );
};