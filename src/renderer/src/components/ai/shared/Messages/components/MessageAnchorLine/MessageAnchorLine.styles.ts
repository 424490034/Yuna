// info MessageAnchorLine 样式 — 消息锚点线导航样式
// 使用 CSS 变量控制样式，不导入 Color.ts

import styled from 'styled-components';

/** 锚点线容器 — 右侧悬浮的导航点容器 */
export const AnchorLineContainer = styled.div`
  position: fixed;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 4px;
  border-radius: 8px 0 0 8px;
  background: var(--card);
  border: 0.5px solid var(--border-color);
  border-right: none;
  opacity: 0.3;
  transition: opacity 0.2s ease;
  cursor: pointer;

  &:hover {
    opacity: 1;
  }
`;

/** 锚点圆点 — 单个消息位置标记 */
export const AnchorDot = styled.div<{ $active: boolean }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin: 3px 0;
  background: ${({ $active }) => ($active ? 'var(--primary)' : 'var(--border-color)')};
  transition: all 0.2s ease;
  cursor: pointer;

  &:hover {
    background: var(--primary);
    transform: scale(1.3);
  }
`;