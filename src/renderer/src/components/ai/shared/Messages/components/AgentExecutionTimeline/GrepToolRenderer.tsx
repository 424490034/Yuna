// info GrepToolRenderer — 代码搜索工具渲染器
// info 在时间线中展示 Grep 工具调用，包含搜索模式、文件路径筛选和匹配结果预览
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { SearchOutlined, LoadingOutlined, FileTextOutlined } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../../styles/FontFamily';

// ─── 类型定义 ─────────────────────────────────────────────

/** GrepToolRenderer Props */
export interface GrepToolRendererProps {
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
  flex-wrap: wrap;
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

// info 搜索模式文本
const PatternText = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
  font-family: ${FontFamily.Mono};
  word-break: break-all;
`;

// info 额外参数标签
const ExtraParam = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  font-family: ${FontFamily.Mono};
  padding: 1px 6px;
  background: var(--background-secondary);
  border-radius: ${Radius.Small};
  border: 1px solid var(--border-color);
`;

// info 结果数量标签
const ResultCount = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 3px;
`;

// info 匹配结果列表
const MatchList = styled.div`
  margin-left: 4px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 单个匹配行
const MatchLine = styled.div`
  padding: 3px 8px;
  background: var(--background-secondary);
  border-radius: ${Radius.Small};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.XXSmall};
  font-family: ${FontFamily.Mono};
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.5;
`;

// info 空结果提示
const EmptyHint = styled.div`
  margin-left: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  font-style: italic;
`;

// info 最大展示匹配行数
const MAX_MATCH_LINES = 10;

// ─── 组件 ─────────────────────────────────────────────────

/** GrepToolRenderer — 代码搜索工具渲染器 */
const GrepToolRendererComponent: React.FC<GrepToolRendererProps> = ({
  args,
  result,
  isStreaming,
  isError,
}) => {
  // info 提取搜索模式
  const pattern = useMemo(() => {
    return (args.pattern as string) || (args.query as string) || '';
  }, [args]);

  // info 提取文件路径筛选
  const glob = useMemo(() => {
    return (args.glob as string) || (args.include as string) || (args.filePattern as string) || '';
  }, [args]);

  // info 提取路径
  const path = useMemo(() => {
    return (args.path as string) || (args.dir as string) || (args.directory as string) || '';
  }, [args]);

  // info 解析匹配行
  const matchLines = useMemo(() => {
    if (!result || isError) return [];
    const lines = result.split('\n').filter(Boolean);
    return lines.slice(0, MAX_MATCH_LINES);
  }, [result, isError]);

  // info 匹配总数
  const totalMatches = useMemo(() => {
    if (!result || isError) return 0;
    return result.split('\n').filter(Boolean).length;
  }, [result, isError]);

  // info 是否有额外参数
  const hasExtra = !!glob || !!path;

  return (
    <Container>
      {/* 头部行 */}
      <HeaderRow>
        <SearchBadge>
          <SearchOutlined style={{ fontSize: 10 }} />
          代码搜索
        </SearchBadge>
        {pattern && <PatternText>{pattern}</PatternText>}
        {hasExtra && (
          <>
            {glob && <ExtraParam>glob: {glob}</ExtraParam>}
            {path && <ExtraParam>path: {path}</ExtraParam>}
          </>
        )}
        {isStreaming && <LoadingOutlined style={{ color: 'var(--primary)', fontSize: 12 }} />}
        {!isStreaming && totalMatches > 0 && (
          <ResultCount>
            <FileTextOutlined style={{ fontSize: 10 }} />
            {totalMatches} 行匹配
          </ResultCount>
        )}
      </HeaderRow>

      {/* 匹配结果列表 */}
      {matchLines.length > 0 && !isError && (
        <MatchList>
          {matchLines.map((line, index) => (
            <MatchLine key={index}>{line}</MatchLine>
          ))}
          {totalMatches > MAX_MATCH_LINES && (
            <div style={{ fontSize: FontSize.XXSmall, color: 'var(--text-secondary)', textAlign: 'center' }}>
              ... 还有 {totalMatches - MAX_MATCH_LINES} 行匹配
            </div>
          )}
        </MatchList>
      )}

      {/* 空结果 */}
      {!isStreaming && !result && !isError && pattern && (
        <EmptyHint>无匹配结果</EmptyHint>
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

GrepToolRendererComponent.displayName = 'GrepToolRenderer';

export const GrepToolRenderer = React.memo(GrepToolRendererComponent);

export default GrepToolRenderer;