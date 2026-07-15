// info 文件操作渲染器 - 文件路径 + 代码高亮 + Diff 视图

import React, { useMemo } from 'react';
import { FileTextOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  FilePathRow,
  CodeBlockContainer,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  DiffAddLine,
  DiffRemoveLine,
  DiffContextLine,
} from './ToolRenderer.styles';

// info 提取文件路径
function extractPath(args: Record<string, unknown>): string {
  return (args.path as string) || (args.file_path as string) || '';
}

// info 渲染 Diff 视图
function renderDiff(result: string): React.ReactNode {
  const lines = result.split('\n');

  return (
    <CodeBlockContainer>
      {lines.map((line, idx) => {
        // info Diff 行以 + 开头为新增，- 开头为删除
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

// info 文件操作渲染器组件
export const FileToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 文件路径
  const filePath = useMemo(() => {
    return extractPath(toolCall.args || {});
  }, [toolCall.args]);

  // info 工具类型
  const toolName = useMemo(() => {
    return toolCall.toolName.toLowerCase();
  }, [toolCall.toolName]);

  // info 文件内容（read/write 的参数中）
  const fileContent = useMemo(() => {
    const args = toolCall.args || {};
    if (toolName === 'read') {
      return null;
    }
    if (toolName === 'write') {
      return (args.content as string) || '';
    }
    if (toolName === 'edit') {
      return (args.newContent as string) || (args.content as string) || '';
    }
    return null;
  }, [toolCall.args, toolName]);

  // info 是否为错误结果
  const isError = useMemo(() => {
    return Boolean(toolResult?.isError);
  }, [toolResult?.isError]);

  // info 是否为 edit 工具（使用 Diff 视图）
  const isEdit = toolName === 'edit';

  return (
    <RendererContainer>
      {/* 文件路径行 */}
      {filePath && (
        <FilePathRow>
          <FileTextOutlined />
          <span>{filePath}</span>
        </FilePathRow>
      )}

      {/* 文件内容预览（write/edit） */}
      {fileContent !== null && fileContent.length > 0 && (
        <CodeBlockContainer>
          <ResultPreview>{fileContent}</ResultPreview>
        </CodeBlockContainer>
      )}

      {/* 工具结果 */}
      {toolResult?.result && (
        <ResultContainer>
          {isError ? (
            <ErrorResult>{toolResult.result}</ErrorResult>
          ) : isEdit ? (
            renderDiff(toolResult.result)
          ) : (
            <ResultPreview>{toolResult.result}</ResultPreview>
          )}
        </ResultContainer>
      )}

      {/* 流式输出中提示 */}
      {isStreaming && !toolResult && (
        <span>处理中…</span>
      )}
    </RendererContainer>
  );
};
