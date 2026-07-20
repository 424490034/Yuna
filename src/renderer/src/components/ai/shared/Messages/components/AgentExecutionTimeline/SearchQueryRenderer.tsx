// info SearchQueryRenderer — 搜索查询渲染器
// info 在时间线中展示子智能体的搜索查询工具调用，按类型显示对应徽标和查询参数
import React, { useMemo } from 'react';
import styled from 'styled-components';
import {
  SearchOutlined,
  GlobalOutlined,
  FolderOpenOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// info SearchQueryRenderer Props
export interface SearchQueryRendererProps {
  // info 工具名称（grep / search / web_search / glob 等）
  toolName: string;
  // info 工具参数
  args: Record<string, unknown>;
  // info 是否正在流式输出
  isStreaming?: boolean;
}

// info 搜索工具类型及其对应的中文标签、图标
interface SearchTypeInfo {
  label: string;
  icon: React.ReactNode;
}

// info 根据工具名称获取搜索类型信息
function getSearchTypeInfo(toolName: string): SearchTypeInfo {
  const lowerName = toolName.toLowerCase();
  switch (lowerName) {
    case 'grep':
      return { label: '代码搜索', icon: <SearchOutlined /> };
    case 'search':
      return { label: '代码搜索', icon: <SearchOutlined /> };
    case 'web_search':
    case 'websearch':
      return { label: '网络搜索', icon: <GlobalOutlined /> };
    case 'glob':
      return { label: '文件搜索', icon: <FolderOpenOutlined /> };
    default:
      return { label: '搜索', icon: <SearchOutlined /> };
  }
}

// info 搜索查询行容器
const SearchRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0;
`;

// info 搜索头部行（类型徽标 + 查询参数 + 加载指示器）
const SearchHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

// info 搜索类型徽标
const SearchBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background: var(--primary);
  color: #fff;
  border-radius: ${Radius.Full};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  white-space: nowrap;
`;

// info 查询参数文本（紧凑展示）
const QueryText = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  font-weight: ${FontWeight.Medium};
  word-break: break-all;
  line-height: 1.5;
`;

// info 参数键名标签
const ParamKey = styled.span`
  color: var(--text-secondary);
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  margin-right: 2px;
`;

// info 参数值片段
const ParamValue = styled.span`
  color: var(--text-primary);
  font-size: ${FontSize.XSmall};
  font-family: ${FontFamily.Mono};
  word-break: break-all;
`;

// info 流式加载指示器
const LoadingIndicator = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-secondary);
  font-size: ${FontSize.XSmall};
`;

// info 额外参数行容器（查询参数以外的其他信息）
const ExtraParams = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-left: 4px;
  padding: 4px 0;
`;

// info SearchQueryRenderer 组件
// info 渲染搜索查询调用：按工具类型显示徽标 + 查询关键词 + 其他参数 + 流式状态
const SearchQueryRendererComponent: React.FC<SearchQueryRendererProps> = ({
  toolName,
  args,
  isStreaming,
}) => {
  // info 当前搜索类型信息
  const typeInfo = useMemo(() => getSearchTypeInfo(toolName), [toolName]);

  // info 提取查询关键词（多种工具的不同参数名）
  const query = useMemo(() => {
    return (args.query as string) || (args.pattern as string) || '';
  }, [args]);

  // info 额外参数（排除 query/pattern 后的其他参数，用于展示补充信息）
  const extraEntries = useMemo(() => {
    return Object.entries(args).filter(
      ([key, value]) =>
        key !== 'query' &&
        key !== 'pattern' &&
        value !== undefined &&
        value !== null,
    );
  }, [args]);

  // info 是否有额外参数
  const hasExtra = extraEntries.length > 0;

  return (
    <SearchRow>
      {/* 搜索头部 */}
      <SearchHeader>
        <SearchBadge>{typeInfo.icon}{typeInfo.label}</SearchBadge>
        {query && <QueryText>{query}</QueryText>}
        {isStreaming && (
          <LoadingIndicator>
            <LoadingOutlined />
            搜索中...
          </LoadingIndicator>
        )}
      </SearchHeader>

      {/* 额外参数展示 */}
      {hasExtra && (
        <ExtraParams>
          {extraEntries.map(([key, value]) => (
            <span key={key}>
              <ParamKey>{key}:</ParamKey>
              <ParamValue>{String(value)}</ParamValue>
            </span>
          ))}
        </ExtraParams>
      )}
    </SearchRow>
  );
};

SearchQueryRendererComponent.displayName = 'SearchQueryRenderer';

export const SearchQueryRenderer = React.memo(SearchQueryRendererComponent);

export default SearchQueryRenderer;