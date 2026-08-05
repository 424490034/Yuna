// info Glob 文件搜索渲染器 - 显示搜索模式 + 匹配文件列表（可点击路径）

import React, { useMemo } from 'react';
import { FolderOpenOutlined, FileOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ResultContainer,
  ResultPreview,
} from './ToolRenderer.styles';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 匹配文件列表容器
const MatchList = styled.div`
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 300px;
  overflow-y: auto;
`;

// info 匹配文件项
const MatchItem = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 4px;
  border-radius: 4px;
  cursor: pointer;
  color: var(--text-primary);
  font-size: ${FontSize.XSmall};
  font-family: 'Consolas', 'Monaco', monospace;

  &:hover {
    background: var(--background-secondary);
    color: var(--primary);
  }
`;

// info 搜索结果摘要
const MatchSummary = styled.div`
  color: var(--text-secondary);
  font-size: ${FontSize.XSmall};
  margin-top: 4px;
  font-weight: ${FontWeight.Regular};
`;

// info Glob 渲染器组件
export const GlobToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 搜索模式
  const pattern = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.pattern as string) || '';
  }, [toolCall.data.args]);

  // info 匹配文件列表
  const matchedFiles = useMemo<string[]>(() => {
    const args = toolCall.data.args || {};

    // info 从参数中尝试提取文件列表
    const files = args.files as string[] | undefined;
    if (Array.isArray(files)) {
      return files;
    }

    // info 从结果中解析
    if (toolResult?.data.result) {
      try {
        const parsed = JSON.parse(toolResult.data.result);
        if (Array.isArray(parsed)) {
          return parsed.map((item: unknown) =>
            typeof item === 'string' ? item : String(item),
          );
        }
      } catch {
        // info 非合法 JSON，按行解析
        const lines = toolResult.data.result
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        if (lines.length > 0) return lines;
      }
    }

    return [];
  }, [toolCall.data.args, toolResult?.data.result]);

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <FolderOpenOutlined />
        <span>搜索文件</span>
        {pattern && <span>: {pattern}</span>}
        {matchedFiles.length > 0 && (
          <span>（{matchedFiles.length} 个匹配）</span>
        )}
        {isStreaming && <span>搜索中…</span>}
      </ToolTitleRow>

      {/* 匹配文件列表 */}
      {matchedFiles.length > 0 && (
        <MatchList>
          {matchedFiles.map((file, idx) => (
            <MatchItem key={idx}>
              <FileOutlined />
              <span>{file}</span>
            </MatchItem>
          ))}
        </MatchList>
      )}

      {/* 回退显示原始结果 */}
      {toolResult?.data.result && matchedFiles.length === 0 && (
        <ResultContainer>
          <ResultPreview>{toolResult.data.result}</ResultPreview>
        </ResultContainer>
      )}

      {/* 无结果提示 */}
      {!isStreaming && !toolResult && matchedFiles.length === 0 && pattern && (
        <MatchSummary>无匹配文件</MatchSummary>
      )}
    </RendererContainer>
  );
};