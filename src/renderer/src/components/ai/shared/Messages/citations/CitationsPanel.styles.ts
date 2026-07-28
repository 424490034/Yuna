// info CitationsPanel 样式 — 引用来源侧边面板

import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 容器
export const PanelWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
`;

// info 搜索框容器
export const SearchWrapper = styled.div`
  margin-bottom: 16px;
`;

// info 引用组容器
export const GroupList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
  flex: 1;
  overflow-y: auto;
`;

// info 引用组标题（消息角色）
export const GroupHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: var(--text-secondary);
`;

// info 引用列表
export const CitationList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// info 引用卡片
export const CitationCard = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  background: var(--background-secondary);
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
  transition: border-color 0.2s;

  &:hover {
    border-color: var(--primary);
  }
`;

// info 引用编号
export const CitationIndex = styled.span`
  color: var(--primary);
  font-weight: ${FontWeight.SemiBold};
  font-size: ${FontSize.XSmall};
  flex-shrink: 0;
  margin-top: 2px;
  min-width: 20px;
`;

// info 引用内容容器
export const CitationContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
`;

// info 引用标题链接
export const CitationLink = styled.a`
  color: var(--primary);
  text-decoration: none;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  word-break: break-all;

  &:hover {
    text-decoration: underline;
  }
`;

// info 引用标题文本（无 URL 时）
export const CitationTitle = styled.span`
  color: var(--text-primary);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  word-break: break-all;
`;

// info 引用摘要
export const CitationSnippet = styled.span`
  color: var(--text-secondary);
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;

// info 来源标签
export const SourceTag = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 10px;
  color: var(--text-quaternary);
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--background-tertiary);
  align-self: flex-start;
`;