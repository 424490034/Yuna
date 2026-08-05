// info 搜索结果渲染器 - 结果列表 + 编号 + 链接 + 摘要

import React, { useMemo } from 'react';
import { GlobalOutlined } from '@ant-design/icons';
import type { ToolRendererProps } from './ToolRenderer.types';
import {
  RendererContainer,
  ToolTitleRow,
  SearchResultList,
  SearchResultItem,
  SearchResultTitle,
  SearchResultNumber,
  SearchResultLink,
  SearchResultSnippet,
} from './ToolRenderer.styles';

// info 搜索结果项类型
interface SearchResultItem {
  // info 标题
  title: string;
  // info URL
  url?: string;
  // info 摘要
  snippet?: string;
}

// info 尝试解析搜索结果
function parseSearchResults(args: Record<string, unknown>): SearchResultItem[] {
  const results = args.results as SearchResultItem[] | undefined;
  if (Array.isArray(results)) {
    return results;
  }
  return [];
}

// info 搜索结果渲染器组件
export const SearchToolRenderer: React.FC<ToolRendererProps> = ({
  toolCall,
  toolResult,
  isStreaming,
}) => {
  // info 搜索查询
  const query = useMemo(() => {
    const args = toolCall.data.args || {};
    return (args.query as string) || (args.pattern as string) || '';
  }, [toolCall.data.args]);

  // info 参数中的搜索结果
  const paramResults = useMemo(() => {
    return parseSearchResults(toolCall.data.args || {});
  }, [toolCall.data.args]);

  // info 结果中的搜索结果
  const resultItems = useMemo(() => {
    if (!toolResult?.data.result) return paramResults;
    try {
      const parsed = JSON.parse(toolResult.data.result);
      if (Array.isArray(parsed)) {
        return parsed as SearchResultItem[];
      }
    } catch {
      // info 非合法 JSON
    }
    return paramResults;
  }, [toolResult?.data.result, paramResults]);

  // info 结果数量
  const resultCount = resultItems.length;

  return (
    <RendererContainer>
      {/* 标题行 */}
      <ToolTitleRow>
        <GlobalOutlined />
        <span>搜索: {query}</span>
        {resultCount > 0 && <span>（{resultCount} 个结果）</span>}
        {isStreaming && <span>搜索中…</span>}
      </ToolTitleRow>

      {/* 结果列表 */}
      {resultItems.length > 0 && (
        <SearchResultList>
          {resultItems.map((item, idx) => (
            <SearchResultItem key={idx}>
              <SearchResultTitle>
                <SearchResultNumber>[{idx + 1}]</SearchResultNumber>
                {item.url ? (
                  <SearchResultLink
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.title || item.url}
                  </SearchResultLink>
                ) : (
                  <span>{item.title}</span>
                )}
              </SearchResultTitle>
              {item.snippet && (
                <SearchResultSnippet>{item.snippet}</SearchResultSnippet>
              )}
            </SearchResultItem>
          ))}
        </SearchResultList>
      )}
    </RendererContainer>
  );
};
