/**
 * 文件共享浏览器 — 顶部操作栏样式
 */
import styled, { css } from 'styled-components';

/** 工具栏容器，桌面端左右分布，窄屏纵向堆叠并吸顶 */
export const ToolbarContainer = styled.div<{
  $isMobile: boolean;
  $isDark: boolean;
}>`
  display: flex;
  flex-direction: ${({ $isMobile }) => ($isMobile ? 'column' : 'row')};
  align-items: ${({ $isMobile }) => ($isMobile ? 'stretch' : 'center')};
  justify-content: space-between;
  flex-wrap: ${({ $isMobile }) => ($isMobile ? 'wrap' : 'nowrap')};
  padding: 8px 0;
  gap: ${({ $isMobile }) => ($isMobile ? '8px' : '12px')};

  ${({ $isMobile, $isDark }) =>
    $isMobile &&
    css`
      /* 移动端：全出血吸顶工具栏，保证搜索与导航常驻可见 */
      position: sticky;
      top: 0;
      z-index: 10;
      margin: 0 -12px;
      padding: calc(8px + env(safe-area-inset-top)) 12px 8px;
      background: ${$isDark ? '#13132b' : '#ffffff'};
      border-bottom: 1px solid ${$isDark ? '#2d2d44' : '#f0f0f0'};

      /* 移动端保证按钮触控高度不小于 44px */
      .ant-btn {
        min-height: 44px;
      }

      .ant-btn-icon-only {
        min-width: 44px;
      }
    `}
`;

/** 右侧区域：搜索框 + 主题切换按钮 */
export const RightSection = styled.div<{ $isMobile: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  width: ${({ $isMobile }) => ($isMobile ? '100%' : 'auto')};
`;

/** 搜索框容器，桌面固定宽度，窄屏占满整行 */
export const SearchBox = styled.div<{ $isMobile: boolean }>`
  width: ${({ $isMobile }) => ($isMobile ? '100%' : '240px')};

  .ant-input-search {
    width: 100%;
  }
`;
