// info 多文件编辑渲染器 - 显示多个文件的同时编辑操作，每个文件含文件名 + Diff 视图

import React, { useMemo } from 'react';
import { FileAddOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  FilePathRow,
  CodeBlockContainer,
  ResultContainer,
  ResultPreview,
  DiffAddLine,
  DiffRemoveLine,
  DiffContextLine,
} from './ToolRenderer.styles';

// info 单个文件编辑项
interface FileEdit {
  // info 文件路径
  path: string;
  // info 原始内容（可选）
  oldContent?: string;
  // info 新内容（可选）
  newContent?: string;
  // info Diff 文本（可选）
  diff?: string;
}

// info 解析文件编辑列表
function parseFileEdits(args: Record<string, unknown>): FileEdit[] {
  // info 尝试从各种格式中提取文件列表
  const files = args.files as FileEdit[] | undefined;
  if (Array.isArray(files)) {
    return files;
  }

  // info 单个文件编辑包装为列表
  const path = (args.path as string) || (args.file_path as string) || '';
  if (path) {
    return [
      {
        path,
        oldContent: args.oldContent as string,
        newContent: args.newContent as string,
        diff: args.diff as string,
      },
    ];
  }

  return [];
}

// info 渲染 Diff 文本
function renderDiffText(diff: string): React.ReactNode {
  const lines = diff.split('\n');
  return (
    <CodeBlockContainer>
      {lines.map((line, idx) => {
        if (line.startsWith('+')) {
          return <DiffAddLine key={idx}>{line}</DiffAddLine>;
        }
        if (line.startsWith('-')) {
          return <DiffRemoveLine key={idx}>{line}</DiffRemoveLine>;
        }
        return <DiffContextLine key={idx}>{line}</DiffContextLine>;
      })}
    </CodeBlockContainer>
  );
}

// info 多文件编辑渲染器组件
export const MultiEditToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 文件编辑列表
  const fileEdits = useMemo(() => {
    return parseFileEdits(toolCall.data.args || {});
  }, [toolCall.data.args]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info 编辑数量
  const editCount = fileEdits.length;

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <FileAddOutlined />
        <span>多文件编辑</span>
        {editCount > 0 && <span>（{editCount} 个文件）</span>}
        {isStreaming && <span>编辑中…</span>}
      </ToolTitleRow>

      {/* 每个文件的编辑内容 */}
      {fileEdits.map((edit, idx) => (
        <div key={edit.path + idx} style={{ marginBottom: '12px' }}>
          {/* 文件路径 */}
          <FilePathRow>
            <FileAddOutlined />
            <span>{edit.path}</span>
          </FilePathRow>

          {/* Diff 视图 */}
          {edit.diff && renderDiffText(edit.diff)}

          {/* 新内容预览 */}
          {edit.newContent && !edit.diff && (
            <CodeBlockContainer>
              <ResultPreview>{edit.newContent}</ResultPreview>
            </CodeBlockContainer>
          )}
        </div>
      ))}

      {/* 工具结果 */}
      {toolResult?.data.result && fileEdits.length === 0 && (
        <ResultContainer>
          {isError ? (
            <ResultPreview style={{ color: 'var(--error)' }}>
              {toolResult.data.result}
            </ResultPreview>
          ) : (
            <ResultPreview>{toolResult.data.result}</ResultPreview>
          )}
        </ResultContainer>
      )}

      {/* 流式提示 */}
      {isStreaming && !toolResult && fileEdits.length === 0 && (
        <span>编辑中…</span>
      )}
    </RendererContainer>
  );
};