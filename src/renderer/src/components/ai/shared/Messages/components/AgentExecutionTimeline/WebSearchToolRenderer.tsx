// info WebSearchToolRenderer — 网络搜索工具渲染器
// info 在时间线中展示 WebSearch 工具调用，包含搜索查询、来源链接和搜索结果摘要
import React, { useMemo, useState, useCallback } from 'react';
import styled from 'styled-components';
import { GlobalOutlined, LoadingOutlined, LinkOutlined, DownOutlined, RightOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** WebSearchToolRenderer Props */
export interface WebSearchToolRendererProps {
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

// info 搜索徽标
const SearchBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary-light);
  color: var(--primary);
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

// info 查询文本
const QueryText = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
  word-break: break-all;
`;

// info 结果数量标签
const ResultCount = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  margin-left: auto;
`;

// info 来源列表
const SourceList = styled.div`
  margin-left: 4px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 单个来源项
const SourceItem = styled.div`
  padding: 4px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// info 来源标题
const SourceTitle = styled.div`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--primary);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;

  &:hover {
    text-decoration: underline;
  }
`;

// info 来源 URL
const SourceUrl = styled.div`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  font-family: ${FontFamily.Mono};
  word-break: break-all;
`;

// info 来源摘要
const SourceSnippet = styled.div`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  line-height: 1.5;
  max-height: 40px;
  overflow: hidden;
  position: relative;

  &::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 16px;
    background: linear-gradient(transparent, var(--background-secondary));
  }
`;

// info 展开/折叠按钮
const ToggleButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--primary);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;
  margin-left: 4px;

  &:hover {
    opacity: 0.8;
  }
`;

// info 初始展示来源数量
const INITIAL_SOURCES = 3;

// ─── 组件 ─────────────────────────────────────────────────

/** WebSearchToolRenderer — 网络搜索工具渲染器 */
const WebSearchToolRendererComponent: React.FC<WebSearchToolRendererProps> = ({
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 展开状态
  const [expanded, setExpanded] = useState(false);
  const handleToggle = useCallback(() => setExpanded((prev) => !prev), []);

  // info 提取查询
  const query = useMemo(() => {
    return (args.query as string) || '';
  }, [args]);

  // info 解析结果中的来源
  const sources = useMemo(() => {
    if (!result || isError) return [];
    try {
      const parsed = JSON.parse(result);
      if (Array.isArray(parsed)) return parsed;
      if (parsed.results) return parsed.results;
      if (parsed.sources) return parsed.sources;
      if (parsed.data) return parsed.data;
    } catch {
      // info 非 JSON 格式，返回空
    }
    return [];
  }, [result, isError]);

  // info 当前展示的来源
  const visibleSources = useMemo(() => {
    return expanded ? sources : sources.slice(0, INITIAL_SOURCES);
  }, [sources, expanded]);

  // info 是否有更多来源
  const hasMore = sources.length > INITIAL_SOURCES;

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <SearchBadge>
          <GlobalOutlined style={{ fontSize: 10 }} />
          网络搜索
        </SearchBadge>
        {query && <QueryText>{query}</QueryText>}
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && sources.length > 0 && (
          <ResultCount>{sources.length} 个结果</ResultCount>
        )}
      </HeaderRow>

      {/* 来源列表 */}
      {sources.length > 0 && (
        <>
          <SourceList>
            {visibleSources.map((source: Record<string, unknown>, index: number) => {
              const title = String(source.title || source.name || '');
              const url = String(source.url || source.link || '');
              const snippet = String(source.snippet || source.description || source.content || '');

              return (
                <SourceItem key={`source-${index}`}>
                  {title && (
                    <SourceTitle>
                      <LinkOutlined style={{ fontSize: 10 }} />
                      {title}
                    </SourceTitle>
                  )}
                  {url && <SourceUrl>{url}</SourceUrl>}
                  {snippet && <SourceSnippet>{snippet}</SourceSnippet>}
                </SourceItem>
              );
            })}
          </SourceList>

          {/* 展开更多按钮 */}
          {hasMore && (
            <ToggleButton onClick={handleToggle}>
              {expanded ? <DownOutlined /> : <RightOutlined />}
              {expanded ? '收起' : `展开全部 ${sources.length} 个结果`}
            </ToggleButton>
          )}
        </>
      )}

      {/* 流式等待 */}
      {isStreaming && !result && (
        <div style={{ fontSize: FontSize.XSmall, color: 'var(--text-secondary)', marginLeft: 4 }}>
          搜索中...
        </div>
      )}

      {/* 错误结果 */}
      {isError && result && (
        <div style={{ fontSize: FontSize.XSmall, color: 'var(--error)', marginLeft: 4 }}>
          搜索失败: {result}
        </div>
      )}
    </Container>
  );
};

WebSearchToolRendererComponent.displayName = 'WebSearchToolRenderer';

export const WebSearchToolRenderer = React.memo(WebSearchToolRendererComponent);

export default WebSearchToolRenderer;