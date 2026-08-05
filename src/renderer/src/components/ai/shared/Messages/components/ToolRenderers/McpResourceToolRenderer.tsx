// info MCP 资源操作渲染器 - 处理 ListMcpResources / ReadMcpResource，树形/表格/按 mediaType 渲染

import React, { useMemo } from 'react';
import { DatabaseOutlined, FileSearchOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  ResultContainer,
  ResultPreview,
  ErrorResult,
  StatusIndicator,
} from './ToolRenderer.styles';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

// info MCP 资源项
interface McpResource {
  // info 资源名称
  name: string;
  // info 资源 URI
  uri?: string;
  // info 媒体类型
  mediaType?: string;
  // info 资源描述
  description?: string;
  // info 资源内容（ReadMcpResource 结果）
  content?: string;
  // info 子资源（嵌套结构）
  children?: McpResource[];
}

// info 媒体类型标签
const MediaTypeTag = styled.span`
  display: inline-block;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: ${FontSize.XXSmall};
  background: var(--background-secondary);
  border: 0.5px solid var(--border-color);
  color: var(--text-secondary);
`;

// info 资源内容区块
const ResourceContentBlock = styled.div`
  margin-top: 8px;
  padding: 8px;
  background: var(--background-secondary);
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
`;

// info 资源 URI 行
const ResourceUriRow = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--primary);
  font-family: 'Consolas', 'Monaco', monospace;
  margin-bottom: 4px;
`;

// info 渲染资源列表（递归树形）
function renderResourceList(
  resources: McpResource[],
  depth: number = 0,
): React.ReactNode {
  return resources.map((resource, idx) => (
    <div key={resource.name + idx}>
      <ResourceUriRow style={{ marginLeft: depth * 16 }}>
        <FileSearchOutlined /> {resource.name}
        {resource.uri && <span> — {resource.uri}</span>}
        {resource.mediaType && (
          <MediaTypeTag style={{ marginLeft: 8 }}>
            {resource.mediaType}
          </MediaTypeTag>
        )}
      </ResourceUriRow>

      {/* 资源描述 */}
      {resource.description && (
        <div
          style={{
            marginLeft: depth * 16 + 16,
            fontSize: FontSize.XSmall,
            color: 'var(--text-secondary)',
            marginBottom: 4,
          }}
        >
          {resource.description}
        </div>
      )}

      {/* 资源内容 */}
      {resource.content && (
        <ResourceContentBlock>
          <ResultPreview>{resource.content}</ResultPreview>
        </ResourceContentBlock>
      )}

      {/* 子资源 */}
      {resource.children &&
        resource.children.length > 0 &&
        renderResourceList(resource.children, depth + 1)}
    </div>
  ));
}

// info 解析资源列表
function parseResources(args: Record<string, unknown>): McpResource[] {
  const resources = args.resources as McpResource[] | undefined;
  if (Array.isArray(resources)) {
    return resources;
  }
  return [];
}

// info MCP 资源操作渲染器组件
export const McpResourceToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 工具名
  const toolName = useMemo(() => {
    return toolCall.data.toolName.toLowerCase();
  }, [toolCall.data.toolName]);

  // info 是否为列表操作
  const isListOperation = toolName === 'list_mcp_resources' || toolName === 'listmcpresources';

  // info 资源列表
  const resources = useMemo(() => {
    return parseResources(toolCall.data.args || {});
  }, [toolCall.data.args]);

  // info 从结果中解析资源列表
  const resultResources = useMemo<McpResource[]>(() => {
    if (!toolResult?.data.result) return resources;

    try {
      const parsed = JSON.parse(toolResult.data.result);
      if (Array.isArray(parsed)) {
        return parsed as McpResource[];
      }
      // info 尝试从 result.resources 提取
      if (parsed.resources && Array.isArray(parsed.resources)) {
        return parsed.resources as McpResource[];
      }
    } catch {
      // info 非合法 JSON
    }
    return resources;
  }, [toolResult?.data.result, resources]);

  // info 是否为错误
  const isError = useMemo(() => {
    return Boolean(toolResult?.data.isError);
  }, [toolResult?.data.isError]);

  // info 操作标题
  const operationLabel = isListOperation ? '列出 MCP 资源' : '读取 MCP 资源';

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        {isListOperation ? <DatabaseOutlined /> : <FileSearchOutlined />}
        <span>{operationLabel}</span>
        {resultResources.length > 0 && (
          <span>（{resultResources.length} 项）</span>
        )}
        <StatusIndicator $isError={isError} />
        {isStreaming && <span>执行中…</span>}
      </ToolTitleRow>

      {/* 资源列表 */}
      {resultResources.length > 0 && (
        <ResultContainer>
          {renderResourceList(resultResources)}
        </ResultContainer>
      )}

      {/* 回退显示原始结果 */}
      {toolResult?.data.result && resultResources.length === 0 && (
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