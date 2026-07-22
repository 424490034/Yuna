// info KnowledgeReferenceDisplay 组件 — 在聊天消息中展示知识引用来源
// info 使用 antd Tag 标签展示来源名称和相关度分数，点击可跳转到知识库详情

import React, { useCallback, useMemo } from 'react';
import { LinkOutlined } from '@ant-design/icons';
import type { KnowledgeRefItem } from '../../../types/parts';
import {
  KnowledgeRefContainer,
  KnowledgeRefHeader,
  KnowledgeRefList,
  KnowledgeRefTag,
  KnowledgeRefLabel,
  ScoreBadge,
} from './KnowledgeReferenceDisplay.styles';

// info KnowledgeReferenceDisplay 组件 Props
export interface KnowledgeReferenceDisplayProps {
  /** 知识引用列表 */
  references: KnowledgeRefItem[];
  /** 点击引用标签的回调（可选，用于跳转到知识库详情） */
  onReferenceClick?: (ref: KnowledgeRefItem) => void;
}

// info 格式化相关度分数为百分比显示
function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`;
}

// info 获取标签颜色 — 根据相关度分数
function getTagColor(score: number): string {
  if (score >= 0.7) return 'blue';
  if (score >= 0.4) return 'orange';
  return 'default';
}

// info KnowledgeReferenceDisplay 组件 — 渲染知识引用来源标签列表
export const KnowledgeReferenceDisplay: React.FC<KnowledgeReferenceDisplayProps> = ({
  references,
  onReferenceClick,
}) => {
  // info 过滤有效的引用（有来源名称或标题）
  const validReferences = useMemo(() => {
    return references.filter((ref) => ref.source || ref.title);
  }, [references]);

  // info 点击标签回调
  const handleClick = useCallback(
    (ref: KnowledgeRefItem) => {
      onReferenceClick?.(ref);
    },
    [onReferenceClick],
  );

  // info 无有效引用时不渲染
  if (validReferences.length === 0) {
    return null;
  }

  return (
    <KnowledgeRefContainer role="list" aria-label="知识引用来源">
      {/* 标题行 */}
      <KnowledgeRefHeader>
        <LinkOutlined />
        <span>知识来源（{validReferences.length}）</span>
      </KnowledgeRefHeader>

      {/* 引用标签列表 */}
      <KnowledgeRefList>
        {validReferences.map((ref, idx) => (
          <KnowledgeRefTag
            key={`${ref.baseId}-${ref.itemId}-${idx}`}
            color={getTagColor(ref.score)}
            onClick={() => handleClick(ref)}
            role="listitem"
            aria-label={`知识来源: ${ref.source || ref.title}`}
          >
            {/* 来源名称 */}
            <KnowledgeRefLabel title={ref.source || ref.title}>
              {ref.source || ref.title}
            </KnowledgeRefLabel>
            {/* 相关度分数 */}
            <ScoreBadge $score={ref.score}>
              {formatScore(ref.score)}
            </ScoreBadge>
          </KnowledgeRefTag>
        ))}
      </KnowledgeRefList>
    </KnowledgeRefContainer>
  );
};