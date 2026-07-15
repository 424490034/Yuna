// info CompactionAnchorBlock — 上下文压缩锚点分隔线
// info 渲染虚线 + 圆点 + 标签，标记上下文压缩位置

import React from 'react';
import * as S from './CompactionAnchorBlock.styles';

export interface CompactionAnchorBlockProps {
  /** 锚点标签文字，可选 */
  label?: string;
}

/**
 * CompactionAnchorBlock — 上下文压缩锚点分隔线。
 * 渲染虚线 + 圆点 + 标签，标记上下文压缩位置。
 * 使用 React.memo 优化，props 不变时不重渲染。
 */
export const CompactionAnchorBlock: React.FC<CompactionAnchorBlockProps> = React.memo(({ label }) => {
  return (
    <S.AnchorSeparator role="separator">
      <S.AnchorDot />
      {label && <S.AnchorLabel>{label}</S.AnchorLabel>}
      <S.AnchorDot />
    </S.AnchorSeparator>
  );
});

CompactionAnchorBlock.displayName = 'CompactionAnchorBlock';

export default CompactionAnchorBlock;