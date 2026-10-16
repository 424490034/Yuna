/**
 * 文件共享浏览器 — 页面布局与状态样式
 */
import { Layout } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../styles/FontSize';

const { Sider, Content } = Layout;

/** 页面根容器，全屏背景，适配移动端动态视口与安全区 */
export const PageLayout = styled.div<{ isDark: boolean }>`
  box-sizing: border-box;
  height: 100vh;
  height: 100dvh;
  padding-left: env(safe-area-inset-left);
  padding-right: env(safe-area-inset-right);
  background: ${({ isDark }) => (isDark ? '#13132b' : '#ffffff')};
  font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif;
  transition: background 0.3s ease;
`;

/** 内容区布局容器，撑满页面高度 */
export const PageInnerLayout = styled(Layout)`
  height: 100%;
`;

/** 左侧侧边栏，带右边框 */
export const StyledSider = styled(Sider)<{ isDark: boolean }>`
  background: ${({ isDark }) => (isDark ? '#1a1a2e' : '#f5f5f5')} !important;

  .ant-layout-sider-children {
    height: 100%;
  }
`;

/** 右侧主内容区域，可滚动，窄屏收窄内边距 */
export const StyledContent = styled(Content)<{
  isDark: boolean;
  $isMobile: boolean;
}>`
  padding: ${({ $isMobile }) =>
    $isMobile
      ? '0 12px calc(16px + env(safe-area-inset-bottom))'
      : '0 24px 24px'};
  overflow-y: auto;
  background: ${({ isDark }) => (isDark ? '#13132b' : '#ffffff')};
  transition: background 0.3s ease;
`;

/** 加载中/空状态通用文本 */
export const StatusText = styled.div<{ isDark: boolean }>`
  padding: 40px 0;
  text-align: center;
  color: ${({ isDark }) => (isDark ? '#888' : '#767676')};
  font-size: ${FontSize.Medium};
`;

/** 错误状态文本 */
export const ErrorText = styled.div`
  padding: 40px 0;
  text-align: center;
  color: #ff4d4f;
  font-size: ${FontSize.Medium};
`;
