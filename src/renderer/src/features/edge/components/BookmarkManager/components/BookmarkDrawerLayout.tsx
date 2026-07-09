import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

/**
 * 遮罩层
 */
export const Overlay = styled.div`
  position: absolute;
  inset: 0;
  z-index: 30;
  background: ${Color.EdgeOverlayBackground};
  display: flex;
  justify-content: flex-end;
`;

/**
 * 管理面板
 */
export const Panel = styled.aside`
  width: min(368px, 100%);
  height: 100%;
  background: ${Color.BookmarkDrawerBackground};
  color: ${Color.BookmarkDrawerTextPrimary};
  box-shadow: -18px 0 42px ${Color.EdgeShadow};
  display: flex;
  flex-direction: column;
`;

/**
 * 白色列表区
 */
export const ListShell = styled.section`
  margin: 0 10px;
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 12px;
  background: ${Color.BookmarkDrawerListBackground};
`;

/**
 * 列表滚动区
 */
export const ListArea = styled.div`
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding: 6px;

  &::-webkit-scrollbar {
    width: 8px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 8px;
    background: ${Color.BookmarkDrawerFocus};
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
`;

/**
 * 排序容器
 */
export const SortableWrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

/**
 * 状态区
 */
export const StateBox = styled.div`
  padding: 28px 10px;
  text-align: center;
  color: ${Color.BookmarkDrawerTextSecondary};
  font-size: ${FontSize.Small};
`;

/**
 * 状态标题
 */
export const StateTitle = styled.div`
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.Medium};
  margin-bottom: 6px;
`;
