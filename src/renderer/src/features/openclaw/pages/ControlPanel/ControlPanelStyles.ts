/**
 * ControlPanel 样式组件
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css, keyframes } from 'styled-components';
import {
  gradientShift,
  cardEnter,
} from '../../styles/animations';

/* 脉冲 glow 动画 */
const pulseGlow = keyframes`
  0%, 100% {
    opacity: 0.3;
    transform: translate(-50%, -50%) scale(1);
  }
  50% {
    opacity: 0.5;
    transform: translate(-50%, -50%) scale(1.1);
  }
`;

/* 页面容器 */
export const ControlPanelContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  height: 100%;
  min-height: 600px;
  overflow: hidden;
  background: hsl(var(--background));
`;

/* 内容包装器 */
export const ContentWrapper = styled.div`
  position: relative;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 2.5rem;
  padding-top: 4rem;
  z-index: 1;
`;

/* 头部区域 */
export const HeaderSection = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin-bottom: 2rem;
  flex-shrink: 0;
  gap: 1rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
  }
`;

/* 标题区域 */
export const TitleSection = styled.div``;

/* 页面标题 */
export const PageTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  background: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-size: 200% 200%;
  animation: ${gradientShift} 4s ease infinite;

  @media (min-width: 768px) {
    font-size: 3.75rem;
  }
`;

/* 页面描述 */
export const PageDescription = styled.p`
  position: relative;
  font-size: 17px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
  margin: 0;
`;

/* 操作按钮区域 */
export const ActionButtonsContainer = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;

  @media (min-width: 768px) {
    margin-top: 0.5rem;
  }
`;

/* 状态徽章容器 */
export const StatusBadgeContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 工具栏按钮基础样式 */
const toolbarButtonStyles = css`
  position: relative;
  height: 2.25rem;
  font-size: 13px;
  font-weight: 500;
  border-radius: 9999px;
  padding: 0 1rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  /* 悬停光效 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--gradient-primary);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
    transform: translateY(-2px);

    &::before {
      opacity: 0.08;
    }
  }

  &:active {
    transform: scale(0.98);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;

    &:hover {
      box-shadow: none;
      border-color: hsl(var(--border) / 0.5);
    }
  }
`;

/* 刷新按钮 */
export const RefreshButton = styled.button`
  ${toolbarButtonStyles}
`;

/* 主要操作按钮 */
export const PrimaryButton = styled.button`
  position: relative;
  height: 2.25rem;
  font-size: 13px;
  font-weight: 500;
  border-radius: 9999px;
  padding: 0 1rem;
  border: none;
  background: var(--gradient-primary);
  color: hsl(var(--primary-foreground));
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  overflow: hidden;
  box-shadow: var(--shadow-primary);
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  /* 悬停光效 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      135deg,
      hsl(var(--primary) / 0.3) 0%,
      transparent 100%
    );
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  &:hover {
    box-shadow: var(--shadow-hover);
    transform: translateY(-2px);

    &::before {
      opacity: 1;
    }
  }

  &:active {
    transform: scale(0.98);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;

    &:hover {
      box-shadow: var(--shadow-primary);
    }
  }
`;

/* Webview 容器 */
export const WebviewContainer = styled.div`
  flex: 1;
  overflow: hidden;
  position: relative;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
  box-shadow:
    0 1px 3px hsl(var(--foreground) / 0.05),
    0 4px 12px hsl(var(--foreground) / 0.03);
  animation: ${cardEnter} 0.4s var(--ease-out) forwards;

  /* 内嵌阴影效果 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 2px 4px hsl(var(--foreground) / 0.03);
    pointer-events: none;
    z-index: 1;
  }
`;

/* Webview 内容区域 */
export const WebviewContent = styled.div`
  width: 100%;
  height: 100%;
  position: relative;

  webview {
    width: 100%;
    height: 100%;
    border: none;
    border-radius: inherit;
  }
`;

/* 加载遮罩层 */
export const LoadingOverlay = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: hsl(var(--background) / 0.95);
  backdrop-filter: blur(8px);
  z-index: 10;
  border-radius: inherit;

  /* 加载光晕效果 */
  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 60%;
    height: 60%;
    background: var(--gradient-glow);
    opacity: 0.4;
    animation: ${pulseGlow} 2s ease-in-out infinite;
  }
`;

/* 加载内容容器 */
export const LoadingContent = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
`;

/* 加载文字 */
export const LoadingText = styled.p`
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
  margin: 0;
`;

/* 错误容器 */
export const ErrorContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  align-items: center;
  justify-content: center;
  padding: 2rem;

  /* 错误光晕效果 */
  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 50%;
    height: 50%;
    background: radial-gradient(
      circle at center,
      hsl(var(--destructive) / 0.1) 0%,
      transparent 70%
    );
    opacity: 0.6;
    pointer-events: none;
  }
`;

/* 空状态容器 */
export const EmptyStateContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  align-items: center;
  justify-content: center;
  padding: 2rem;
`;
