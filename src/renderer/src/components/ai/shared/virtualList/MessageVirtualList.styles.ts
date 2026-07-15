/**
 * MessageVirtualList 的 styled-components 样式定义
 * 替代原 Cherry Studio 的 @cherrystudio/ui Scrollbar 组件和 Tailwind 类名
 */

import styled from 'styled-components';

import { Color } from '../../../../styles/Color';

/** 虚拟列表根容器 */
export const VirtualListRoot = styled.div`
  position: relative;
  display: flex;
  min-height: 0;
`;

/** 滚动容器(替代 Scrollbar 组件) */
export const ScrollContainer = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overflow-anchor: none;
`;

/** 内容容器 */
export const ContentWrapper = styled.div<{ $bottomPadding: number }>`
  padding-bottom: ${(props) => props.$bottomPadding}px;
`;

/** 顶部间隔 */
export const TopSpacer = styled.div<{ $height: number }>`
  height: ${(props) => props.$height}px;
`;

/** 冻结间隔(运行时管理) */
export const FreezeSpacer = styled.div`
  /* 高度由运行时直接操作 DOM 设置 */
`;

/** 滚动到底部按钮的浮动层 */
export const ScrollToBottomLayer = styled.div<{ $bottomOffset: number }>`
  position: absolute;
  inset-inline: 0;
  bottom: ${(props) => props.$bottomOffset}px;
  z-index: 5;
  display: flex;
  justify-content: center;
  pointer-events: none;
`;

/** 滚动到底部按钮 */
export const ScrollToBottomBtn = styled.button`
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid ${Color.BorderColor};
  background-color: rgba(255, 255, 255, 0.95);
  color: ${Color.TextPrimary};
  cursor: pointer;
  box-shadow:
    0 10px 24px rgba(15, 23, 42, 0.14),
    0 3px 8px rgba(15, 23, 42, 0.08);
  backdrop-filter: blur(4px);
  transition:
    background-color 0.2s ease-out,
    color 0.2s ease-out,
    box-shadow 0.2s ease-out;

  &:hover {
    background-color: ${Color.White};
    color: ${Color.TextPrimary};
  }

  & svg {
    width: 20px;
    height: 20px;
  }
`;
