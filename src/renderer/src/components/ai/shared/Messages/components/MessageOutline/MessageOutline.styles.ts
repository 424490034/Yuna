// info MessageOutline 样式 — 消息大纲/目录导航样式

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

/** 大纲容器 */
export const OutlineContainer = styled.div`
  position: sticky;
  top: 0;
  max-height: 100%;
  overflow-y: auto;
  padding: 8px 0;
  border-left: 2px solid var(--border-color);
  margin-left: 8px;
`;

/** 大纲标题 */
export const OutlineTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-secondary);
  padding: 4px 12px;
  margin-bottom: 4px;
`;

/** 大纲列表 */
export const OutlineList = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 1px;
`;

/** 大纲项行 */
export const OutlineItemRow = styled.button<{ $level: number; $active: boolean }>`
  display: block;
  width: 100%;
  text-align: left;
  padding: 3px 12px;
  padding-left: ${({ $level }) => 12 + ($level - 1) * 12}px;
  border: none;
  border-radius: 4px;
  background: ${({ $active }) => ($active ? 'var(--primary-light)' : 'transparent')};
  color: ${({ $active }) => ($active ? 'var(--primary)' : 'var(--text-secondary)')};
  font-size: ${FontSize.Small};
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.15s ease;

  &:hover {
    background: var(--background-secondary);
    color: var(--primary);
  }
`;