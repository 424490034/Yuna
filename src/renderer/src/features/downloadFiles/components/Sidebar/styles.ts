import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 侧栏根元素 */
export const Root = styled.aside<{ $collapsed: boolean }>`
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: ${(props) =>
    props.$collapsed
      ? DownloaderTheme.sidebarCollapsedWidth
      : DownloaderTheme.sidebarWidth};
  height: 100%;
  padding: 8px;
  gap: 4px;
  background: var(--dl-sidebar);
  color: var(--dl-sidebar-foreground);
  transition: width 180ms ease;
  overflow: hidden;
`;

/** 侧栏头部 */
export const BrandRow = styled.div<{ $collapsed: boolean }>`
  display: flex;
  align-items: center;
  justify-content: ${(props) => (props.$collapsed ? 'center' : 'flex-start')};
  gap: 8px;
  height: 44px;
  padding: ${(props) => (props.$collapsed ? '0' : '0 4px')};
  flex-shrink: 0;
  -webkit-app-region: drag;
`;

/** 品牌图标按钮（折叠态点击展开） */
export const LogoButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  outline: none;
  -webkit-app-region: no-drag;

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 品牌图标 */
export const Logo = styled.img`
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  object-fit: contain;
  pointer-events: none;
`;

/** 品牌文字 */
export const BrandText = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/** 折叠按钮 */
export const CollapseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;
  outline: none;
  -webkit-app-region: no-drag;

  &:hover {
    background: var(--dl-sidebar-accent);
    color: var(--dl-foreground);
  }

  & > svg {
    width: 16px;
    height: 16px;
  }
`;

/** 导航列表 */
export const NavList = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;

/** 导航按钮 */
export const NavButton = styled.button<{ $active: boolean; $collapsed: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 38px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: ${(props) =>
    props.$active ? 'var(--dl-sidebar-active)' : 'transparent'};
  color: var(--dl-sidebar-foreground);
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  cursor: pointer;
  outline: none;
  justify-content: ${(props) => (props.$collapsed ? 'center' : 'flex-start')};

  &:hover {
    background: var(--dl-sidebar-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  & > svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }
`;

/** 导航文字 */
export const NavLabel = styled.span`
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/** 未读角标 */
export const UnreadBadge = styled.span`
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  min-width: 18px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--dl-primary);
  color: var(--dl-primary-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1;
`;

/** 折叠态未读圆点 */
export const UnreadDot = styled.span`
  position: absolute;
  top: 6px;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dl-destructive);
`;

/** 侧栏底部 */
export const Footer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
  padding-top: 4px;
  border-top: 1px solid var(--dl-border);
`;

/** 底部动作区：展开横排，折叠竖排 */
export const FooterActions = styled.div<{ $collapsed: boolean }>`
  display: flex;
  flex-direction: ${(props) => (props.$collapsed ? 'column' : 'row')};
  align-items: center;
  justify-content: ${(props) =>
    props.$collapsed ? 'center' : 'space-between'};
  gap: ${(props) => (props.$collapsed ? '2px' : '4px')};
  width: 100%;
  padding: 2px 0;
`;

/** 窗口控制按钮组 */
export const WindowControls = styled.div<{ $collapsed: boolean }>`
  display: flex;
  flex-direction: ${(props) => (props.$collapsed ? 'column' : 'row')};
  align-items: center;
  justify-content: center;
  gap: 2px;
`;

/** 窗口控制按钮 */
export const WindowButton = styled.button<{ $danger?: boolean; $active?: boolean }>`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: ${(props) =>
    props.$active ? 'var(--dl-sidebar-active)' : 'transparent'};
  color: ${(props) =>
    props.$active ? 'var(--dl-foreground)' : 'var(--dl-muted-foreground)'};
  cursor: pointer;
  outline: none;

  &:hover {
    background: ${(props) =>
      props.$danger ? 'var(--dl-destructive)' : 'var(--dl-sidebar-accent)'};
    color: ${(props) =>
      props.$danger ? 'var(--dl-primary-foreground)' : 'var(--dl-foreground)'};
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  & > svg {
    width: 16px;
    height: 16px;
  }
`;

/** 未读数字浮标 */
export const UnreadCount = styled.span`
  position: absolute;
  top: 2px;
  right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 999px;
  background: var(--dl-primary);
  color: var(--dl-primary-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1;
`;
