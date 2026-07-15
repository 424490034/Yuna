// info Sources 组件样式 - 引用/来源展示

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 引用来源容器
export const SourcesContainer = styled.div`
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 引用来源标题行
export const SourcesHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: var(--text-secondary);
`;

// info 引用来源列表
export const SourceList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 引用来源项
export const SourceItem = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 8px;
  background: var(--background-secondary);
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
`;

// info 引用编号
export const SourceNumber = styled.span`
  color: var(--primary);
  font-weight: ${FontWeight.SemiBold};
  font-size: ${FontSize.XSmall};
  flex-shrink: 0;
  margin-top: 1px;
`;

// info 引用内容容器
export const SourceContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
`;

// info 引用标题链接
export const SourceLink = styled.a`
  color: var(--primary);
  text-decoration: none;
  font-size: ${FontSize.Small};
  word-break: break-all;

  &:hover {
    text-decoration: underline;
  }
`;

// info 引用标题文本（无 URL 时）
export const SourceTitle = styled.span`
  color: var(--text-primary);
  font-size: ${FontSize.Small};
  word-break: break-all;
`;

// info 引用摘要
export const SourceSnippet = styled.span`
  color: var(--text-secondary);
  font-size: ${FontSize.XSmall};
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;