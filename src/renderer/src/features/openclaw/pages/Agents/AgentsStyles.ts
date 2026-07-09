/**
 * Agents 页面样式
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css, keyframes } from 'styled-components';
import {
  cardEnter,
  gradientShift,
} from '../../styles/animations';

/* 脉冲 glow 动画 - 保留局部定义（带 translate 居中效果） */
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
export const PageContainer = styled.div`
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
  margin-bottom: 3rem;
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

  @media (min-width: 768px) {
    margin-top: 0.5rem;
  }
`;

/* 刷新按钮 */
export const RefreshButton = styled.button`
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
`;

/* 添加按钮 */
export const AddButton = styled.button`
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
`;

/* 列表容器 */
export const AgentListContainer = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

/* 警告提示栏 */
export const WarningBanner = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 2px solid hsl(var(--warning));
  background: hsl(var(--warning) / 0.25);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 0 25px hsl(var(--warning) / 0.4);
  overflow: hidden;

  /* 左边框光效 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: hsl(var(--warning));
    box-shadow: 0 0 15px hsl(var(--warning));
  }
`;

/* 警告文本 */
export const WarningText = styled.span`
  color: hsl(var(--warning));
  font-size: 0.875rem;
  font-weight: 500;
`;

/* 错误提示栏 */
export const ErrorBanner = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--destructive) / 0.4);
  background: linear-gradient(
    135deg,
    hsl(var(--destructive) / 0.1) 0%,
    hsl(var(--destructive) / 0.05) 100%
  );
  display: flex;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 0 20px hsl(var(--destructive) / 0.15);
  overflow: hidden;

  /* 左边框光效 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: hsl(var(--destructive));
    box-shadow: 0 0 10px hsl(var(--destructive));
  }
`;

/* 错误文本 */
export const ErrorText = styled.span`
  color: hsl(var(--destructive));
  font-size: 0.875rem;
  font-weight: 500;
`;

/* Agent 列表 */
export const AgentList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
`;

/* Agent 卡片 */
export const AgentCardContainer = styled.div<{ $isDefault: boolean; $index: number }>`
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 1rem;
  padding: 1rem;
  border-radius: 1rem;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    background var(--duration-normal) var(--ease-smooth);
  text-align: left;
  border: 1px solid hsl(var(--border) / 0.3);
  overflow: hidden;
  background: hsl(var(--card));
  animation: ${cardEnter} 0.4s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  animation-delay: ${(props) => props.$index * 80}ms;

  ${({ $isDefault }) =>
    $isDefault &&
    css`
      background: linear-gradient(
        135deg,
        hsl(var(--card)) 0%,
        hsl(var(--primary-soft)) 100%
      );
      border-color: hsl(var(--primary) / 0.2);
    `}

  /* 悬停效果 */
  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);

    /* 右上角色块光晕 */
    &::before {
      opacity: 1;
    }

    /* 头像光晕 */
    & > div:first-child {
      &::after {
        opacity: 0.5;
        transform: scale(1.1);
      }
    }
  }

  /* 右上角色块光晕 */
  &::before {
    content: '';
    position: absolute;
    top: -20%;
    right: -10%;
    width: 60%;
    height: 80%;
    background: radial-gradient(
      ellipse at center,
      hsl(var(--primary) / 0.1) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }
`;

/* Agent 头像容器 */
export const AgentAvatarContainer = styled.div`
  position: relative;
  height: 46px;
  width: 46px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--foreground));
  background: var(--gradient-primary);
  border-radius: 9999px;
  box-shadow: var(--shadow-primary);
  margin-bottom: 0.75rem;
  transition:
    transform var(--duration-normal) var(--ease-elastic),
    box-shadow var(--duration-normal) var(--ease-smooth);

  /* 头像光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: inherit;
    background: inherit;
    filter: blur(10px);
    opacity: 0.35;
    z-index: -1;
    transition:
      opacity var(--duration-normal) var(--ease-smooth),
      transform var(--duration-normal) var(--ease-elastic);
  }

  /* 悬停时头像弹跳 */
  ${AgentCardContainer}:hover & {
    transform: scale(1.05);
  }
`;

/* Agent 内容区域 */
export const AgentContent = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  padding-top: 0.125rem;
  margin-top: 0.25rem;
`;

/* Agent 头部行 */
export const AgentHeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.25rem;
`;

/* Agent 名称容器 */
export const AgentNameContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
`;

/* Agent 名称 */
export const AgentName = styled.h2`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 默认徽章 */
export const DefaultBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-family: ui-monospace, monospace;
  font-size: 10px;
  font-weight: 500;
  padding: 0.125rem 0.5rem;
  border-radius: 9999px;
  background: var(--gradient-primary);
  border: none;
  box-shadow: var(--shadow-primary);
  color: hsl(var(--primary-foreground));
`;

/* 操作按钮组 */
export const ActionButtons = styled.div`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
`;

/* 图标按钮 */
export const IconButton = styled.button<{ $variant?: 'default' | 'danger' }>`
  position: relative;
  height: 1.75rem;
  width: 1.75rem;
  border-radius: 0.5rem;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);
  color: hsl(var(--muted-foreground));

  ${({ $variant }) =>
    $variant === 'danger'
      ? css`
          &:hover {
            background: hsl(var(--destructive) / 0.1);
            color: hsl(var(--destructive));
            box-shadow: 0 0 12px hsl(var(--destructive) / 0.2);
          }
        `
      : css`
          &:hover {
            background: hsl(var(--primary) / 0.1);
            color: hsl(var(--primary));
            box-shadow: var(--glow-primary-sm);
          }
        `}

  &:active {
    transform: scale(0.95);
  }
`;

/* Agent 信息行 */
export const AgentInfoRow = styled.p`
  font-size: 13.5px;
  color: hsl(var(--muted-foreground));
  margin: 0;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  height: 100%;
  min-height: 600px;
  align-items: center;
  justify-content: center;
  background: hsl(var(--background));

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
