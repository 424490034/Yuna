/**
 * MainLayout 组件样式
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled from 'styled-components';

/* 主布局容器 */
export const LayoutContainer = styled.div`
  position: relative;
  display: flex;
  height: 100vh;
  flex-direction: column;
  overflow: hidden;
  background: hsl(var(--background));

  /* 光晕装饰层 - 左上角主色光晕 */
  &::before {
    content: '';
    position: fixed;
    top: 0;
    left: 0;
    width: 60%;
    height: 50%;
    background: var(--glow-decorative-1);
    pointer-events: none;
    z-index: 0;
    opacity: 0.8;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  /* 光晕装饰层 - 右下角紫色光晕 */
  &::after {
    content: '';
    position: fixed;
    bottom: 0;
    right: 0;
    width: 50%;
    height: 50%;
    background: var(--glow-decorative-2);
    pointer-events: none;
    z-index: 0;
    opacity: 0.6;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }
`;

/* 内容区域容器 */
export const ContentWrapper = styled.div`
  position: relative;
  display: flex;
  flex: 1;
  overflow: hidden;
  z-index: 1;
`;

/* 主内容区域 */
export const MainContent = styled.main`
  position: relative;
  flex: 1;
  overflow: auto;
  padding: 1.5rem;
  z-index: 1;

  /* 渐变遮罩效果 */
  background: linear-gradient(
    180deg,
    hsl(var(--background) / 0.95) 0%,
    hsl(var(--background)) 100%
  );
`;
