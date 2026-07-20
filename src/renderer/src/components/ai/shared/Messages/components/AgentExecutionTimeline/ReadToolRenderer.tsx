// info ReadToolRenderer — 文件读取工具渲染器
// info 在时间线中展示 Read 工具调用，包含文件路径、行号范围和读取结果预览
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { FileTextOutlined, LoadingOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** ReadToolRenderer Props */
export interface ReadToolRendererProps {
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

// info 文件路径标签
const FilePathBadge = styled.span`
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

// info 行号范围标签
const LineRange = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  font-family: ${FontFamily.Mono};
`;

// info 文件内容预览
const FileContent = styled.div`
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
  max-height: 200px;
  overflow-y: auto;
  line-height: 1.5;
`;

// info 错误结果
const ErrorResult = styled.div`
  margin-left: 4px;
  padding: 6px 8px;
  background: color-mix(in srgb, var(--error) 10%, transparent);
  border-radius: ${Radius.Medium};
  font-size: ${FontSize.XSmall};
  color: var(--error);
  line-height: 1.5;
`;

// ─── 组件 ─────────────────────────────────────────────────

/** ReadToolRenderer — 文件读取工具渲染器 */
const ReadToolRendererComponent: React.FC<ReadToolRendererProps> = ({
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 提取文件路径
  const filePath = useMemo(() => {
    return (args.filePath as string) || (args.path as string) || (args.file as string) || '';
  }, [args]);

  // info 提取行号范围
  const lineRange = useMemo(() => {
    const offset = args.offset !== undefined ? Number(args.offset) : undefined;
    const limit = args.limit !== undefined ? Number(args.limit) : undefined;
    if (offset !== undefined && limit !== undefined) {
      return `行 ${offset}-${offset + limit - 1}`;
    }
    if (offset !== undefined) {
      return `从行 ${offset}`;
    }
    return '';
  }, [args]);

  // info 截断长内容
  const displayContent = useMemo(() => {
    if (!result) return '';
    return result.length > 1000 ? result.slice(0, 1000) + '\n...（内容过长已截断）' : result;
  }, [result]);

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <FilePathBadge>
          <FileTextOutlined style={{ fontSize: 10 }} />
          {filePath || '未知文件'}
        </FilePathBadge>
        {lineRange && <LineRange>({lineRange})</LineRange>}
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
      </HeaderRow>

      {/* 文件内容预览 */}
      {result && !isError && displayContent && (
        <FileContent>{displayContent}</FileContent>
      )}

      {/* 错误结果 */}
      {isError && result && (
        <ErrorResult>读取失败: {result}</ErrorResult>
      )}

      {/* 流式等待 */}
      {isStreaming && !result && (
        <div style={{ fontSize: FontSize.XSmall, color: 'var(--text-secondary)', marginLeft: 4 }}>
          读取中...
        </div>
      )}
    </Container>
  );
};

ReadToolRendererComponent.displayName = 'ReadToolRenderer';

export const ReadToolRenderer = React.memo(ReadToolRendererComponent);

export default ReadToolRenderer;