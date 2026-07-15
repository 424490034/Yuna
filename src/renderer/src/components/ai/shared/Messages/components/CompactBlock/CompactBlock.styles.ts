// info CompactBlock 样式 — 消息压缩块折叠/展开样式

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

/** 折叠容器 */
export const CompactContainer = styled.div`
  position: relative;
  width: 100%;
`;

/** 折叠内容区域 */
export const CollapsedContent = styled.div<{ $truncateHeight: number }>`
  max-height: ${({ $truncateHeight }) => $truncateHeight}px;
  overflow: hidden;
  position: relative;

  &::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 60px;
    background: linear-gradient(transparent, var(--background-secondary));
    pointer-events: none;
  }
`;

/** 展开内容区域 */
export const ExpandedContent = styled.div`
  max-height: none;
  overflow: visible;
`;

/** 展开/收起按钮 */
export const ToggleButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  padding: 6px 12px;
  margin-top: 4px;
  border: 0.5px solid var(--border-color);
  border-radius: 8px;
  background: var(--background-secondary);
  color: var(--primary);
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--primary);
    background: var(--primary-light);
  }
`;

/** 统计信息 */
export const StatsInfo = styled.span`
  color: var(--text-secondary);
  font-size: ${FontSize.Small};
`;
