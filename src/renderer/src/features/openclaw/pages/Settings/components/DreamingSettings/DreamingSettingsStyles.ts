/**
 * 梦境系统设置页面样式组件
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css } from 'styled-components';

/** 容器 */
export const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1rem;
`;

/** 状态卡片 */
export const StatusCard = styled.div`
  position: relative;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  box-shadow: var(--shadow-primary);
`;

/** 状态头部 */
export const StatusHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.75rem;
`;

/** 状态指示器 */
export const StatusIndicator = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/** 状态点 */
export const StatusDot = styled.div<{ $enabled: boolean }>`
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 9999px;
  transition: all var(--duration-normal) var(--ease-out);

  ${(props) =>
    props.$enabled
      ? css`
          background: hsl(var(--success));
          box-shadow: 0 0 8px hsl(var(--success) / 0.6);
        `
      : css`
          background: hsl(var(--muted-foreground));
        `}
`;

/** 状态文本 */
export const StatusText = styled.span`
  font-size: 1rem;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/** 配置信息 */
export const ConfigInfo = styled.div`
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
  font-size: 0.875rem;
  color: hsl(var(--muted-foreground));
`;

/** 配置项 */
export const ConfigItem = styled.div`
  display: flex;
  gap: 0.25rem;
`;

/** 配置标签 */
export const ConfigLabel = styled.span`
  font-weight: 500;
`;

/** 配置值 */
export const ConfigValue = styled.span`
  color: hsl(var(--foreground) / 0.8);
`;

/** 统计卡片 */
export const StatsCard = styled.div`
  position: relative;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  box-shadow: var(--shadow-primary);
`;

/** 统计卡片标题 */
export const StatsCardTitle = styled.h3`
  font-size: 1rem;
  font-weight: 500;
  color: hsl(var(--foreground));
  margin-bottom: 1rem;
`;

/** 统计网格 */
export const StatsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1rem;

  @media (max-width: 640px) {
    grid-template-columns: repeat(2, 1fr);
  }
`;

/** 统计项 */
export const StatItem = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.75rem;
  background: hsl(var(--muted) / 0.3);
  border-radius: 0.5rem;
  transition: all var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--muted) / 0.5);
    transform: translateY(-2px);
  }
`;

/** 统计值 */
export const StatValue = styled.div`
  font-size: 1.5rem;
  font-weight: 600;
  color: hsl(var(--primary));
`;

/** 统计标签 */
export const StatLabel = styled.div`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  margin-top: 0.25rem;
`;

/** 日记卡片 */
export const DiaryCard = styled.div`
  position: relative;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  box-shadow: var(--shadow-primary);
`;

/** 日记卡片头部 */
export const DiaryCardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
`;

/** 日记卡片标题 */
export const DiaryCardTitle = styled.h3`
  font-size: 1rem;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/** 刷新按钮 */
export const RefreshButton = styled.button`
  background: transparent;
  border: none;
  color: hsl(var(--primary));
  font-size: 0.875rem;
  cursor: pointer;
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  transition: all var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.1);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
`;

/** 日记内容 */
export const DiaryContent = styled.pre`
  white-space: pre-wrap;
  font-size: 0.8125rem;
  color: hsl(var(--foreground) / 0.8);
  background: hsl(var(--muted) / 0.3);
  padding: 0.75rem;
  border-radius: 0.5rem;
  overflow: auto;
  max-height: 25rem;
  margin: 0;
  font-family: monospace;
  border: 1px solid hsl(var(--border) / 0.2);
`;

/** 空日记提示 */
export const EmptyDiary = styled.div`
  text-align: center;
  padding: 2rem;
  color: hsl(var(--muted-foreground));
`;

/** 操作区域 */
export const ActionsCard = styled.div`
  position: relative;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  background: var(--gradient-card);
  box-shadow: var(--shadow-primary);
`;

/** 操作区域标题 */
export const ActionsCardTitle = styled.h3`
  font-size: 1rem;
  font-weight: 500;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
`;

/** 操作按钮网格 */
export const ActionsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 0.75rem;
`;

/** 操作按钮 */
export const ActionButton = styled.button<{ $danger?: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0.75rem 0.5rem;
  border-radius: 0.5rem;
  border: 1px solid
    ${(props) =>
      props.$danger
        ? 'hsl(var(--destructive) / 0.3)'
        : 'hsl(var(--border) / 0.3)'};
  background: hsl(var(--muted) / 0.2);
  color: ${(props) =>
    props.$danger ? 'hsl(var(--destructive))' : 'hsl(var(--foreground))'};
  font-size: 0.8125rem;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: ${(props) =>
      props.$danger
        ? 'hsl(var(--destructive) / 0.1)'
        : 'hsl(var(--primary) / 0.1)'};
    border-color: ${(props) =>
      props.$danger
        ? 'hsl(var(--destructive) / 0.5)'
        : 'hsl(var(--primary) / 0.5)'};
    transform: translateY(-1px);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }
`;

/** 操作按钮标签 */
export const ActionLabel = styled.span`
  font-weight: 500;
`;

/** 操作按钮描述 */
export const ActionDesc = styled.span`
  font-size: 0.6875rem;
  color: hsl(var(--muted-foreground));
  text-align: center;
`;

/** 操作错误提示 */
export const ActionError = styled.div`
  font-size: 0.8125rem;
  color: hsl(var(--destructive));
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: hsl(var(--destructive) / 0.1);
  border-radius: 0.25rem;
`;

/** 操作成功提示 */
export const ActionSuccess = styled.div`
  font-size: 0.8125rem;
  color: hsl(var(--success));
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: hsl(var(--success) / 0.1);
  border-radius: 0.25rem;
`;
