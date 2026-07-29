// info SourcesList — 引用来源列表组件
// info 处理 ```sources 代码块，将 JSON 数组格式的引用来源渲染为卡片列表
import React, { useMemo, type JSX } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
// info 圆角设计 token
import { Radius } from '../../../../../styles/Radius';

// info SourcesList Props
interface SourcesListProps {
  /** JSON 数组格式的引用来源 */
  content: string;
  /** 流式状态 — loading 时显示骨架屏 */
  streamStatus: 'loading' | 'done';
}

// info 引用来源数据
interface SourceItem {
  /** 引用标题 */
  title: string;
  /** 引用 URL */
  url?: string;
  /** 引用内容摘要 */
  content?: string;
}

// info 来源卡片容器
const SourcesContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px 0;
`;

// info 单条来源卡片
const SourceCard = styled.div`
  padding: 8px 12px;
  background: var(--background-secondary);
  border: 1px solid var(--border-color);
  border-radius: ${Radius.Large};
  transition: border-color 0.2s ease;

  &:hover {
    border-color: var(--primary);
  }
`;

// info 标题行
const SourceTitle = styled.a`
  display: block;
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: var(--primary);
  text-decoration: none;
  margin-bottom: 4px;
  line-height: 1.4;

  &:hover {
    text-decoration: underline;
  }
`;

// info 内容摘要
const SourceContent = styled.div`
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

// info 来源序号标签
const SourceIndex = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--primary);
  color: var(--text-on-primary);
  font-size: 10px;
  font-weight: 600;
  margin-right: 8px;
  flex-shrink: 0;
`;

// info 标题行容器（序号 + 标题）
const TitleRow = styled.div`
  display: flex;
  align-items: flex-start;
  margin-bottom: 4px;
`;

// info 加载中占位
const LoadingPlaceholder = styled.div`
  margin: 8px 0;
  padding: 20px;
  background: var(--background-secondary);
  border: 1px solid var(--border-color);
  border-radius: ${Radius.Large};
  text-align: center;
  font-size: ${FontSize.Small};
  color: var(--text-desc);
`;

// info 解析错误提示
const ErrorMessage = styled.div`
  margin: 8px 0;
  padding: 8px 12px;
  background: var(--background-secondary);
  border: 1px solid var(--error);
  border-left: 3px solid var(--error);
  border-radius: ${Radius.Large};
  font-size: ${FontSize.Small};
  color: var(--error);
  white-space: pre-wrap;
`;

// info 来源数标签
const SourceCount = styled.div`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
  margin-bottom: 2px;
  padding-left: 2px;
`;

// info 解析 JSON 数组
function parseSources(content: string): SourceItem[] | null {
  try {
    const parsed = JSON.parse(content);

    if (!Array.isArray(parsed)) {
      return null;
    }

    // info 基本校验：每项至少要有 title
    const valid = parsed.every(
      (item) => item && typeof item === 'object' && typeof item.title === 'string',
    );

    return valid ? (parsed as SourceItem[]) : null;
  } catch {
    return null;
  }
}

// info SourcesList 组件 — 引用来源列表
export function SourcesList(props: SourcesListProps): JSX.Element | null {
  const { content, streamStatus } = props;

  // info 解析 JSON
  const sources = useMemo(() => parseSources(content), [content]);

  // info 流式未完成 → 显示加载中
  if (streamStatus === 'loading') {
    return <LoadingPlaceholder>正在加载引用来源…</LoadingPlaceholder>;
  }

  // info 解析失败 → 错误提示 + 源码降级
  if (!sources) {
    return (
      <div>
        <ErrorMessage>引用来源格式解析失败，请检查 JSON 格式</ErrorMessage>
        <pre style={{ margin: 0, padding: '8px 12px', fontSize: FontSize.Small, whiteSpace: 'pre-wrap' }}>
          {content}
        </pre>
      </div>
    );
  }

  // info 空数据
  if (sources.length === 0) {
    return null;
  }

  return (
    <SourcesContainer>
      <SourceCount>共 {sources.length} 个来源</SourceCount>
      {sources.map((source, idx) => (
        <SourceCard key={idx}>
          <TitleRow>
            <SourceIndex>{idx + 1}</SourceIndex>
            {source.url ? (
              <SourceTitle
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {source.title}
              </SourceTitle>
            ) : (
              <SourceTitle as="span" style={{ cursor: 'default', color: 'var(--text-primary)' }}>
                {source.title}
              </SourceTitle>
            )}
          </TitleRow>
          {source.content && <SourceContent>{source.content}</SourceContent>}
        </SourceCard>
      ))}
    </SourcesContainer>
  );
}