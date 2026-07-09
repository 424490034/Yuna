/**
 * Cron 页面样式组件
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css, keyframes } from 'styled-components';
import { gradientShift, statusPulse } from '../../styles/animations';

/* 脉冲动画 - 保留局部定义（带 translate 居中效果） */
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
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  background: hsl(var(--background));
  height: 100%;
  min-height: 600px;
  overflow: hidden;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  background: hsl(var(--background));
  height: 100%;
  min-height: 600px;
  align-items: center;
  justify-content: center;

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

/* 内容包装器 */
export const ContentWrapper = styled.div`
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 2.5rem;
  padding-top: 4rem;
`;

/* 头部区域 */
export const HeaderSection = styled.div`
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

/* 主标题 */
export const MainTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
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

/* 副标题 */
export const SubTitle = styled.p`
  position: relative;
  font-size: 17px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
`;

/* 头部按钮区 */
export const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;

  @media (min-width: 768px) {
    margin-top: 0.5rem;
  }
`;

/* 内容滚动区域 */
export const ContentScrollArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

/* 网关警告 */
export const GatewayWarning = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 2px solid #fbbf24;
  background: rgba(251, 191, 36, 0.25);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  box-shadow: 0 0 25px rgba(251, 191, 36, 0.4);
  overflow: hidden;

  /* 左边框光效 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: #fbbf24;
    box-shadow: 0 0 15px #fbbf24;
  }
`;

/* 错误提示 */
export const ErrorAlert = styled.div`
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

/* 统计卡片网格 */
export const StatsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1rem;
  margin-bottom: 2rem;

  @media (min-width: 768px) {
    grid-template-columns: repeat(4, 1fr);
  }
`;

/* 统计卡片 */
export const StatCard = styled.div`
  position: relative;
  padding: 1.25rem;
  border-radius: 1.5rem;
  background: var(--gradient-card);
  border: 1px solid hsl(var(--border) / 0.3);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 130px;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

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
      hsl(var(--primary) / 0.08) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);

    &::before {
      opacity: 1;
    }
  }
`;

/* 统计卡片头部 */
export const StatCardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

/* 统计图标容器 */
export const StatIconContainer = styled.div<{
  $variant: 'primary' | 'green' | 'yellow' | 'destructive';
}>`
  position: relative;
  height: 2.75rem;
  width: 2.75rem;
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-normal) var(--ease-elastic);

  ${(props) => {
    switch (props.$variant) {
      case 'primary':
        return css`
          background: linear-gradient(
            135deg,
            hsl(var(--primary) / 0.15) 0%,
            hsl(var(--primary) / 0.08) 100%
          );
          border: 1px solid hsl(var(--primary) / 0.3);
          box-shadow: 0 0 12px hsl(var(--primary) / 0.2);
        `;
      case 'green':
        return css`
          background: linear-gradient(
            135deg,
            hsl(var(--success) / 0.15) 0%,
            hsl(var(--success) / 0.08) 100%
          );
          border: 1px solid hsl(var(--success) / 0.3);
          box-shadow: 0 0 12px hsl(var(--success) / 0.2);
        `;
      case 'yellow':
        return css`
          background: linear-gradient(
            135deg,
            hsl(var(--warning) / 0.15) 0%,
            hsl(var(--warning) / 0.08) 100%
          );
          border: 1px solid hsl(var(--warning) / 0.3);
          box-shadow: 0 0 12px hsl(var(--warning) / 0.2);
        `;
      case 'destructive':
        return css`
          background: linear-gradient(
            135deg,
            hsl(var(--destructive) / 0.15) 0%,
            hsl(var(--destructive) / 0.08) 100%
          );
          border: 1px solid hsl(var(--destructive) / 0.3);
          box-shadow: 0 0 12px hsl(var(--destructive) / 0.2);
        `;
    }
  }}

  /* 悬停时图标弹跳 */
  ${StatCard}:hover & {
    transform: scale(1.1);
  }
`;

/* 统计数值行 */
export const StatValueRow = styled.div`
  margin-top: 1rem;
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
`;

/* 统计数值 */
export const StatValue = styled.p`
  position: relative;
  font-size: 40px;
  line-height: 1;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  font-weight: 600;
  color: hsl(var(--primary));
  text-shadow: 0 0 20px hsl(var(--primary) / 0.4);
`;

/* 统计标签 */
export const StatLabel = styled.p`
  font-size: 14px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
`;

/* 任务列表网格 */
export const JobListGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr;
  gap: 1rem 1.5rem;

  @media (min-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

/* 空状态容器 */
export const EmptyStateContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 5rem 0;
  color: hsl(var(--muted-foreground));
  background: linear-gradient(
    135deg,
    hsl(var(--muted) / 0.3) 0%,
    hsl(var(--muted) / 0.1) 100%
  );
  border-radius: 1.5rem;
  border: 1px dashed hsl(var(--border) / 0.5);
`;

/* 空状态标题 */
export const EmptyTitle = styled.h3`
  position: relative;
  font-size: 18px;
  font-weight: 500;
  margin-bottom: 0.5rem;
  color: hsl(var(--foreground));
`;

/* 空状态描述 */
export const EmptyDescription = styled.p`
  position: relative;
  font-size: 14px;
  text-align: center;
  margin-bottom: 1.5rem;
  max-width: 28rem;
`;

/* 任务卡片 */
export const JobCard = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 1.25rem;
  border-radius: 1rem;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border) / 0.3);
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth),
    background var(--duration-normal) var(--ease-smooth);
  overflow: hidden;
  cursor: pointer;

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
      hsl(var(--primary) / 0.06) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);
    background: linear-gradient(
      135deg,
      hsl(var(--card)) 0%,
      hsl(var(--primary-soft)) 100%
    );

    &::before {
      opacity: 1;
    }

    /* 图标光效 */
    & > div > div > div:first-child {
      box-shadow: var(--shadow-primary);

      &::after {
        opacity: 0.5;
        transform: scale(1.1);
      }
    }
  }
`;

/* 任务卡片头部 */
export const JobCardHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 1rem;
`;

/* 任务图标和信息 */
export const JobIconAndInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
`;

/* 任务图标容器 */
export const JobIconContainer = styled.div`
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
  transition:
    transform var(--duration-normal) var(--ease-elastic),
    box-shadow var(--duration-normal) var(--ease-smooth);

  /* 图标光晕 */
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
`;

/* 任务信息列 */
export const JobInfoColumn = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
`;

/* 任务标题行 */
export const JobTitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
`;

/* 任务名称 */
export const JobName = styled.h3`
  position: relative;
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 状态指示器 - 带脉冲光效 */
export const StatusIndicator = styled.div<{ $enabled: boolean }>`
  position: relative;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 9999px;
  flex-shrink: 0;
  transition: box-shadow var(--duration-normal) var(--ease-out);

  ${(props) =>
    props.$enabled
      ? css`
          background: hsl(var(--success));
          box-shadow: 0 0 8px hsl(var(--success) / 0.6);

          &::after {
            content: '';
            position: absolute;
            inset: -3px;
            border-radius: inherit;
            background: hsl(var(--success));
            animation: ${statusPulse} 2s ease-in-out infinite;
          }
        `
      : css`
          background: hsl(var(--muted-foreground));
        `}
`;

/* 任务调度时间 */
export const JobSchedule = styled.p`
  position: relative;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
  display: flex;
  align-items: center;
  gap: 0.375rem;
`;

/* 任务内容区 */
export const JobContentArea = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  margin-top: 0.5rem;
  padding-left: 62px;
`;

/* 任务消息行 */
export const JobMessageRow = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
`;

/* 任务消息 */
export const JobMessage = styled.p`
  position: relative;
  font-size: 13.5px;
  color: hsl(var(--muted-foreground));
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.5;
`;

/* 任务元信息行 */
export const JobMetaRow = styled.div`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem 1rem;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
  margin-bottom: 0.75rem;
`;

/* 任务元信息项 */
export const JobMetaItem = styled.span`
  display: flex;
  align-items: center;
  gap: 0.375rem;
`;

/* 任务错误提示 */
export const JobError = styled.div`
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.625rem;
  margin-bottom: 0.75rem;
  border-radius: 0.75rem;
  background: linear-gradient(
    135deg,
    hsl(var(--destructive) / 0.1) 0%,
    hsl(var(--destructive) / 0.05) 100%
  );
  border: 1px solid hsl(var(--destructive) / 0.2);
  font-size: 13px;
  color: hsl(var(--destructive));
  box-shadow: 0 0 12px hsl(var(--destructive) / 0.15);
`;

/* 任务操作按钮行 */
export const JobActionsRow = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  opacity: 0;
  transition: opacity var(--duration-normal) var(--ease-smooth);
  margin-top: auto;

  ${JobCard}:hover & {
    opacity: 1;
  }
`;
