// info FileRenderer — 文件操作渲染器
// info 在时间线中展示子智能体的文件读/写/编辑操作结果，包含文件路径、操作类型徽标和内容预览
import React, { useMemo } from 'react';
import styled from 'styled-components';
import {
  FileTextOutlined,
  LoadingOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
} from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// info FileRenderer Props
export interface FileRendererProps {
  // info 工具名称（'read' | 'write' | 'edit'）
  toolName: string;
  // info 工具参数，包含 file_path 等
  args: Record<string, unknown>;
  // info 工具执行结果（文件内容）
  result?: string;
  // info 是否正在流式输出
  isStreaming?: boolean;
  // info 是否为错误结果
  isError?: boolean;
}

// info 操作类型徽标映射
type OperationType = 'read' | 'write' | 'edit';

const operationLabels: Record<OperationType, string> = {
  read: '读取',
  write: '写入',
  edit: '编辑',
};

const operationColors: Record<OperationType, string> = {
  read: 'var(--primary)',
  write: 'var(--success)',
  edit: 'var(--warning)',
};

// info 文件操作行容器
const FileRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
`;

// info 文件头部行（图标 + 操作徽标 + 文件路径 + 状态）
const FileHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
`;

// info 操作类型徽标
const OperationBadge = styled.span<{ $color: string }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: ${(props) => props.$color};
  color: #fff;
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

// info 文件路径文本
const FilePath = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  font-weight: ${FontWeight.Medium};
  word-break: break-all;
  flex: 1;
  min-width: 0;
`;

// info 内容预览容器
const ContentPreview = styled.div`
  margin-left: 0;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  max-height: 200px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.5;
`;

// info 行数指示器
const LineCount = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  margin-left: auto;
  white-space: nowrap;
`;

// info 截断提示
const TruncatedHint = styled.div`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  font-style: italic;
  padding: 4px 0 0 0;
`;

// info 最大内容预览长度
const MAX_PREVIEW_LENGTH = 500;

// info FileRenderer 组件
// info 渲染文件操作结果：操作类型徽标 + 文件路径 + 行数指示 + 内容预览
const FileRendererComponent: React.FC<FileRendererProps> = ({
  toolName,
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 提取文件路径
  const filePath = useMemo(() => {
    return String(args.file_path ?? args.path ?? '');
  }, [args]);

  // info 获取操作类型和对应样式
  const { label, color } = useMemo(() => {
    const op = toolName as OperationType;
    return {
      label: operationLabels[op] ?? toolName,
      color: operationColors[op] ?? 'var(--primary)',
    };
  }, [toolName]);

  // info 截断内容并计算行数
  const { displayContent, isTruncated, lineCount } = useMemo(() => {
    if (!result) {
      return { displayContent: '', isTruncated: false, lineCount: 0 };
    }
    const lines = result.split('\n');
    if (result.length > MAX_PREVIEW_LENGTH) {
      const truncated = result.slice(0, MAX_PREVIEW_LENGTH);
      const truncatedLineCount = truncated.split('\n').length;
      return {
        displayContent: truncated + '\n...（内容已截断）',
        isTruncated: true,
        lineCount: truncatedLineCount,
      };
    }
    return { displayContent: result, isTruncated: false, lineCount: lines.length };
  }, [result]);

  return (
    <FileRow>
      {/* 文件头部 */}
      <FileHeader>
        <FileTextOutlined style={{ color: 'var(--text-secondary)', fontSize: 14 }} />
        <OperationBadge $color={color}>
          {label}
        </OperationBadge>
        <FilePath>{filePath}</FilePath>
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && isError && (
          <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 14 }} />
        )}
        {!isStreaming && !isError && result && (
          <CheckCircleFilled style={{ color: 'var(--success)', fontSize: 14 }} />
        )}
        {lineCount > 0 && <LineCount>{lineCount} 行</LineCount>}
      </FileHeader>

      {/* 内容预览 */}
      {displayContent && (
        <ContentPreview>
          {displayContent}
          {isTruncated && <TruncatedHint>（仅显示前 {MAX_PREVIEW_LENGTH} 字符）</TruncatedHint>}
        </ContentPreview>
      )}
    </FileRow>
  );
};

FileRendererComponent.displayName = 'FileRenderer';

export const FileRenderer = React.memo(FileRendererComponent);

export default FileRenderer;