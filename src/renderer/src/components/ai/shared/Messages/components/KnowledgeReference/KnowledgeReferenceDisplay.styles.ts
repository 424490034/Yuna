// info KnowledgeReferenceDisplay 组件样式 — 知识引用来源标签展示

import styled from 'styled-components';
import { Tag } from 'antd';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { Spacing } from '../../../../../../styles/Spacing';

// info 知识引用容器 — 包裹所有引用标签
export const KnowledgeRefContainer = styled.div`
  margin-top: ${Spacing.SM};
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XS};
`;

// info 知识引用标题行
export const KnowledgeRefHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: var(--text-secondary);
`;

// info 知识引用标签列表 — 横向排列
export const KnowledgeRefList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Spacing.XS};
`;

// info 知识引用标签 — 使用 antd Tag 样式，通过 styled-components 扩展
export const KnowledgeRefTag = styled(Tag)`
  && {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    font-size: ${FontSize.XSmall};
    cursor: pointer;
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

// info 知识引用标签文本 — 来源名称
export const KnowledgeRefLabel = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
`;

// info 相关度分数徽章
export const ScoreBadge = styled.span<{ $score: number }>`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.SemiBold};
  color: ${({ $score }) => ($score >= 0.7 ? 'var(--success-color, #52c41a)' : $score >= 0.4 ? 'var(--warning-color, #faad14)' : 'var(--text-secondary)')};
  flex-shrink: 0;
`;