// info CitationTooltip — 引用来源工具提示
// info 在消息文本中显示引用序号标记，悬停时展示引用详情

import React from 'react';
import { Tooltip } from 'antd';
import { LinkOutlined, DatabaseOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { CitationTooltipProps } from './types';
// info 局部主题上下文（获取主题类名，让 Tooltip 挂载内容携带主题类以解析 CSS 变量）
import { useAiSharedThemeContext } from '../../providers/AiSharedThemeProvider';

// info 引用编号标记
const CitationBadge = styled.sup`
  color: var(--primary);
  font-weight: ${FontWeight.SemiBold};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  user-select: none;
  margin: 0 1px;

  &:hover {
    text-decoration: underline;
  }
`;

// info Tooltip 内容容器
const TooltipContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 320px;
`;

// info Tooltip 标题
const TooltipTitle = styled.span`
  font-weight: ${FontWeight.Medium};
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  word-break: break-all;
`;

// info Tooltip 摘要
const TooltipSnippet = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
`;

// info Tooltip 来源标签
const TooltipSourceTag = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  color: var(--text-tertiary);
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--background-secondary);
  align-self: flex-start;
`;

// info 来源类型标签映射
const SOURCE_TYPE_LABEL: Record<string, string> = {
  conversation: '对话',
  knowledge: '知识库',
};

// info 来源类型图标映射
const SOURCE_TYPE_ICON: Record<string, React.ReactNode> = {
  conversation: <LinkOutlined />,
  knowledge: <DatabaseOutlined />,
};

export const CitationTooltip: React.FC<CitationTooltipProps> = ({
  index,
  citation,
  children,
}) => {
  // info 主题类名（跟随局部主题深浅色）
  const { themeClassName } = useAiSharedThemeContext();

  return (
    <Tooltip
      title={
        <TooltipContent>
          <TooltipTitle>
            {citation.url ? (
              <a
                href={citation.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'inherit', textDecoration: 'underline' }}
                onClick={(e) => e.stopPropagation()}
              >
                {citation.title}
              </a>
            ) : (
              citation.title
            )}
          </TooltipTitle>
          {citation.content && (
            <TooltipSnippet>{citation.content}</TooltipSnippet>
          )}
          <TooltipSourceTag>
            {SOURCE_TYPE_ICON[citation.sourceType] || null}
            {SOURCE_TYPE_LABEL[citation.sourceType] || citation.sourceType}
          </TooltipSourceTag>
        </TooltipContent>
      }
      placement="top"
      mouseEnterDelay={0.3}
      overlayClassName={themeClassName}
    >
      <span>
        {children}
        <CitationBadge>[{index}]</CitationBadge>
      </span>
    </Tooltip>
  );
};