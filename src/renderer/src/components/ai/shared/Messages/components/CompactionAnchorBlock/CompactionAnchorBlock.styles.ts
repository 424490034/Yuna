// info CompactionAnchorBlock 样式 — 上下文压缩锚点分隔线

import styled from 'styled-components';

/** 锚点分隔线容器 */
export const AnchorSeparator = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 0;
  user-select: none;

  &::before,
  &::after {
    content: '';
    flex: 1;
    height: 1px;
    border-top: 1px dashed var(--border-color);
  }
`;

/** 锚点圆点 */
export const AnchorDot = styled.div`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-desc);
  flex-shrink: 0;
`;

/** 锚点标签文字 */
export const AnchorLabel = styled.span`
  font-size: 12px;
  color: var(--text-desc);
  white-space: nowrap;
  padding: 0 4px;
`;