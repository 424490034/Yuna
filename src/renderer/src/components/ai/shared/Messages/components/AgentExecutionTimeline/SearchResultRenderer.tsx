// info SearchResultRenderer — 搜索工具结果渲染器
// info 在时间线中展示搜索工具返回的结果，包含文件路径列表、代码片段预览和展开/折叠功能
import React, { useState, useMemo, useCallback } from 'react';
import styled from 'styled-components';
import { FileTextOutlined, SearchOutlined, DownOutlined, RightOutlined, LinkOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

// info SearchResultRenderer Props
export interface SearchResultRendererProps {
  // info 工具名称
  toolName: string;
  // info 搜索工具返回的结果字符串（JSON 或文本格式）
  result: string;
  // info 是否为错误结果
  isError?: boolean;
}

// info 解析后的单个搜索结果项
interface SearchResultItem {
  // info 文件路径
  file: string;
  // info 行号（可选）
  line?: number;
  // info 代码片段（可选）
  snippet?: string;
}

// info 解析后的搜索结果集合
interface ParsedSearchResult {
  // info 结果项列表
  items: SearchResultItem[];
  // info 原始文本（解析失败时保留）
  rawText?: string;
  // info 结果总数
  totalCount: number;
}

// ─── 常量 ─────────────────────────────────────────────────

// info 初始展示的结果项数量（超出部分折叠）
const INITIAL_VISIBLE_COUNT = 3;
// info 代码片段最大截断长度
const MAX_SNIPPET_LENGTH = 120;

// ─── 样式组件 ─────────────────────────────────────────────

// info 搜索结果容器
const SearchContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 0;
`;

// info 结果头部（图标 + 摘要信息）
const SearchHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 工具名称标签
const ToolNameLabel = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 结果数量标签
const ResultCountBadge = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 结果列表容器
const ResultList = styled.div`
  margin-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 单个结果项卡片
const ResultItemCard = styled.div`
  padding: 6px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 3px;
`;

// info 文件路径行
const FilePathRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  color: var(--primary);
  cursor: pointer;
  line-height: 1.5;

  &:hover {
    text-decoration: underline;
  }
`;

// info 行号标签
const LineNumber = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  font-family: ${FontFamily.Mono};
  margin-left: auto;
`;

// info 代码片段预览
const SnippetPreview = styled.div`
  font-size: ${FontSize.XXSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.5;
  max-height: 60px;
  overflow: hidden;
  position: relative;

  /* info 片段过长时底部渐变遮罩 */
  &::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 20px;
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
  margin-left: 20px;

  &:hover {
    opacity: 0.8;
  }
`;

// info 空结果提示
const EmptyHint = styled.div`
  margin-left: 20px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  font-style: italic;
  padding: 4px 0;
`;

// ─── 工具函数 ─────────────────────────────────────────────

// info 解析搜索工具返回的结果字符串，提取文件路径和代码片段
function parseSearchResult(raw: string): ParsedSearchResult {
  if (!raw) {
    return { items: [], totalCount: 0 };
  }

  // info 尝试 JSON 解析
  try {
    const parsed = JSON.parse(raw);

    // info 处理数组格式
    if (Array.isArray(parsed)) {
      const items = parsed.map(normalizeSearchItem).filter(Boolean) as SearchResultItem[];
      return { items, totalCount: items.length };
    }

    // info 处理对象格式（支持 results 或 items 字段）
    if (typeof parsed === 'object' && parsed !== null) {
      const rawItems = parsed.results || parsed.items || parsed.data;
      if (Array.isArray(rawItems)) {
        const items = rawItems.map(normalizeSearchItem).filter(Boolean) as SearchResultItem[];
        return { items, totalCount: items.length };
      }
    }
  } catch {
    // info JSON 解析失败，回退到文本解析
  }

  // info 文本格式解析：按行分割，提取包含文件路径的行
  const lines = raw.split('\n');
  const items: SearchResultItem[] = [];
  let currentFile = '';
  let currentSnippet = '';

  for (const line of lines) {
    // info 匹配行号格式（如 "path/to/file.ts:10:content" 或 "path/to/file.ts#L10"）
    const fileMatch = line.match(/^([^\s:]+(?:\/[^\s:]+)*\.[a-zA-Z]+):?(\d+)?/);
    if (fileMatch) {
      if (currentFile && currentSnippet) {
        items.push({ file: currentFile, snippet: currentSnippet.trim() });
      }
      currentFile = fileMatch[1];
      currentSnippet = line;
    } else if (currentFile) {
      currentSnippet += '\n' + line;
    }
  }

  // info 处理最后一个结果
  if (currentFile && currentSnippet) {
    items.push({ file: currentFile, snippet: currentSnippet.trim() });
  }

  return { items, totalCount: items.length, rawText: raw };
}

// info 将任意格式的搜索结果项规范化为 SearchResultItem
function normalizeSearchItem(item: unknown): SearchResultItem | null {
  if (!item || typeof item !== 'object') return null;

  const obj = item as Record<string, unknown>;
  const file = String(obj.file ?? obj.path ?? obj.filename ?? obj.filePath ?? '');
  const line = obj.line !== undefined ? Number(obj.line) : obj.lineno !== undefined ? Number(obj.lineno) : undefined;
  const snippet = String(obj.snippet ?? obj.content ?? obj.text ?? obj.match ?? '').slice(0, MAX_SNIPPET_LENGTH);

  if (!file) return null;

  return { file, line: isNaN(line as number) ? undefined : (line as number), snippet: snippet || undefined };
}

// ─── 组件 ─────────────────────────────────────────────────

// info SearchResultRenderer 组件
// info 渲染搜索工具的结果：结果数量摘要 + 可展开的文件路径列表 + 代码片段预览
const SearchResultRendererComponent: React.FC<SearchResultRendererProps> = ({ toolName, result, isError }) => {
  // info 展开/折叠状态
  const [expanded, setExpanded] = useState(false);

  // info 切换展开状态
  const handleToggle = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  // info 解析搜索结果
  const parsedData = useMemo(() => parseSearchResult(result), [result]);

  // info 是否显示展开按钮（结果超过初始展示数量）
  const showToggle = parsedData.items.length > INITIAL_VISIBLE_COUNT;

  // info 当前展示的结果列表
  const visibleItems = useMemo(() => {
    return expanded ? parsedData.items : parsedData.items.slice(0, INITIAL_VISIBLE_COUNT);
  }, [parsedData.items, expanded]);

  // info 没有结果时的提示
  if (!parsedData.items.length) {
    return (
      <SearchContainer>
        <SearchHeader>
          <SearchOutlined style={{ color: 'var(--text-secondary)', fontSize: 14 }} />
          <ToolNameLabel>{toolName}</ToolNameLabel>
          <ResultCountBadge>
            <FileTextOutlined />
            0 个结果
          </ResultCountBadge>
        </SearchHeader>
        <EmptyHint>（无匹配结果）</EmptyHint>
      </SearchContainer>
    );
  }

  return (
    <SearchContainer>
      {/* 结果头部 */}
      <SearchHeader>
        <SearchOutlined style={{ color: isError ? 'var(--error)' : 'var(--primary)', fontSize: 14 }} />
        <ToolNameLabel>{toolName}</ToolNameLabel>
        <ResultCountBadge>
          <FileTextOutlined />
          {parsedData.totalCount} 个结果
        </ResultCountBadge>
      </SearchHeader>

      {/* 结果列表 */}
      <ResultList>
        {visibleItems.map((item, index) => (
          <ResultItemCard key={`${item.file}-${item.line ?? index}`}>
            {/* 文件路径 */}
            <FilePathRow title={item.file}>
              <LinkOutlined style={{ fontSize: 10 }} />
              {item.file}
              {item.line !== undefined && <LineNumber>行 {item.line}</LineNumber>}
            </FilePathRow>

            {/* 代码片段预览 */}
            {item.snippet && (
              <SnippetPreview>
                {item.snippet.length > MAX_SNIPPET_LENGTH
                  ? item.snippet.slice(0, MAX_SNIPPET_LENGTH) + '...'
                  : item.snippet}
              </SnippetPreview>
            )}
          </ResultItemCard>
        ))}
      </ResultList>

      {/* 展开/折叠按钮 */}
      {showToggle && (
        <ToggleButton onClick={handleToggle}>
          {expanded ? <DownOutlined /> : <RightOutlined />}
          {expanded ? '收起' : `展开全部 ${parsedData.totalCount} 个结果`}
        </ToggleButton>
      )}
    </SearchContainer>
  );
};

SearchResultRendererComponent.displayName = 'SearchResultRenderer';

export const SearchResultRenderer = React.memo(SearchResultRendererComponent);

export default SearchResultRenderer;