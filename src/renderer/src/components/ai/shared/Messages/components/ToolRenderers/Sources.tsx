// info 引用/Citation 展示组件 - 渲染 CitationPart 列表

import React, { useMemo } from 'react';
import { LinkOutlined } from '@ant-design/icons';
import type { CitationPart } from '../../../types/parts';
import {
  SourcesContainer,
  SourcesHeader,
  SourceList,
  SourceItem,
  SourceNumber,
  SourceContent,
  SourceLink,
  SourceTitle,
  SourceSnippet,
} from './Sources.styles';

// info Sources 组件 Props
export interface SourcesProps {
  // info 引用来源列表
  citations: CitationPart[];
}

// info Sources 组件 - 渲染引用来源列表
export const Sources: React.FC<SourcesProps> = ({ citations }) => {
  // info 有引用且有内容时才渲染
  const validCitations = useMemo(() => {
    return citations.filter((c) => c.data.title || c.data.url || c.data.content);
  }, [citations]);

  if (validCitations.length === 0) {
    return null;
  }

  return (
    <SourcesContainer role="list" aria-label="引用来源">
      {/* 标题行 */}
      <SourcesHeader>
        <LinkOutlined />
        <span>引用来源（{validCitations.length}）</span>
      </SourcesHeader>

      {/* 引用列表 */}
      <SourceList>
        {validCitations.map((citation, idx) => (
          <SourceItem key={citation.id || idx} role="listitem">
            <SourceNumber>[{idx + 1}]</SourceNumber>
            <SourceContent>
              {/* 标题（有 URL 时为链接，无 URL 时为纯文本） */}
              {citation.data.url ? (
                <SourceLink
                  href={citation.data.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {citation.data.title || citation.data.url}
                </SourceLink>
              ) : (
                <SourceTitle>{citation.data.title}</SourceTitle>
              )}

              {/* 内容摘要 */}
              {citation.data.content && (
                <SourceSnippet>{citation.data.content}</SourceSnippet>
              )}
            </SourceContent>
          </SourceItem>
        ))}
      </SourceList>
    </SourcesContainer>
  );
};
